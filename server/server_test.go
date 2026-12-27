package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type rigg struct {
	t   *testing.T
	h   http.Handler
	l   *lager
	par *parning
	nu  time.Time
	dir string
}

func nyRigg(t *testing.T) *rigg {
	t.Helper()
	r := &rigg{t: t, dir: t.TempDir(), nu: time.Now()}
	var err error
	if r.l, err = oppnaLager(filepath.Join(r.dir, "enheter.json")); err != nil {
		t.Fatal(err)
	}
	r.par = nyParning(filepath.Join(r.dir, "kod.json"))
	r.par.nu = func() time.Time { return r.nu }
	m := &matare{}
	m.las(context.Background())
	r.h = nyWebb(r.l, r.par, m)
	return r
}

func (r *rigg) anrop(metod, vag, kropp string, extra map[string]string) *httptest.ResponseRecorder {
	q := httptest.NewRequest(metod, vag, bytes.NewBufferString(kropp))
	q.RemoteAddr = "192.168.1.20:5000"
	q.Header.Set("Content-Type", "application/json")
	for k, v := range extra {
		if k == "fran" {
			q.RemoteAddr = v
		} else {
			q.Header.Set(k, v)
		}
	}
	w := httptest.NewRecorder()
	r.h.ServeHTTP(w, q)
	return w
}

func (r *rigg) para(kod, typ string) *httptest.ResponseRecorder {
	return r.anrop("POST", "/api/para", `{"kod":"`+kod+`","namn":"Speldatorn","typ":"`+typ+`","mac":"AA:BB:CC:DD:EE:FF"}`, nil)
}

func (r *rigg) felKod() string {
	if r.par.kod == "000000" {
		return "111111"
	}
	return "000000"
}

func vill(t *testing.T, w *httptest.ResponseRecorder, kod int) {
	t.Helper()
	if w.Code != kod {
		t.Fatalf("fick %d, ville ha %d: %s", w.Code, kod, w.Body)
	}
}

func TestParaOchTaBort(t *testing.T) {
	r := nyRigg(t)
	vill(t, r.anrop("GET", "/api/status", "", nil), 401)
	kod := r.par.kod
	w := r.para(kod[:3]+" "+kod[3:], "dator") // mellanslaget ska inte spela roll
	vill(t, w, 200)
	var svar struct {
		Nyckel string
		Enhet  Enhet
	}
	json.Unmarshal(w.Body.Bytes(), &svar)
	if svar.Enhet.MAC != "aa:bb:cc:dd:ee:ff" || len(svar.Nyckel) != 64 {
		t.Fatalf("fel svar: %+v", svar)
	}
	auth := map[string]string{"Authorization": "Bearer " + svar.Nyckel}
	for _, v := range []string{"status", "kort", "parkod", "enheter"} {
		vill(t, r.anrop("GET", "/api/"+v, "", auth), 200)
	}
	vill(t, r.para(kod, "dator"), 403) // en kod gäller bara en gång

	// Parningen överlever en omstart och nyckeln ligger inte i klartext.
	b, _ := os.ReadFile(filepath.Join(r.dir, "enheter.json"))
	if strings.Contains(string(b), svar.Nyckel) {
		t.Fatal("nyckeln sparas i klartext")
	}
	igen, err := oppnaLager(filepath.Join(r.dir, "enheter.json"))
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := igen.hitta(svar.Nyckel); !ok {
		t.Fatal("parningen försvann vid omstart")
	}

	vill(t, r.anrop("DELETE", "/api/enheter/"+svar.Enhet.ID, "", auth), 204)
	vill(t, r.anrop("GET", "/api/status", "", auth), 401)
}

func TestWebblasareFarKaka(t *testing.T) {
	r := nyRigg(t)
	w := r.para(r.par.kod, "webb")
	vill(t, w, 200)
	k := w.Result().Cookies()
	if len(k) != 1 || !k[0].HttpOnly || k[0].SameSite != http.SameSiteStrictMode {
		t.Fatalf("fel kaka: %v", k)
	}
	if strings.Contains(w.Body.String(), k[0].Value) {
		t.Fatal("nyckeln syns för skript")
	}
	vill(t, r.anrop("GET", "/api/status", "", map[string]string{"Cookie": kaka + "=" + k[0].Value}), 200)
}

