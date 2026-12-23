// The twelve original puppets of DALANG. The order is the puppet number the server knows.
export interface Puppet {
  name: string;
  title: string;
  /** cloth, second cloth, face, accent */
  colors: [string, string, string, string];
}

export const CAST: Puppet[] = [
  { name: 'Lintang', title: 'Pembaca bintang', colors: ['#2f4f9d', '#c8472f', '#f0c98a', '#f2c14e'] },
  { name: 'Sekar', title: 'Penari istana', colors: ['#c23a55', '#1f7a6b', '#f4dcb4', '#f0a63a'] },
  { name: 'Gending', title: 'Penabuh gong', colors: ['#1f7f86', '#b5542a', '#d99a5b', '#e8b23c'] },
  { name: 'Mbok Jamu', title: 'Peracik jamu', colors: ['#4f8a3c', '#c9772b', '#e6b988', '#d9482f'] },
  { name: 'Semprong', title: 'Pelawak lampu', colors: ['#d08a24', '#394a86', '#fbf1dc', '#d23f2d'] },
  { name: 'Gimbal', title: 'Raksasa pemalu', colors: ['#5a3a24', '#2f7d5b', '#c23a24', '#f1d06a'] },
  { name: 'Kunang', title: 'Putri kunang-kunang', colors: ['#7f9a2a', '#24596e', '#f3e2a8', '#ffe07a'] },
  { name: 'Resi Embun', title: 'Pertapa gunung', colors: ['#dfe3dc', '#6f8c9c', '#caa07a', '#9fb7bf'] },
  { name: 'Perahu', title: 'Nakhoda', colors: ['#1d5f8a', '#e0dcc6', '#a8693c', '#e05a35'] },
  { name: 'Nini Tenun', title: 'Penenun tua', colors: ['#8a2f3f', '#d2a24a', '#d8b08c', '#3e7f86'] },
  { name: 'Tanduk', title: 'Penjaga gerbang', colors: ['#3a3f48', '#b2331f', '#b98650', '#d8d2c0'] },
  { name: 'Rimba', title: 'Pemburu jejak', colors: ['#2f6b3a', '#a8622c', '#c98d5a', '#9ec23f'] },
];
