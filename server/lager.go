package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// Enhet är något som är parat med servern: en dator, en mobil eller en webbläsare.
type Enhet struct {
	ID     string    `json:"id"`
	Namn   string    `json:"namn"`
	Typ    string    `json:"typ"`
	MAC    string    `json:"mac,omitempty"`
	Parad  time.Time `json:"parad"`
	Senast time.Time `json:"senast"`
}

type sparadEnhet struct {
	Enhet
	Hash string `json:"hash"` // SHA-256 av nyckeln; själva nyckeln sparas aldrig
}

type lager struct {
	mu   sync.Mutex
	fil  string
	Data struct {
		ServerID string        `json:"server_id"`
		Enheter  []sparadEnhet `json:"enheter"`
	}
}

func slump(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func hash(nyckel string) string {
	h := sha256.Sum256([]byte(nyckel))
	return hex.EncodeToString(h[:])
}

func oppnaLager(fil string) (*lager, error) {
	l := &lager{fil: fil}
	b, err := os.ReadFile(fil)
	switch {
	case errors.Is(err, os.ErrNotExist):
		l.Data.ServerID = slump(8)
		return l, l.spara()
	case err != nil:
		return nil, err
	}
	return l, json.Unmarshal(b, &l.Data)
}

// spara skriver via en tillfällig fil, så att ett strömavbrott inte lämnar en halv fil.
func (l *lager) spara() error {
	b, err := json.MarshalIndent(l.Data, "", "  ")
	if err != nil {
		return err
	}
	return skrivFil(l.fil, b)
}

func skrivFil(fil string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(fil), ".ny-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), fil)
}

// laggTill sparar en ny enhet och ger tillbaka dess hemliga nyckel.
func (l *lager) laggTill(namn, typ, mac string) (Enhet, string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	nyckel, nu := slump(32), time.Now().UTC().Truncate(time.Second)
	e := Enhet{ID: slump(8), Namn: namn, Typ: typ, MAC: mac, Parad: nu, Senast: nu}
	l.Data.Enheter = append(l.Data.Enheter, sparadEnhet{e, hash(nyckel)})
	if err := l.spara(); err != nil {
		l.Data.Enheter = l.Data.Enheter[:len(l.Data.Enheter)-1]
		return Enhet{}, "", err
	}
	return e, nyckel, nil
}

func (l *lager) hitta(nyckel string) (Enhet, bool) {
	if nyckel == "" {
		return Enhet{}, false
	}
	h := hash(nyckel)
	l.mu.Lock()
	defer l.mu.Unlock()
	for i := range l.Data.Enheter {
		e := &l.Data.Enheter[i]
		if e.Hash != h {
			continue
		}
		// Var femte minut räcker, så att disken inte skrivs vid varje anrop.
		if nu := time.Now().UTC().Truncate(time.Second); nu.Sub(e.Senast) > 5*time.Minute {
			e.Senast = nu
			l.spara()
		}
		return e.Enhet, true
	}
	return Enhet{}, false
}

func (l *lager) alla() []Enhet {
	l.mu.Lock()
	defer l.mu.Unlock()
	ut := make([]Enhet, 0, len(l.Data.Enheter))
	for _, e := range l.Data.Enheter {
		ut = append(ut, e.Enhet)
	}
	return ut
}

func (l *lager) taBort(id string) (bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for i, e := range l.Data.Enheter {
		if e.ID == id {
			gamla := l.Data.Enheter
			l.Data.Enheter = append(append([]sparadEnhet{}, gamla[:i]...), gamla[i+1:]...)
			if err := l.spara(); err != nil {
				l.Data.Enheter = gamla
				return false, err
			}
			return true, nil
		}
	}
	return false, nil
}
