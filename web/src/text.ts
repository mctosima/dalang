import type { Claim, Level, PowerKind, Role, Side, Speed, View } from './net/types';

/** `asal` is the name in Secret Hitler. */
export const ROLE: Record<Role, { name: string; asal: string; side: Side; goal: string }> = {
  abdi: { name: 'Abdi', asal: 'Liberal', side: 'terang', goal: 'Tampilkan lima lakon terang, atau padamkan Sang Dalang. Anda tidak tahu siapa kawan dan siapa Bayang.' },
  bayang: { name: 'Bayang', asal: 'Fascist', side: 'gelap', goal: 'Loloskan enam lakon gelap, atau jadikan Sang Dalang terpilih sebagai Carik setelah tiga lakon gelap. Jangan sampai ketahuan.' },
  dalang: { name: 'Sang Dalang', asal: 'Hitler', side: 'gelap', goal: 'Anda memimpin Bayang. Tampillah seperti Abdi paling jujur, lalu terpilihlah sebagai Carik setelah tiga lakon gelap.' },
};
export const POWER: Record<Exclude<PowerKind, ''>, { name: string; does: string }> = {
  intip: { name: 'Intip', does: 'Lurah melihat tiga lakon berikutnya.' },
  terawang: { name: 'Terawang', does: 'Lurah melihat kubu seorang pemain.' },
  tunjuk: { name: 'Tunjuk', does: 'Lurah menunjuk Lurah berikutnya.' },
  padam: { name: 'Padamkan', does: 'Lurah memadamkan seorang pemain.' },
};
/** The words of this game next to those of Secret Hitler. */
export const SAMA: [ours: string, theirs: string][] = [
  ['Abdi', 'Liberal'],
  ['Bayang', 'Fascist'],
  ['Sang Dalang', 'Hitler'],
  ['Lurah', 'President'],
  ['Carik', 'Chancellor'],
  ['Setuju, tolak', 'Ja!, Nein!'],
  ['Lakon terang', 'Liberal policy'],
  ['Lakon gelap', 'Fascist policy'],
  ['Goro-goro', 'Tiga pemilihan gagal'],
  ['Intip', 'Policy peek'],
  ['Terawang', 'Investigate loyalty'],
  ['Tunjuk', 'Special election'],
  ['Padamkan', 'Execution'],
  ['Batal keduanya', 'Veto'],
];
export const LEVEL: Record<Level, string> = { mudah: 'Mudah', sedang: 'Sedang', sulit: 'Sulit' };
export const SPEED: Record<Speed, [name: string, hint: string]> = {
  kilat: ['Kilat', 'waktu berpikir setengahnya'],
  normal: ['Normal', '1 menit untuk memilih'],
  santai: ['Santai', 'dua kali lebih lama'],
  bebas: ['Tanpa batas', 'menunggu semua orang'],
};
export const REASON: Record<NonNullable<View['reason']>, string> = {
  'lima-terang': 'Lima lakon terang sudah tampil. Fajar menyingsing dan blencong tetap menyala.',
  'dalang-padam': 'Sang Dalang dipadamkan. Tanpa tangannya, para Bayang tinggal kulit kosong.',
  'enam-gelap': 'Enam lakon gelap sudah tampil. Jelaga menutup seluruh kelir.',
  'dalang-carik': 'Sang Dalang terpilih sebagai Carik. Malam ini panggung miliknya.',
};
export const side = (s?: Side | '') => (s === 'terang' ? 'terang' : 'gelap');
export const camp = (s?: Side) => (s === 'terang' ? 'Abdi' : 'Bayang');

export function mix(dark: number, of: number): string {
  if (dark === 0) return `${of} terang`;
  if (dark === of) return `${of} gelap`;
  return `${dark} gelap dan ${of - dark} terang`;
}
export function claimText(c: Claim, name: (id?: string) => string): string {
  switch (c.kind) {
    case 'lurah': return `Babak ${c.round}, saya mengambil ${mix(c.dark, 3)}.`;
    case 'carik': return `Babak ${c.round}, saya menerima ${mix(c.dark, 2)}.`;
    case 'intip': return `Tiga lakon berikutnya: ${mix(c.dark, 3)}.`;
    case 'terawang': return `Saya menerawang ${name(c.target)}: kubu ${camp(c.side)}.`;
    case 'curiga': return `Saya curiga pada ${name(c.target)}.`;
    case 'percaya': return `Saya percaya ${name(c.target)}.`;
  }
}
