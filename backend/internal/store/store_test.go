package store

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"
)

func TestStore(t *testing.T) {
	ctx := context.Background()
	s, err := Open(filepath.Join(t.TempDir(), "t.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	u, tok, err := s.Login(ctx, "google:1", "Sari", 3)
	if err != nil {
		t.Fatal(err)
	}
	again, tok2, err := s.Login(ctx, "google:1", "Other", 5)
	if err != nil || again != u || tok2 == tok {
		t.Fatalf("second login keeps the account and opens a new session: %+v %v", again, err)
	}
	u.Name, u.Puppet = "Sari K", 7
	if err := s.UpdateUser(ctx, u); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Session(ctx, tok); err != nil || got != u {
		t.Fatalf("session: %+v %v", got, err)
	}
	for i, humans := range []int{1, 4} {
		if err := s.SaveMatch(ctx, Match{ID: RandomID(8), Players: 5, Humans: humans, Winner: "terang", Reason: "lima-terang",
			Scenes: 6, Started: time.Now(), Ended: time.Now(), Results: []Result{{u.ID, "abdi", i == 0}, {"gone", "dalang", false}}}); err != nil {
			t.Fatal(err)
		}
	}
	st, err := s.Stats(ctx, u.ID)
	if err != nil || st.Games != 2 || st.Wins != 1 || st.Roles["abdi"] != [2]int{2, 1} {
		t.Fatalf("own stats: %+v %v", st, err)
	}
	if len(st.Top) != 1 || st.Top[0].Games != 1 || !st.Top[0].You {
		t.Fatalf("games with bots do not count for the ranking: %+v", st.Top)
	}
	if err := s.SaveRoom(ctx, "ABCD", []byte("x")); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveRoom(ctx, "ABCD", []byte("y")); err != nil {
		t.Fatal(err)
	}
	if rooms, err := s.Rooms(ctx, time.Hour); err != nil || len(rooms) != 1 || string(rooms[0]) != "y" {
		t.Fatalf("rooms: %q %v", rooms, err)
	}
	if err := s.Logout(ctx, tok); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Session(ctx, tok); !errors.Is(err, ErrNotFound) {
		t.Fatalf("after logout: %v", err)
	}
	if err := s.DeleteUser(ctx, u.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Session(ctx, tok2); !errors.Is(err, ErrNotFound) {
		t.Fatalf("after account deletion: %v", err)
	}
}
