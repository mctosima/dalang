// Package httpapi is the HTTP surface: sign-in, profile, rooms, statistics and the WebSocket door.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"

	"dalang/internal/auth"
	"dalang/internal/room"
	"dalang/internal/store"
)

type Config struct {
	Origins  []string // allowed front-end origins, e.g. https://dalang.example
	DevLogin bool     // name-only login for local work; never set in production
	Secure   bool     // cookies only over HTTPS
	Trust    bool     // read the client address from CF-Connecting-IP
}

type API struct {
	cfg    Config
	store  *store.Store
	rooms  *room.Manager
	google *auth.Google
	log    *slog.Logger
	limits limiter
}

const cookieName = "dalang_sesi"

func New(cfg Config, s *store.Store, m *room.Manager, g *auth.Google, log *slog.Logger) http.Handler {
	a := &API{cfg: cfg, store: s, rooms: m, google: g, log: log, limits: limiter{hits: map[string]*window{}}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", a.health)
	mux.HandleFunc("GET /api/config", a.config)
	mux.HandleFunc("POST /api/auth/google", a.loginGoogle)
	if cfg.DevLogin {
		mux.HandleFunc("POST /api/auth/dev", a.loginDev)
	}
	mux.HandleFunc("POST /api/auth/logout", a.logout)
	mux.HandleFunc("GET /api/me", a.user(a.me))
	mux.HandleFunc("PATCH /api/me", a.user(a.updateMe))
	mux.HandleFunc("DELETE /api/me", a.user(a.deleteMe))
	mux.HandleFunc("GET /api/stats", a.user(a.stats))
	mux.HandleFunc("GET /api/rooms", a.user(a.listRooms))
	mux.HandleFunc("POST /api/rooms", a.user(a.createRoom))
	mux.HandleFunc("GET /ws/{code}", a.user(a.socket))
	return a.guard(mux)
}

// guard answers CORS and refuses state changes and sockets from other sites. The session cookie
// is SameSite=Lax as well, so this is the second lock on the same door.
func (a *API) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "no-store")
		h.Set("Referrer-Policy", "no-referrer")
		h.Add("Vary", "Origin")
		origin := r.Header.Get("Origin")
		ok := slices.Contains(a.cfg.Origins, origin)
		if ok {
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Access-Control-Allow-Credentials", "true")
		}
		if r.Method == http.MethodOptions {
			h.Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE")
			h.Set("Access-Control-Allow-Headers", "Content-Type")
			h.Set("Access-Control-Max-Age", "86400")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if !ok && (r.Method != http.MethodGet || strings.HasPrefix(r.URL.Path, "/ws/")) {
			fail(w, http.StatusForbidden, "asal permintaan tidak dikenal")
			return
		}
		if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
		}
		next.ServeHTTP(w, r)
	})
}

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, status int, text string) {
	reply(w, status, map[string]string{"error": text})
}

func (a *API) broken(w http.ResponseWriter, what string, err error) {
	a.log.Error(what, "err", err)
	fail(w, http.StatusInternalServerError, "server sedang bermasalah, coba lagi")
}

type handler func(http.ResponseWriter, *http.Request, store.User)

func (a *API) user(next handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(cookieName)
		if err != nil {
			fail(w, http.StatusUnauthorized, "belum masuk")
			return
		}
		u, err := a.store.Session(r.Context(), c.Value)
		if errors.Is(err, store.ErrNotFound) {
			fail(w, http.StatusUnauthorized, "sesi berakhir, silakan masuk lagi")
			return
		}
		if err != nil {
			a.broken(w, "session", err)
			return
		}
		next(w, r, u)
	}
}

func (a *API) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := a.store.Ping(ctx); err != nil {
		fail(w, http.StatusServiceUnavailable, "database")
		return
	}
	rooms, people := a.rooms.Load()
	reply(w, http.StatusOK, map[string]any{"ok": true, "rooms": rooms, "people": people})
}

func (a *API) config(w http.ResponseWriter, _ *http.Request) {
	reply(w, http.StatusOK, map[string]any{"googleClientId": a.google.ClientID, "devLogin": a.cfg.DevLogin, "ai": a.rooms.Talks()})
}

func (a *API) loginGoogle(w http.ResponseWriter, r *http.Request) {
	if !a.limits.allow("login "+a.addr(r), 20, 10*time.Minute) {
		fail(w, http.StatusTooManyRequests, "terlalu banyak percobaan masuk, tunggu beberapa menit")
		return
	}
	var in struct{ Credential, Nonce string }
	if json.NewDecoder(r.Body).Decode(&in) != nil || in.Credential == "" {
		fail(w, http.StatusBadRequest, "permintaan tidak lengkap")
		return
	}
	id, err := a.google.Verify(r.Context(), in.Credential, in.Nonce)
	switch {
	case errors.Is(err, auth.ErrUnavailable):
		a.log.Warn("google keys", "err", err)
		fail(w, http.StatusServiceUnavailable, "Google belum bisa dihubungi, coba lagi sebentar")
		return
	case err != nil:
		fail(w, http.StatusUnauthorized, "Google menolak login ini, silakan ulangi")
		return
	}
	a.open(w, r, "google:"+id.Subject, id.GivenName)
}

