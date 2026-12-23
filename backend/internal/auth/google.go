// Package auth verifies the ID tokens that Google signs when somebody logs in.
package auth

import (
	"context"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

var (
	// ErrUnauthorized covers every token that is malformed, forged, expired or for another app.
	ErrUnauthorized = errors.New("token Google tidak sah")
	// ErrUnavailable means that Google's keys could not be fetched, so nothing was decided.
	ErrUnavailable = errors.New("Google belum bisa dihubungi")
)

const JWKSURL = "https://www.googleapis.com/oauth2/v3/certs"

// Identity is what the game keeps from a Google account: a stable ID and a first name to suggest.
// The e-mail address and the picture are never read.
type Identity struct{ Subject, GivenName string }

type Google struct {
	ClientID string
	JWKSURL  string
	HTTP     *http.Client
	Now      func() time.Time

	mu      sync.Mutex
	keys    map[string]*rsa.PublicKey
	fetched time.Time
}

func NewGoogle(clientID string) *Google {
	return &Google{ClientID: clientID, JWKSURL: JWKSURL, HTTP: &http.Client{Timeout: 8 * time.Second}, Now: time.Now}
}

type claims struct {
	jwt.RegisteredClaims
	Name      string `json:"name"`
	GivenName string `json:"given_name"`
	Nonce     string `json:"nonce"`
}

// Verify checks a token and that it was made for this login: the browser chose the nonce before it
// left for Google.
func (g *Google) Verify(ctx context.Context, token, nonce string) (Identity, error) {
	if g.ClientID == "" {
		return Identity{}, ErrUnavailable
	}
	var c claims
	_, err := jwt.ParseWithClaims(token, &c, func(t *jwt.Token) (any, error) {
		kid, _ := t.Header["kid"].(string)
		return g.key(ctx, kid)
	}, jwt.WithValidMethods([]string{"RS256"}), jwt.WithAudience(g.ClientID),
		jwt.WithExpirationRequired(), jwt.WithIssuedAt(), jwt.WithLeeway(time.Minute), jwt.WithTimeFunc(g.Now))
	if errors.Is(err, ErrUnavailable) {
		return Identity{}, ErrUnavailable
	}
	if err != nil || nonce == "" || c.Nonce != nonce || c.Subject == "" || len(c.Subject) > 255 ||
		!slices.Contains([]string{"accounts.google.com", "https://accounts.google.com"}, c.Issuer) {
		return Identity{}, ErrUnauthorized
	}
	name := strings.TrimSpace(c.GivenName)
	if name == "" {
		name = strings.TrimSpace(c.Name)
	}
	return Identity{Subject: c.Subject, GivenName: name}, nil
}

func (g *Google) key(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	age := g.Now().Sub(g.fetched)
	if k := g.keys[kid]; k != nil && age < 6*time.Hour {
		return k, nil
	}
	if g.keys != nil && age < time.Minute { // unknown key right after a refresh: forged
		return nil, ErrUnauthorized
	}
	if err := g.refresh(ctx); err != nil {
		if k := g.keys[kid]; k != nil && age < 24*time.Hour {
			return k, nil
		}
		return nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	if k := g.keys[kid]; k != nil {
		return k, nil
	}
	return nil, ErrUnauthorized
}

func (g *Google) refresh(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, g.JWKSURL, nil)
	if err != nil {
		return err
	}
	resp, err := g.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	var set struct {
		Keys []struct{ Kid, Kty, N, E string }
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&set); err != nil {
		return err
	}
	keys := map[string]*rsa.PublicKey{}
	for _, k := range set.Keys {
		n, err1 := base64.RawURLEncoding.DecodeString(k.N)
		e, err2 := base64.RawURLEncoding.DecodeString(k.E)
		if k.Kty != "RSA" || err1 != nil || err2 != nil {
			continue
		}
		keys[k.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(new(big.Int).SetBytes(e).Int64())}
	}
	if len(keys) == 0 {
		return errors.New("no keys")
	}
	g.keys, g.fetched = keys, g.Now()
	return nil
}
