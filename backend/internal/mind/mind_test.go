package mind

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestParse(t *testing.T) {
	a, err := parse("Baik.\n```json\n{\"aksi\":\"tolak\",\"kata\":\"Aku curiga.\",\"kesan\":{\"Bagas\":2,\"Wulan\":\"x\"}}\n```")
	if err != nil || string(a.Action) != `"tolak"` || a.Say != "Aku curiga." || a.Mood["Bagas"] != 2 || len(a.Mood) != 1 {
		t.Fatalf("%+v %v", a, err)
	}
	if a, err := parse(`{"aksi":["A","B"],"kata":null}`); err != nil || a.Say != "" {
		t.Fatalf("%+v %v", a, err)
	}
	for _, bad := range []string{"", "maaf", "{oops}", "}{"} {
		if _, err := parse(bad); !errors.Is(err, ErrAnswer) {
			t.Errorf("%q: %v", bad, err)
		}
	}
}

func TestAskAndBudget(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer k" {
			w.WriteHeader(401)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": `{"kata":"halo"}`}}}})
	}))
	defer srv.Close()
	c := New(srv.URL+"/v1/", "k", "m", 2)
	for range 2 {
		if a, err := c.Ask(context.Background(), "s", "u"); err != nil || a.Say != "halo" {
			t.Fatalf("%+v %v", a, err)
		}
	}
	if _, err := c.Ask(context.Background(), "s", "u"); !errors.Is(err, ErrBudget) {
		t.Fatalf("budget: %v", err)
	}
	if New(srv.URL, "", "m", 1) != nil {
		t.Fatal("no key, no client")
	}
}
