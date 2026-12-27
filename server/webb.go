package main

import (
	"embed"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"unicode"
)

//go:embed webb
var webbfiler embed.FS

const kaka = "xhu_nyckel"

type webb struct {
	lager  *lager
	par    *parning
	matare *matare
}

func nyWebb(l *lager, p *parning, m *matare) http.Handler {
	w := &webb{l, p, m}
	filer, _ := fs.Sub(webbfiler, "webb")
	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServerFS(filer))
	mux.HandleFunc("GET /api/info", w.info)
	mux.HandleFunc("POST /api/para", w.para)
	mux.HandleFunc("GET /api/status", w.parad(w.status))
	mux.HandleFunc("GET /api/kort", w.parad(w.kort))
	mux.HandleFunc("GET /api/parkod", w.parad(w.parkod))
	mux.HandleFunc("GET /api/enheter", w.parad(w.enheter))
	mux.HandleFunc("DELETE /api/enheter/{id}", w.parad(w.taBort))
	return baraHemma(cors(mux))
}

func svara(w http.ResponseWriter, kod int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(kod)
	json.NewEncoder(w).Encode(v)
}

func fel(w http.ResponseWriter, kod int, text string) {
	svara(w, kod, map[string]string{"fel": text})
}

var tailscale = netip.MustParsePrefix("100.64.0.0/10")

func hemadress(s string) bool {
	a, err := netip.ParseAddr(s)
	if err != nil {
		return false
	}
	a = a.Unmap()
	return a.IsPrivate() || a.IsLoopback() || a.IsLinkLocalUnicast() || tailscale.Contains(a)
}

// baraHemma släpper bara in hemnätverket och Tailscale, även om någon råkar
// öppna porten i routern. IPv6 släpps in när adressen ligger på samma nät.
func baraHemma(nasta http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		if !hemadress(host) && !sammaNat(host) {
			http.Error(w, "Bara hemnätverket", http.StatusForbidden)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy",
			"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
		nasta.ServeHTTP(w, r)
	})
}

func sammaNat(host string) bool {
	ip := net.ParseIP(host)
	if ip == nil || ip.To4() != nil {
		return false
	}
	adresser, _ := net.InterfaceAddrs()
	for _, a := range adresser {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() == nil {
			if ettor, _ := n.Mask.Size(); ettor >= 48 && n.Contains(ip) {
				return true
			}
		}
	}
	return false
}

// cors låter xhu Portal och xhu Mobil, som ligger på en annan adress i
// hemnätverket, anropa servern med sin nyckel. Kakor följer aldrig med.
func cors(nasta http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if o := r.Header.Get("Origin"); o != "" {
			w.Header().Add("Vary", "Origin")
			if hemsida(o) {
				w.Header().Set("Access-Control-Allow-Origin", o)
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE")
			} else if r.Method != http.MethodGet && r.Method != http.MethodHead {
				fel(w, http.StatusForbidden, "Okänd webbsida")
				return
			}
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		nasta.ServeHTTP(w, r)
	})
}

func hemsida(origin string) bool {
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	h := u.Hostname()
	return h == "localhost" || h == varddatorn() || strings.HasSuffix(h, ".local") || hemadress(h)
}

func nyckel(r *http.Request) string {
	if n, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok {
		return n
	}
	if k, err := r.Cookie(kaka); err == nil {
		return k.Value
	}
	return ""
}

func (s *webb) parad(nasta func(http.ResponseWriter, *http.Request, Enhet)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		e, ok := s.lager.hitta(nyckel(r))
		if !ok {
			fel(w, http.StatusUnauthorized, "Inte parad")
			return
		}
		nasta(w, r, e)
	}
}

// info är det enda som syns utan parning: nog för att hitta och visa servern.
func (s *webb) info(w http.ResponseWriter, r *http.Request) {
	svara(w, http.StatusOK, map[string]any{
		"tjanst": "xhu-server", "api": 1, "id": s.lager.Data.ServerID,
		"namn": varddatorn(), "version": version,
	})
}

func stada(namn string) string {
	namn = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, namn))
	if r := []rune(namn); len(r) > 40 {
		namn = string(r[:40])
	}
	return namn
}

func (s *webb) para(w http.ResponseWriter, r *http.Request) {
	var in struct{ Kod, Namn, Typ, MAC string }
	if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") ||
		json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in) != nil {
		fel(w, http.StatusBadRequest, "Skicka JSON med kod, namn och typ")
		return
	}
	namn := stada(in.Namn)
	if namn == "" {
		fel(w, http.StatusBadRequest, "Enheten måste ha ett namn")
		return
	}
	if in.Typ != "dator" && in.Typ != "mobil" && in.Typ != "webb" {
		fel(w, http.StatusBadRequest, "Typ ska vara dator, mobil eller webb")
		return
	}
	mac := ""
	if in.MAC != "" {
		m, err := net.ParseMAC(in.MAC)
		if err != nil || len(m) != 6 {
			fel(w, http.StatusBadRequest, "MAC-adressen är fel")
			return
		}
		mac = m.String()
	}
	kod := strings.NewReplacer(" ", "", "-", "").Replace(in.Kod)
	if err := s.par.prova(kod); err != nil {
		k := http.StatusForbidden
		if errors.Is(err, errLast) {
			k = http.StatusTooManyRequests
		}
		fel(w, k, err.Error())
		return
	}
	e, n, err := s.lager.laggTill(namn, in.Typ, mac)
	if err != nil {
		log.Printf("kan inte spara enheten: %v", err)
		fel(w, http.StatusInternalServerError, "Servern kunde inte spara. Är disken full?")
		return
	}
	log.Printf("parad: %s (%s)", e.Namn, e.Typ)
	svar := map[string]any{"enhet": e, "server": map[string]string{"id": s.lager.Data.ServerID, "namn": varddatorn()}}
	if in.Typ == "webb" {
		// Webbläsaren får nyckeln i en kaka som skript inte kan läsa.
		http.SetCookie(w, &http.Cookie{Name: kaka, Value: n, Path: "/", HttpOnly: true,
			SameSite: http.SameSiteStrictMode, MaxAge: 400 * 24 * 3600})
	} else {
		svar["nyckel"] = n
	}
	svara(w, http.StatusOK, svar)
}

func (s *webb) status(w http.ResponseWriter, r *http.Request, _ Enhet) {
	svara(w, http.StatusOK, s.matare.hamta())
}

func (s *webb) kort(w http.ResponseWriter, r *http.Request, _ Enhet) {
	svara(w, http.StatusOK, gorKort(s.lager.Data.ServerID, s.matare.hamta()))
}

func (s *webb) parkod(w http.ResponseWriter, r *http.Request, _ Enhet) {
	svara(w, http.StatusOK, s.par.visa())
}

func (s *webb) enheter(w http.ResponseWriter, r *http.Request, jag Enhet) {
	svara(w, http.StatusOK, map[string]any{"jag": jag.ID, "enheter": s.lager.alla()})
}

func (s *webb) taBort(w http.ResponseWriter, r *http.Request, _ Enhet) {
	ok, err := s.lager.taBort(r.PathValue("id"))
	switch {
	case err != nil:
		fel(w, http.StatusInternalServerError, "Servern kunde inte spara")
	case !ok:
		fel(w, http.StatusNotFound, "Enheten finns inte")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}
