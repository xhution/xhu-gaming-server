package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"sync"
	"time"
)

const (
	kodGiltig  = 10 * time.Minute
	maxFel     = 5
	langstaLas = time.Hour
)

var (
	errFelKod = errors.New("Fel kod. Koden står på serverns skärm.")
	errLast   = errors.New("För många fel koder. Vänta en stund och försök igen.")
)

// parning håller den sexsiffriga koden. Samma kod gäller för allt som ska
// paras och byts var tionde minut, efter varje parning och efter fem fel.
type parning struct {
	mu      sync.Mutex
	fil     string
	kod     string
	utgar   time.Time
	fel     int
	las     time.Duration
	lastTil time.Time
	nu      func() time.Time
}

type visadKod struct {
	Kod   string    `json:"kod"`
	Utgar time.Time `json:"utgar"`
}

func nyParning(fil string) *parning {
	p := &parning{fil: fil, nu: time.Now}
	p.byt()
	return p
}

func (p *parning) byt() {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		panic(err)
	}
	p.kod, p.utgar, p.fel = fmt.Sprintf("%06d", n), p.nu().Add(kodGiltig), 0
}

func (p *parning) bytOmGammal() bool {
	if p.nu().Before(p.utgar) {
		return false
	}
	p.byt()
	return true
}

// skriv lägger koden där serverns egen skärm kan läsa den (bara root).
func (p *parning) skriv() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.skrivLast()
}

func (p *parning) skrivLast() error {
	b, _ := json.Marshal(visadKod{p.kod, p.utgar})
	return skrivFil(p.fil, b)
}

func (p *parning) visa() visadKod {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.bytOmGammal() {
		p.skrivLast()
	}
	return visadKod{p.kod, p.utgar}
}

// prova kontrollerar en kod. Låsningen fördubblas varje gång, upp till en
// timme, så att det inte går att gissa sig fram.
func (p *parning) prova(kod string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.nu().Before(p.lastTil) {
		return errLast
	}
	p.bytOmGammal()
	defer p.skrivLast()
	if subtle.ConstantTimeCompare([]byte(kod), []byte(p.kod)) == 1 {
		p.byt()
		p.las = 0
		return nil
	}
	p.fel++
	if p.fel >= maxFel {
		p.las = min(max(p.las*2, time.Minute), langstaLas)
		p.lastTil = p.nu().Add(p.las)
		p.byt()
		return errLast
	}
	return errFelKod
}

func (p *parning) rotera(ctx context.Context) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			p.visa()
		}
	}
}