func TestGissningLases(t *testing.T) {
	r := nyRigg(t)
	for range maxFel - 1 {
		vill(t, r.para(r.felKod(), "dator"), 403)
	}
	gammal := r.par.kod
	vill(t, r.para(r.felKod(), "dator"), 429)
	if r.par.kod == gammal {
		t.Fatal("koden byttes inte")
	}
	vill(t, r.para(r.par.kod, "dator"), 429) // även rätt kod väntar
	r.nu = r.nu.Add(time.Minute + time.Second)
	for range maxFel {
		r.para(r.felKod(), "dator")
	}
	r.nu = r.nu.Add(time.Minute + time.Second)
	vill(t, r.para(r.par.kod, "dator"), 429) // andra låsningen är längre
	r.nu = r.nu.Add(time.Minute)
	vill(t, r.para(r.par.kod, "dator"), 200)
}

func TestKodenGarUt(t *testing.T) {
	r := nyRigg(t)
	gammal := r.par.kod
	r.nu = r.nu.Add(kodGiltig + time.Second)
	w := r.para(gammal, "dator")
	if r.par.kod == gammal {
		t.Skip("samma kod slumpades igen")
	}
	vill(t, w, 403)
}

func TestBaraHemma(t *testing.T) {
	r := nyRigg(t)
	for fran, kod := range map[string]int{
		"192.168.1.5:1": 200, "10.0.2.2:1": 200, "100.100.1.1:1": 200, "[fe80::1%eth0]:1": 200,
		"8.8.8.8:1": 403, "172.40.0.1:1": 403, "[2001:db8::1]:1": 403,
	} {
		if w := r.anrop("GET", "/api/info", "", map[string]string{"fran": fran}); w.Code != kod {
			t.Errorf("%s fick %d, ville ha %d", fran, w.Code, kod)
		}
	}
}

func TestAndraWebbsidor(t *testing.T) {
	r := nyRigg(t)
	for origin, ok := range map[string]bool{
		"http://192.168.1.10:8080": true, "http://xhu-os.local": true, "https://example.com": false, "http://8.8.8.8": false, "null": false,
	} {
		w := r.anrop("OPTIONS", "/api/para", "", map[string]string{"Origin": origin})
		if (w.Header().Get("Access-Control-Allow-Origin") != "") != ok {
			t.Errorf("%s: fel CORS-svar", origin)
		}
		if w.Header().Get("Access-Control-Allow-Credentials") != "" {
			t.Error("kakor får aldrig följa med")
		}
	}
	vill(t, r.anrop("POST", "/api/para", `{"kod":"`+r.par.kod+`","namn":"x","typ":"dator"}`,
		map[string]string{"Origin": "https://example.com"}), 403)
}

func TestKortVarnar(t *testing.T) {
	nej := false
	s := Status{Namn: "xhu-server", Disk: Matt{95, 100}, Natstrom: &nej}
	if k := gorKort("1", s); k.Lage != "varning" || k.Text != "Disken är 95 % full" {
		t.Fatalf("%+v", k)
	}
	if k := gorKort("1", Status{Disk: Matt{10, 100}}); k.Lage != "ok" {
		t.Fatalf("%+v", k)
	}
}

func TestTolkaGPU(t *testing.T) {
	g := tolkaGPU("NVIDIA GeForce GTX 980M, 580.126.09, 51, 3, 120, 8192\n")
	if g == nil || g.Grader != 51 || g.Minne.Totalt != 8<<30 || g.Drivrutin != "580.126.09" {
		t.Fatalf("%+v", g)
	}
	if tolkaGPU("NVIDIA-SMI has failed") != nil {
		t.Fatal("ett felmeddelande tolkades som ett grafikkort")
	}
}
