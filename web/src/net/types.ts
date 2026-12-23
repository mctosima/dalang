export type Side = 'terang' | 'gelap';
export type Role = 'abdi' | 'bayang' | 'dalang';
export type Phase = 'reveal' | 'nominate' | 'voting' | 'discard' | 'enact' | 'veto' | 'outcome' | 'power' | 'over';
export type PowerKind = '' | 'intip' | 'terawang' | 'tunjuk' | 'padam';
export type Level = 'mudah' | 'sedang' | 'sulit';
export type Speed = 'kilat' | 'normal' | 'santai' | 'bebas';
export type EmoteKind = 'tunjuk' | 'hormat' | 'geleng' | 'tertawa';

export interface User {
  id: string;
  name: string;
  puppet: number;
}
export interface Seat extends User {
  bot: boolean;
  level?: Level;
  voice?: 'andi' | 'gadis';
  online: boolean;
}
export interface Round {
  n: number;
  lurah: string;
  carik: string;
  special: boolean;
  votes: Record<string, boolean> | null;
  voted: boolean;
  passed: boolean;
  vetoed: boolean;
  chaos: boolean;
  lakon: Side | '';
  power: PowerKind;
  powerOn: string;
  drawn: Side[] | null;
  given: Side[] | null;
}
export interface Note {
  round: number;
  kind: 'lurah' | 'carik' | 'intip' | 'terawang';
  target?: string;
  side?: Side;
  tiles?: Side[];
  given?: Side[];
}
export interface Claim {
  round: number;
  by: string;
  kind: 'lurah' | 'carik' | 'intip' | 'terawang' | 'curiga' | 'percaya';
  target?: string;
  side?: Side;
  dark: number;
}
export interface PlayerView extends User {
  bot: boolean;
  alive: boolean;
  role?: Role;
}
export interface View {
  phase: Phase;
  lurah: string;
  rejects: number;
  maxRejects: number;
  bright: number;
  dark: number;
  brightWin: number;
  darkWin: number;
  danger: boolean;
  evil: number;
  powers: PowerKind[];
  deck: number;
  players: PlayerView[];
  you: { id: string; role: Role; alive: boolean; hand?: Side[]; vote?: boolean; canVeto: boolean; notes: Note[] | null } | null;
  rounds: Round[] | null;
  pending: string[] | null;
  choices: string[] | null;
  barred: string[] | null;
  cleared: string[] | null;
  claims: Claim[] | null;
  winner?: Side;
  reason?: 'lima-terang' | 'dalang-padam' | 'enam-gelap' | 'dalang-carik';
}
export interface TableState {
  code: string;
  you: string;
  host: string;
  public: boolean;
  speed: Speed;
  seats: Seat[];
  game: View | null;
  left: number | null;
  voice: Record<string, { muted: boolean }>;
  match: string;
}
export interface ChatMsg {
  id: number;
  by: string;
  name: string;
  text?: string;
  claim?: Claim;
  speech?: 'audio' | 'browser';
  voice?: 'andi' | 'gadis';
  ghost?: boolean;
  at: number;
  /** when this browser received it; clocks of server and phone may differ */
  heard?: number;
}
export interface Config {
  googleClientId: string;
  devLogin: boolean;
  ai: boolean;
}
export interface Stats {
  games: number;
  wins: number;
  roles: Partial<Record<Role, [number, number]>> | null;
  top: { name: string; puppet: number; games: number; wins: number; you?: boolean }[] | null;
  minHumans: number;
}
export interface OpenRoom {
  code: string;
  host: string;
  seats: number;
  puppets: number[];
  speed: Speed;
}
