package auth

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func TestVerify(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	other, _ := rsa.GenerateKey(rand.Reader, 2048)
	up := true
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if !up {
			http.Error(w, "down", 500)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{map[string]string{
			"kid": "k1", "kty": "RSA",
			"n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()),
			"e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes()),
		}}})
	}))
	defer srv.Close()
	now := time.Now()
	sign := func(k *rsa.PrivateKey, change func(jwt.MapClaims)) string {
		c := jwt.MapClaims{"iss": "https://accounts.google.com", "aud": "app", "sub": "42", "given_name": "Sari",
			"nonce": "n1", "iat": now.Unix(), "exp": now.Add(time.Hour).Unix()}
		if change != nil {
			change(c)
		}
		tok := jwt.NewWithClaims(jwt.SigningMethodRS256, c)
		tok.Header["kid"] = "k1"
		s, err := tok.SignedString(k)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	fresh := func() *Google { g := NewGoogle("app"); g.JWKSURL = srv.URL; return g }

	id, err := fresh().Verify(context.Background(), sign(key, nil), "n1")
	if err != nil || id.Subject != "42" || id.GivenName != "Sari" {
		t.Fatalf("good token: %+v %v", id, err)
	}
	for name, tok := range map[string]string{
		"other app":    sign(key, func(c jwt.MapClaims) { c["aud"] = "other" }),
		"other issuer": sign(key, func(c jwt.MapClaims) { c["iss"] = "https://evil.example" }),
		"expired":      sign(key, func(c jwt.MapClaims) { c["exp"] = now.Add(-time.Hour).Unix() }),
		"no expiry":    sign(key, func(c jwt.MapClaims) { delete(c, "exp") }),
		"forged":       sign(other, nil),
		"other login":  sign(key, func(c jwt.MapClaims) { c["nonce"] = "n2" }),
		"no nonce":     sign(key, func(c jwt.MapClaims) { delete(c, "nonce") }),
		"garbage":      "a.b.c",
	} {
		if _, err := fresh().Verify(context.Background(), tok, "n1"); !errors.Is(err, ErrUnauthorized) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := fresh().Verify(context.Background(), sign(key, func(c jwt.MapClaims) { delete(c, "nonce") }), ""); !errors.Is(err, ErrUnauthorized) {
		t.Errorf("empty nonce: %v", err)
	}
	up = false
	if _, err := fresh().Verify(context.Background(), sign(key, nil), "n1"); !errors.Is(err, ErrUnavailable) {
		t.Errorf("keys down: %v", err)
	}
}
