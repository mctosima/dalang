// Package store keeps accounts, sessions, finished games and room snapshots in SQLite.
package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"time"

	_ "modernc.org/sqlite"
)

var ErrNotFound = errors.New("tidak ditemukan")

const SessionTTL = 60 * 24 * time.Hour

type Store struct{ db *sql.DB }

// User is an account. ID is random, so other players never see anything from Google.
type User struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Puppet int    `json:"puppet"`
}

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE, name TEXT NOT NULL, puppet INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user);
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY, players INTEGER NOT NULL, humans INTEGER NOT NULL, winner TEXT NOT NULL,
  reason TEXT NOT NULL, scenes INTEGER NOT NULL, started INTEGER NOT NULL, ended INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS match_players (
  match TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL, won INTEGER NOT NULL, PRIMARY KEY (match, user));
CREATE INDEX IF NOT EXISTS match_players_user ON match_players(user);
CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, data BLOB NOT NULL, updated INTEGER NOT NULL);
`

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path+"?_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // one writer; the load is a handful of rows a minute
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db}, nil
}

func (s *Store) Close() error                   { return s.db.Close() }
func (s *Store) Ping(ctx context.Context) error { return s.db.PingContext(ctx) }

// RandomID returns n random bytes in hex.
func RandomID(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func hash(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

// Login finds or creates the account and opens a session.
func (s *Store) Login(ctx context.Context, subject, name string, puppet int) (User, string, error) {
	now := time.Now()
	_, err := s.db.ExecContext(ctx, `INSERT INTO users(id, subject, name, puppet, created) VALUES(?,?,?,?,?)
		ON CONFLICT(subject) DO NOTHING`, RandomID(8), subject, name, puppet, now.Unix())
	if err != nil {
		return User{}, "", err
	}
	var u User
	if err := s.db.QueryRowContext(ctx, `SELECT id, name, puppet FROM users WHERE subject=?`, subject).
		Scan(&u.ID, &u.Name, &u.Puppet); err != nil {
		return User{}, "", err
	}
	token := RandomID(32)
	if _, err := s.db.ExecContext(ctx, `INSERT INTO sessions(hash, user, expires) VALUES(?,?,?)`,
		hash(token), u.ID, now.Add(SessionTTL).Unix()); err != nil {
		return User{}, "", err
	}
	_, _ = s.db.ExecContext(ctx, `DELETE FROM sessions WHERE expires<?`, now.Unix())
	return u, token, nil
}

func (s *Store) Session(ctx context.Context, token string) (User, error) {
	var u User
	err := s.db.QueryRowContext(ctx, `SELECT u.id, u.name, u.puppet FROM sessions s JOIN users u ON u.id=s.user
		WHERE s.hash=? AND s.expires>?`, hash(token), time.Now().Unix()).Scan(&u.ID, &u.Name, &u.Puppet)
	if errors.Is(err, sql.ErrNoRows) {
		return u, ErrNotFound
	}
	return u, err
}

func (s *Store) Logout(ctx context.Context, token string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE hash=?`, hash(token))
	return err
}

func (s *Store) UpdateUser(ctx context.Context, u User) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET name=?, puppet=? WHERE id=?`, u.Name, u.Puppet, u.ID)
	return err
}

// DeleteUser removes the account, its sessions and its results.
func (s *Store) DeleteUser(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM users WHERE id=?`, id)
	return err
}

type Result struct {
	User string
	Role string
	Won  bool
}

type Match struct {
	ID              string
	Players, Humans int
	Winner, Reason  string
	Scenes          int
	Started, Ended  time.Time
	Results         []Result
}

func (s *Store) SaveMatch(ctx context.Context, m Match) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `INSERT INTO matches VALUES(?,?,?,?,?,?,?,?)`, m.ID, m.Players, m.Humans,
		m.Winner, m.Reason, m.Scenes, m.Started.Unix(), m.Ended.Unix()); err != nil {
		return err
	}
	for _, r := range m.Results {
		// an account deleted during the game has no row to refer to any more
		if _, err := tx.ExecContext(ctx, `INSERT INTO match_players SELECT ?, id, ?, ? FROM users WHERE id=?`,
			m.ID, r.Role, r.Won, r.User); err != nil {
			return err
		}
	}
	return tx.Commit()
}

type Record struct {
	Name   string `json:"name"`
	Puppet int    `json:"puppet"`
	Games  int    `json:"games"`
	Wins   int    `json:"wins"`
	You    bool   `json:"you,omitempty"`
}

type Stats struct {
	Games  int               `json:"games"`
	Wins   int               `json:"wins"`
	Roles  map[string][2]int `json:"roles"` // role → games, wins
	Top    []Record          `json:"top"`
	MinTop int               `json:"minHumans"`
}

// MinHumans is how many people a game needs to count for the ranking.
const MinHumans = 3

func (s *Store) Stats(ctx context.Context, user string) (Stats, error) {
	st := Stats{Roles: map[string][2]int{}, Top: []Record{}, MinTop: MinHumans}
	rows, err := s.db.QueryContext(ctx, `SELECT role, COUNT(*), SUM(won) FROM match_players WHERE user=? GROUP BY role`, user)
	if err != nil {
		return st, err
	}
	for rows.Next() {
		var role string
		var g, w int
		if err := rows.Scan(&role, &g, &w); err != nil {
			rows.Close()
			return st, err
		}
		st.Roles[role] = [2]int{g, w}
		st.Games += g
		st.Wins += w
	}
	if err := rows.Close(); err != nil {
		return st, err
	}
	rows, err = s.db.QueryContext(ctx, `SELECT u.id, u.name, u.puppet, COUNT(*) g, SUM(p.won) w
		FROM match_players p JOIN matches m ON m.id=p.match JOIN users u ON u.id=p.user
		WHERE m.humans>=? GROUP BY u.id ORDER BY w DESC, g ASC, u.created ASC LIMIT 20`, MinHumans)
	if err != nil {
		return st, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var r Record
		if err := rows.Scan(&id, &r.Name, &r.Puppet, &r.Games, &r.Wins); err != nil {
			return st, err
		}
		r.You = id == user
		st.Top = append(st.Top, r)
	}
	return st, rows.Err()
}

func (s *Store) SaveRoom(ctx context.Context, code string, data []byte) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO rooms VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET data=excluded.data, updated=excluded.updated`,
		code, data, time.Now().Unix())
	return err
}

func (s *Store) DeleteRoom(ctx context.Context, code string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM rooms WHERE code=?`, code)
	return err
}

// Rooms returns the snapshots younger than maxAge and drops the rest.
func (s *Store) Rooms(ctx context.Context, maxAge time.Duration) ([][]byte, error) {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM rooms WHERE updated<?`, time.Now().Add(-maxAge).Unix()); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT data FROM rooms`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out [][]byte
	for rows.Next() {
		var b []byte
		if err := rows.Scan(&b); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}