func (a *API) loginDev(w http.ResponseWriter, r *http.Request) {
	var in struct{ Name string }
	if json.NewDecoder(r.Body).Decode(&in) != nil || room.CleanName(in.Name) == "" {
		fail(w, http.StatusBadRequest, "isi nama dulu")
		return
	}
	a.open(w, r, "dev:"+room.CleanName(in.Name), in.Name)
}

func (a *API) open(w http.ResponseWriter, r *http.Request, subject, name string) {
	if name = room.CleanName(name); name == "" {
		name = "Pemain"
	}
	u, token, err := a.store.Login(r.Context(), subject, name, int(time.Now().UnixNano()/1000%room.Puppets))
	if err != nil {
		a.broken(w, "login", err)
		return
	}
	a.cookie(w, token, int(store.SessionTTL.Seconds()))
	reply(w, http.StatusOK, u)
}

func (a *API) cookie(w http.ResponseWriter, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: value, Path: "/", MaxAge: age,
		HttpOnly: true, Secure: a.cfg.Secure, SameSite: http.SameSiteLaxMode})
}

func (a *API) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(cookieName); err == nil {
		if err := a.store.Logout(r.Context(), c.Value); err != nil {
			a.broken(w, "logout", err)
			return
		}
	}
	a.cookie(w, "", -1)
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) me(w http.ResponseWriter, _ *http.Request, u store.User) { reply(w, http.StatusOK, u) }

func (a *API) updateMe(w http.ResponseWriter, r *http.Request, u store.User) {
	in := struct {
		Name   *string
		Puppet *int
	}{}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, http.StatusBadRequest, "permintaan tidak lengkap")
		return
	}
	if in.Name != nil {
		if u.Name = room.CleanName(*in.Name); len([]rune(u.Name)) < 2 {
			fail(w, http.StatusBadRequest, "nama minimal 2 huruf")
			return
		}
	}
	if in.Puppet != nil {
		if *in.Puppet < 0 || *in.Puppet >= room.Puppets {
			fail(w, http.StatusBadRequest, "wayang tidak dikenal")
			return
		}
		u.Puppet = *in.Puppet
	}
	if err := a.store.UpdateUser(r.Context(), u); err != nil {
		a.broken(w, "update user", err)
		return
	}
	reply(w, http.StatusOK, u)
}

func (a *API) deleteMe(w http.ResponseWriter, r *http.Request, u store.User) {
	if err := a.store.DeleteUser(r.Context(), u.ID); err != nil {
		a.broken(w, "delete user", err)
		return
	}
	a.cookie(w, "", -1)
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) stats(w http.ResponseWriter, r *http.Request, u store.User) {
	st, err := a.store.Stats(r.Context(), u.ID)
	if err != nil {
		a.broken(w, "stats", err)
		return
	}
	reply(w, http.StatusOK, st)
}

func (a *API) listRooms(w http.ResponseWriter, _ *http.Request, _ store.User) {
	reply(w, http.StatusOK, a.rooms.Public())
}

func (a *API) createRoom(w http.ResponseWriter, r *http.Request, u store.User) {
	if !a.limits.allow("room "+u.ID, 12, 10*time.Minute) {
		fail(w, http.StatusTooManyRequests, "terlalu banyak ruang baru, tunggu beberapa menit")
		return
	}
	var in struct {
		Public bool
		Speed  string
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, http.StatusBadRequest, "permintaan tidak lengkap")
		return
	}
	code, err := a.rooms.Create(u.ID, in.Public, in.Speed)
	if err != nil {
		fail(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	reply(w, http.StatusCreated, map[string]string{"code": code})
}

func (a *API) socket(w http.ResponseWriter, r *http.Request, u store.User) {
	rm := a.rooms.Get(strings.ToUpper(r.PathValue("code")))
	var hosts []string
	for _, o := range a.cfg.Origins {
		if p, err := url.Parse(o); err == nil {
			hosts = append(hosts, p.Host)
		}
	}
	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: hosts,
		CompressionMode: websocket.CompressionContextTakeover, CompressionThreshold: 512})
	if err != nil {
		return
	}
	if rm == nil { // a close code reaches the page's script, an HTTP status would not
		ws.Close(4004, "ruang tidak ditemukan")
		return
	}
	rm.Serve(context.WithoutCancel(r.Context()), ws, u)
}

func (a *API) addr(r *http.Request) string {
	if a.cfg.Trust {
		if ip := r.Header.Get("CF-Connecting-IP"); ip != "" {
			return ip
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}

type window struct {
	from  time.Time
	count int
}

type limiter struct {
	mu   sync.Mutex
	hits map[string]*window
}

func (l *limiter) allow(key string, limit int, per time.Duration) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if len(l.hits) > 10000 {
		for k, w := range l.hits {
			if now.Sub(w.from) > time.Hour {
				delete(l.hits, k)
			}
		}
	}
	w := l.hits[key]
	if w == nil || now.Sub(w.from) > per {
		w = &window{from: now}
		l.hits[key] = w
	}
	w.count++
	return w.count <= limit
}
