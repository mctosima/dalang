<div align="center">

<img src="docs/dalang.webp" alt="Panggung wayang DALANG: bayangan di kelir, lalu para wayang di bawah blencong" width="100%">

# DALANG

**Temukan Sang Dalang sebelum lampunya padam.**

Permainan peran rahasia untuk 5 sampai 10 orang, di peramban, dengan panggung wayang 3D,<br>obrolan suara, dan pemain AI. Cara mainnya persis Secret Hitler.

[![Main sekarang](https://img.shields.io/badge/main_sekarang-dalang.mctm.web.id-F2A93B?style=for-the-badge&labelColor=1B100B)](https://dalang.mctm.web.id)

![Three.js](https://img.shields.io/badge/Three.js-0.188-1B100B?logo=threedotjs&logoColor=F2A93B)
![React](https://img.shields.io/badge/React-19-1B100B?logo=react&logoColor=F2A93B)
![Go](https://img.shields.io/badge/Go-1.26-1B100B?logo=go&logoColor=F2A93B)
![SQLite](https://img.shields.io/badge/SQLite-1B100B?logo=sqlite&logoColor=F2A93B)
![Cloudflare](https://img.shields.io/badge/Cloudflare-aset_statis-1B100B?logo=cloudflare&logoColor=F2A93B)
[![Lisensi](https://img.shields.io/badge/lisensi-CC_BY--NC--SA_4.0-1B100B)](LICENSE)

</div>

> [!NOTE]
> DALANG adalah **adaptasi tidak resmi dan nonkomersial** dari [Secret Hitler](https://www.secrethitler.com)
> karya Mike Boxleiter, Tommy Maranges, dan Mac Schubert. Aturannya sama; yang berbeda adalah tema, istilah,
> gambar, dan suaranya. Para pencipta aslinya tidak terlibat. Lihat [Sumber dan lisensi](#sumber-dan-lisensi).

## Ceritanya

Malam ini ada pertunjukan. Sebagian besar pemain adalah **Abdi** yang menjaga lampu blencong tetap menyala.
Beberapa di antaranya **Bayang**, dan satu adalah **Sang Dalang**. Bayang saling mengenal. Abdi tidak tahu
siapa pun. Setiap babak, meja memilih dua orang untuk mementaskan satu lakon, lalu semua orang berdebat
tentang siapa yang berbohong.

<p align="center"><img src="docs/kartu.webp" alt="Kartu lakon terang, lakon gelap, Abdi, Bayang, dan Sang Dalang" width="88%"></p>

| Di Secret Hitler | Di DALANG |
| --- | --- |
| President, Chancellor | **Lurah**, **Carik** |
| Liberal, Fascist, Hitler | **Abdi**, **Bayang**, **Sang Dalang** |
| Liberal policy, Fascist policy | **Lakon terang**, **lakon gelap** |
| Policy peek, investigate, special election, execution | **Intip**, **Terawang**, **Tunjuk**, **Padamkan** |
| Election tracker, chaos | **Tolak**, **goro-goro** |
| Ja!, Nein!, veto | **Setuju**, **tolak**, **batal keduanya** |

## Yang ada di dalamnya

<table>
<tr>
<td width="50%"><img src="docs/lurah.webp" alt="Giliran Lurah mengajukan Carik"></td>
<td width="50%"><img src="docs/lakon-gelap.webp" alt="Lakon gelap tampil sebagai bayangan di kelir"></td>
</tr>
</table>

- **Panggung 3D sungguhan.** Wayang kulit bersendi dari Three.js, dengan tatahan yang benar-benar meloloskan
  cahaya. Bayangan di kelir dihitung dari lampu yang bergoyang, makin jauh dari kain makin kabur. Makin
  banyak lakon gelap, makin redup malamnya.
- **Obrolan suara dan tulis.** Suara mengalir langsung antarperamban. Bila jaringan menghalangi, atau meja
  dibuka untuk umum, suara lewat server supaya alamat IP pemain tidak terlihat oleh pemain lain.
- **Pemain AI, tiga tingkat kesulitan.** Paling banyak dua AI bersuara per meja, ditambah bot yang hanya
  menulis. Mereka menalar siapa yang mungkin berbohong dari suara dan pernyataan, lalu berbicara lewat
  model bahasa.
- **Rahasia tetap rahasia.** Server hanya mengirim yang boleh dilihat tiap pemain. Membuka alat pengembang
  di peramban tidak membocorkan peran siapa pun.
- **Ringan dibuka.** Gambar panggung langsung tampil, lalu versi 3D-nya menyusul. Mutu gambar turun sendiri
  bila perangkat kewalahan.
- **Bisa dari ponsel**, tetap bisa dimainkan tanpa WebGL, dan menghormati setelan "kurangi gerakan".
- **Pembuka yang bisa dimainkan.** Enam adegan pendek di panggung menjelaskan aturannya, lengkap dengan padanan
  istilah Secret Hitler. Tampil sekali saat pertama duduk di meja, dan bisa dilewati.
- **Musik gamelan Jawa.** Ditabuh langsung di peramban dalam bentuk ketawang, berlaras slendro, dan makin sering
  pelog saat malam makin gelap. Musik mengecil sendiri ketika ada yang bicara.
- **Semua gambar dan suara gamelan dibuat oleh kode.** Tidak ada aset yang diunduh dari tempat lain selain
  huruf dan ikon antarmuka.

<p align="center"><img src="docs/ponsel.webp" alt="Tampilan di ponsel: memilih, mementaskan lakon, lakon tampil, dan akhir permainan" width="92%"></p>

## Cara kerjanya

```mermaid
flowchart LR
  P["Peramban<br>React + Three.js"] <-- "berkas statis<br>dan WebSocket" --> CF["Cloudflare"]
  CF <-- "Tunnel" --> G["Server permainan<br>Go"]
  P <-- "suara langsung<br>WebRTC" --> P2["Peramban lain"]
  G --> DB[("SQLite")]
  G -- "kalimat AI" --> L["Model bahasa<br>API setara OpenAI"]
  G -- "teks jadi suara" --> T["edge-tts<br>kontainer terpisah"]
```

| Folder | Isi |
| --- | --- |
| `web/src/stage` | Panggung, wayang, cahaya, dan bayangan |
| `web/src/art` | Kode yang menggambar wayang, ukiran, dan kartu |
| `web/src/ui`, `web/src/net` | Antarmuka, sambungan, dan obrolan suara |
| `backend/internal/game` | Aturan permainan dan penalaran bot, tanpa jaringan |
| `backend/internal/room` | Meja, jam, obrolan, dan pemain AI |
| `tts` | Layanan suara AI |
| `deploy` | Skrip pemasangan |

Pemasangannya ringan. Halaman depan berupa berkas statis; Worker sepanjang tiga baris hanya meneruskan `/api`
dan `/ws` ke server, dan satu sambungan permainan dihitung sebagai satu permintaan. Server permainan dan
layanan suara masing-masing memakai paling banyak sekitar 45 MB memori saat diam.

## Menjalankan sendiri

Perlu Go 1.26, Node 22 atau lebih baru.

```bash
git clone https://github.com/mctosima/dalang && cd dalang

# server, dengan login uji tanpa Google
cd backend && DEV_LOGIN=1 ORIGINS=http://localhost:5199 DB_PATH=dalang.sqlite go run .

# di terminal lain
cd web && npm install && DALANG_API=http://127.0.0.1:3109 npm run dev
```

Buka <http://localhost:5199>. Tanpa kunci AI, pemain AI tetap bermain tetapi tidak berbicara. Isi
`AI_BASE_URL` dan `AI_API_KEY` dengan penyedia mana pun yang setara API OpenAI untuk memberi mereka suara
di obrolan. Semua setelan ada di [`backend/.env.example`](backend/.env.example).

```bash
cd backend && go test ./...    # aturan, kerahasiaan, ribuan permainan simulasi, satu permainan lewat WebSocket
cd web && npm run e2e          # satu permainan penuh di tiga peramban, termasuk obrolan suara
```

<details>
<summary><b>Memasang di server sendiri</b></summary>

1. Salin `deploy/local.example.sh` ke `deploy/local.sh`, dan `backend/.env.example` ke berkas setelan di luar repo (`chmod 600`).
2. Buat OAuth Client ID jenis *Web application* di Google Cloud, dengan `https://ALAMAT-ANDA/masuk` sebagai *authorized redirect URI*. Isi ke `GOOGLE_CLIENT_ID`.
3. `deploy/deploy.sh build`, lalu `trial TAG`, `env`, dan `production TAG`.
4. Hubungkan server lewat Cloudflare Tunnel. `deploy/tunnel-route.sh` membantu untuk tunnel yang berjalan sebagai kontainer.
5. Ganti alamat di `web/.env.production` dan `web/wrangler.jsonc`, lalu `npm run deploy` di `web`.

</details>

## Privasi

Yang disimpan: nama tampilan, nomor akun Google (bukan email), dan hasil permainan. Akun bisa dihapus dari
halaman profil. Meja yang sedang berjalan disimpan sementara, termasuk obrolan tulisnya, supaya tidak hilang
saat server dimulai ulang. Suara tidak direkam. Isi obrolan tulis di meja yang ada pemain AI-nya dikirim ke penyedia
model bahasa supaya mereka bisa menjawab, dan kalimat AI dikirim ke layanan suara Microsoft untuk dibacakan.

## Sumber dan lisensi

[Secret Hitler](https://www.secrethitler.com) dibuat oleh Mike Boxleiter, Tommy Maranges, dan Mac Schubert,
dan dilisensikan di bawah [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.id).
DALANG memakai aturannya dan mengubah hal berikut:

- tema, nama, istilah, dan teksnya, dengan latar pertunjukan wayang;
- seluruh gambar, animasi, dan suara, yang dibuat baru untuk versi ini;
- bentuknya, dari permainan meja menjadi permainan daring dengan batas waktu, obrolan, dan pemain AI.

Karena lisensi aslinya meminta hal yang sama, seluruh repo ini juga berlisensi
**[CC BY-NC-SA 4.0](LICENSE)**: boleh dipakai dan diubah dengan menyebut sumber, tidak untuk tujuan
komersial, dan turunannya memakai lisensi yang sama. Huruf [Sirin Stencil](https://fonts.google.com/specimen/Sirin+Stencil)
dan [Alegreya Sans](https://fonts.google.com/specimen/Alegreya+Sans) berlisensi OFL; pustaka lain mengikuti
lisensinya masing-masing.

---

<div align="center">
<sub><b>In English:</b> DALANG is an unofficial, non-commercial online adaptation of Secret Hitler for 5 to 10 players, set in an Indonesian shadow puppet theatre, with a 3D stage, voice chat and AI players. The rules are unchanged. Code and art: CC BY-NC-SA 4.0.</sub>
</div>
