// Command dalang serves the game DALANG: accounts, tables and voice relay.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"dalang/internal/auth"
	"dalang/internal/httpapi"
	"dalang/internal/mind"
	"dalang/internal/room"
	"dalang/internal/store"
	"dalang/internal/voice"
)

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	port := env("PORT", "3109")
	if len(os.Args) > 1 && os.Args[1] == "health" { // used by the container health check
		c := http.Client{Timeout: 3 * time.Second}
		resp, err := c.Get("http://127.0.0.1:" + port + "/health")
		if err != nil || resp.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}
	log := slog.New(slog.NewTextHandler(os.Stdout, nil))
	if err := run(port, log); err != nil {
		log.Error("stopped", "err", err)
		os.Exit(1)
	}
}

func run(port string, log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	s, err := store.Open(env("DB_PATH", "dalang.sqlite"))
	if err != nil {
		return err
	}
	defer s.Close()
	daily, err := strconv.Atoi(env("AI_DAILY", "4000"))
	if err != nil {
		return fmt.Errorf("AI_DAILY: %w", err)
	}
	// typed nil pointers must not end up in the interfaces
	var brain room.Brain
	if c := mind.New(os.Getenv("AI_BASE_URL"), os.Getenv("AI_API_KEY"), env("AI_MODEL", "default"), daily); c != nil {
		brain = c
	}
	var speech room.Voice
	if c := voice.New(os.Getenv("TTS_URL")); c != nil {
		speech = c
	}
	clock := room.RealTime
	if x, err := strconv.Atoi(os.Getenv("DEV_SPEED")); err == nil && x > 1 && os.Getenv("DEV_LOGIN") == "1" { // for the browser test
		t0 := time.Now()
		clock.Now = func() time.Time { return t0.Add(time.Since(t0) * time.Duration(x)) }
	}
	m, err := room.NewManager(ctx, s, log, clock, brain, speech)
	if err != nil {
		return err
	}
	cfg := httpapi.Config{
		Origins:  strings.Split(env("ORIGINS", "http://localhost:5173"), ","),
		DevLogin: os.Getenv("DEV_LOGIN") == "1",
		Secure:   os.Getenv("DEV_LOGIN") != "1",
		Trust:    os.Getenv("TRUST_PROXY") == "1",
	}
	srv := &http.Server{Addr: env("HOST", "127.0.0.1") + ":" + port, ReadHeaderTimeout: 10 * time.Second,
		Handler: httpapi.New(cfg, s, m, auth.NewGoogle(os.Getenv("GOOGLE_CLIENT_ID")), log)}
	go func() {
		<-ctx.Done()
		sctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(sctx)
	}()
	log.Info("dalang listens", "addr", srv.Addr, "google", os.Getenv("GOOGLE_CLIENT_ID") != "", "devLogin", cfg.DevLogin,
		"ai", brain != nil, "voice", speech != nil)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	m.Wait()
	return nil
}
