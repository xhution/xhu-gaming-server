// xhu-server är tjänsten på xhu gaming server: webbsidan, ihopkopplingen
// och statusen. "xhu-server skarm" ritar rutan på datorns egen skärm.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
)

// version sätts när systemet byggs (-ldflags "-X main.version=...").
var version = "dev"

func env(namn, standard string) string {
	if v := os.Getenv(namn); v != "" {
		return v
	}
	return standard
}

func main() {
	runDir := env("RUNTIME_DIRECTORY", "/run/xhu-server")
	if len(os.Args) > 1 && os.Args[1] == "skarm" {
		skarm(filepath.Join(runDir, "kod.json"))
		return
	}

	lager, err := oppnaLager(filepath.Join(env("STATE_DIRECTORY", "/var/lib/xhu-server"), "enheter.json"))
	if err != nil {
		log.Fatalf("kan inte läsa parade enheter: %v", err)
	}
	par := nyParning(filepath.Join(runDir, "kod.json"))
	if err := par.skriv(); err != nil {
		log.Fatalf("kan inte skriva parkoden: %v", err)
	}
	matare := &matare{}

	ctx, stopp := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stopp()
	go par.rotera(ctx)
	go matare.kor(ctx)

	srv := &http.Server{
		Addr:              env("XHU_ADRESS", ":80"),
		Handler:           nyWebb(lager, par, matare),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}
	go func() {
		<-ctx.Done()
		c, avbryt := context.WithTimeout(context.Background(), 5*time.Second)
		defer avbryt()
		srv.Shutdown(c)
	}()
	log.Printf("xhu gaming server %s lyssnar på %s", version, srv.Addr)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
