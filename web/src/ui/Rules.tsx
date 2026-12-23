import type { ReactNode } from 'react';
import { POWER, ROLE, SAMA } from '../text';
import { Card, cn } from './kit';

const H = ({ children }: { children: ReactNode }) => <h3 className="mt-7 mb-2 text-xl text-api">{children}</h3>;

/** Which word stands for which in Secret Hitler. */
export const Kamus = ({ className }: { className?: string }) => (
  <dl className={cn('gap-x-8 sm:columns-2', className)}>
    {SAMA.map(([ours, theirs]) => (
      <div key={ours} className="flex break-inside-avoid items-baseline justify-between gap-3 border-b border-garis py-1.5 leading-tight">
        <dt className="font-bold">{ours}</dt>
        <dd className="text-right text-abu" translate="no">{theirs}</dd>
      </div>
    ))}
  </dl>
);

export function Rules() {
  return (
    <div className="max-w-[65ch] leading-relaxed">
      <p>
        Cara main DALANG sama persis dengan permainan papan Secret Hitler: jumlah peran, isi tumpukan, urutan babak, kuasa, dan
        syarat menangnya tidak diubah. Yang berbeda hanya dunianya, yaitu malam pertunjukan wayang.
      </p>
      <H>Padanan istilah di Secret Hitler</H>
      <Kamus />
      <H>Tiga peran</H>
      <ul className="grid gap-4 sm:grid-cols-3">
        {(['abdi', 'bayang', 'dalang'] as const).map((r) => (
          <li key={r} className="flex gap-3 sm:block">
            <Card art={r} className="w-20 shrink-0 sm:w-full" />
            <div>
              <p className="mt-1 font-judul text-lg">{ROLE[r].name}</p>
              <p className="text-sm">Di Secret Hitler: <span translate="no">{ROLE[r].asal}</span></p>
              <p className="text-abu">{ROLE[r].goal}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4">
        Para Bayang saling mengenal dan tahu siapa Sang Dalang. Di meja 5 sampai 6 pemain, Sang Dalang juga tahu siapa Bayangnya. Di
        meja yang lebih besar ia harus menebak sendiri.
      </p>
      <H>Satu babak</H>
      <ol className="list-decimal space-y-2 pl-5 marker:text-api">
        <li>Giliran Lurah berputar ke kiri. Lurah menunjuk seorang Carik. Pasangan yang terakhir terpilih tidak boleh langsung menjadi Carik lagi (bila tinggal 5 pemain, hanya Carik terakhir yang dilarang).</li>
        <li>Semua pemain memilih setuju atau tolak. Suara dibuka bersamaan. Seri berarti ditolak.</li>
        <li>Bila lolos, Lurah mengambil tiga lakon, membuang satu diam-diam, dan menyerahkan dua kepada Carik. Carik mementaskan satu dan membuang yang lain.</li>
        <li>Lurah dan Carik boleh menceritakan apa yang mereka lihat. Mereka juga boleh berbohong.</li>
      </ol>
      <p className="mt-3">Tumpukan berisi 6 lakon terang dan 11 lakon gelap, jadi lakon gelap tidak selalu berarti pengkhianatan.</p>
      <H>Goro-goro</H>
      <p>Tiga penolakan berturut-turut membuat lakon teratas tampil sendiri. Kuasanya hangus, dan semua orang boleh menjadi Carik lagi.</p>
      <H>Kuasa lakon gelap</H>
      <div className="overflow-x-auto">
        <table className="w-full min-w-md text-left tabular-nums">
          <thead className="text-abu">
            <tr>{['Pemain', 'ke-1', 'ke-2', 'ke-3', 'ke-4', 'ke-5'].map((t) => <th key={t} className="border-b border-garis py-1.5 pr-3 font-medium">{t}</th>)}</tr>
          </thead>
          <tbody>
            {[['5 sampai 6', '', '', 'Intip', 'Padamkan', 'Padamkan'], ['7 sampai 8', '', 'Terawang', 'Tunjuk', 'Padamkan', 'Padamkan'], ['9 sampai 10', 'Terawang', 'Terawang', 'Tunjuk', 'Padamkan', 'Padamkan']].map((r) => (
              <tr key={r[0]}>{r.map((c, i) => <td key={i} className="border-b border-garis py-1.5 pr-3">{c || 'tidak ada'}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 space-y-1">
        {Object.values(POWER).map((p) => <li key={p.name}><strong>{p.name}.</strong> {p.does}</li>)}
      </ul>
      <p className="mt-3">Terawang hanya memperlihatkan kubu. Sang Dalang terlihat sebagai Bayang biasa. Setelah lima lakon gelap, Carik boleh mengusulkan pembatalan; bila Lurah setuju, kedua lakon dibuang dan dihitung sebagai satu penolakan.</p>
      <H>Akhir malam</H>
      <ul className="list-disc space-y-1 pl-5 marker:text-api">
        <li>Abdi menang bila lima lakon terang tampil, atau Sang Dalang dipadamkan.</li>
        <li>Bayang menang bila enam lakon gelap tampil, atau Sang Dalang terpilih sebagai Carik setelah tiga lakon gelap.</li>
      </ul>
      <p className="mt-3">Pemain yang padam tidak boleh bicara, memilih, atau dipilih. Perannya baru dibuka saat permainan selesai.</p>
      <H>Pemain AI</H>
      <p>
        AI bersuara (paling banyak dua) berbicara dengan suara Indonesia, bot hanya menulis di obrolan. Keduanya membaca obrolan tulis dan
        pernyataan, tetapi tidak mendengar obrolan suara. Isi obrolan tulis dikirim ke penyedia AI supaya mereka bisa menjawab.
      </p>
      <H>Sumber</H>
      <p className="text-abu">
        DALANG adalah adaptasi tidak resmi dan nonkomersial dari{' '}
        <a className="text-tulang underline underline-offset-4" href="https://www.secrethitler.com" target="_blank" rel="noreferrer">Secret Hitler</a>{' '}
        karya Mike Boxleiter, Tommy Maranges, dan Mac Schubert. Yang diubah: tema, istilah, gambar, dan suara, serta ditambah versi daring dan pemain
        AI. Aslinya dan adaptasi ini berlisensi{' '}
        <a className="text-tulang underline underline-offset-4" href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.id" target="_blank" rel="noreferrer">CC BY-NC-SA 4.0</a>.
        Para penciptanya tidak terlibat dalam versi ini. Kode sumbernya terbuka di{' '}
        <a className="text-tulang underline underline-offset-4" href="https://github.com/mctosima/dalang" target="_blank" rel="noreferrer">GitHub</a>.
      </p>
    </div>
  );
}
