# KetickOpis

Ai Office: lima agent AI dalam satu pejabat. Pemilik beri arahan kepada CEO, CEO rancang dan agihkan kerja kepada pasukan, dan semua kerja nampak berlaku secara langsung dalam pejabat beranimasi.

| Agent | Model | Kerja |
|---|---|---|
| `ceo` | Opus 5.5 | Terima arahan, pecahkan kepada langkah, agihkan |
| `writer` | Sonnet 5.5 | Copywriting: caption, iklan, skrip |
| `editor` | Sonnet 5.5 | Poster dan video (ffmpeg; Remotion dan HyperFrames bila PC siap) |
| `marketer` | Sonnet 5.5 | Pakej post siap guna setiap platform (auto-post kemudian) |
| `blaster` | Sonnet 5.5 | Balas mesej pelanggan melalui bot OpenClaw |

Kod ini tidak memanggil API rasmi dan tidak menyimpan API key. Semua kerja agent dihantar melalui CLI OpenClaw (`openclaw agent`), dan OpenClaw yang mengurus log masuk.

## Struktur

```
web/      PWA pejabat (HTML sahaja, tiada build)
server/   Node.js: API tugasan, SQLite, event langsung (SSE)
  data/   office.db (dicipta automatik, tidak masuk git)
```

Aliran satu tugasan:

1. `POST /api/tasks` simpan arahan.
2. CEO dipanggil dan membalas pelan dalam bentuk JSON: `{"reply": "...", "steps": [{"agent": "writer", "task": "..."}]}`. Kalau CEO tidak membalas JSON, server guna kata kunci untuk memilih agent.
3. Setiap langkah dijalankan ikut urutan, dan hasil satu langkah dihantar kepada langkah seterusnya.
4. CEO semak semua hasil. Kalau ada kesilapan penting, CEO balas `{"summary": "...", "redo": [{"step": 1, "feedback": "..."}]}` dan agent itu buat semula dengan komen CEO. Lepas itu CEO semak kali terakhir dan tulis **Laporan CEO**. Kalau semakan gagal, tugasan tetap siap tanpa laporan.
5. **Susulan**: pada tugasan yang siap atau gagal, tulis perubahan dalam kotak **Susulan**, contohnya "tukar warna merah". Ini mencipta tugasan baharu (`parentId`) yang menyambung tugasan itu. CEO dapat arahan dan laporan tugasan terdahulu, setiap agent dapat hasil terakhirnya, dan seluruh rantaian guna satu sesi OpenClaw (`task-<id asal>`), jadi agent ingat kerja sebelumnya.
6. Setiap perubahan dihantar ke `/api/stream`, dan pejabat menggerakkan watak ikut event tersebut.

## Keperluan

- Node.js 22.13 atau lebih baharu. Node 24 disyorkan, dan ia sudah ada dalam app OpenClaw Android.
- OpenClaw dengan lima agent di atas, dan setiap agent sudah ada auth (`openclaw models auth --agent <id> paste-token --provider anthropic`).
- Gateway OpenClaw sedang berjalan (`openclaw gateway`).

Semak dulu:

```sh
openclaw agents list
openclaw agent --agent writer --message "hai"
```

## Jalankan di Mi Pad 7 (app OpenClaw Android)

Pemasangan pertama:

```sh
cd ~
curl -L https://github.com/DaqBang/KetickOpis/archive/refs/heads/main.tar.gz | tar xz
```

Selepas itu, guna `office.sh`. Skrip ini menghidupkan gateway OpenClaw dan server sekali gus:

```sh
cd ~/KetickOpis-main
bash office.sh start     # hidupkan gateway + server, kemudian buka http://127.0.0.1:3000
bash office.sh status    # semak sama ada gateway dan server masih hidup
bash office.sh logs      # 25 baris terakhir log gateway dan server
bash office.sh stop      # hentikan kedua-duanya
bash office.sh update    # ambil kod terbaru (server/data/ tidak disentuh)
```

`start` boleh dijalankan berulang kali dengan selamat, sebab ia hanya menghidupkan bahagian yang mati. Jalankan `start` setiap kali app OpenClaw dibuka semula selepas ia ditutup oleh sistem.

Log disimpan dalam `~/.aioffice/`.

### Guna harian tanpa taip arahan

Buat sekali sahaja:

1. Hidupkan autostart:
   ```sh
   cd ~/KetickOpis-main
   bash office.sh autostart on
   ```
   Selepas ini, setiap kali sesi terminal dalam app OpenClaw dibuka, gateway dan server dihidupkan sendiri di belakang. Untuk buang, jalankan `bash office.sh autostart off`.
2. Pasang PWA: buka `http://127.0.0.1:3000` dalam Chrome, kemudian tekan butang **Pasang di skrin utama**, atau pilih menu ⋮ dan **Add to Home screen**.

Selepas itu, guna harian jadi macam ni:

1. Buka app OpenClaw. Satu sesi terminal sudah cukup.
2. Tekan ikon **Ai Office** di skrin utama.

Kalau server belum sedia, PWA akan tunjuk mesej "Ai Office belum hidup" dan bersambung sendiri sebaik sahaja server hidup.

Kalau `git` ada, cara ini lebih mudah: `git clone https://github.com/DaqBang/KetickOpis` sekali sahaja, dan selepas itu `git pull`.

### Buka dari telefon dalam WiFi yang sama

Secara default, server hanya mendengar pada `127.0.0.1`, jadi hanya tablet itu sendiri yang boleh buka. Untuk buka dari telefon, set token supaya orang lain dalam WiFi tidak boleh memberi arahan kepada agent anda:

```sh
HOST=0.0.0.0 OFFICE_TOKEN='tukar-kepada-kata-laluan-panjang' node index.js
```

Buka `http://<IP-tablet>:3000/?token=<token>` sekali di telefon. Selepas itu token diingat oleh pelayar telefon. IP tablet boleh dilihat di Tetapan WiFi.

### Pembolehubah

| Nama | Default | Guna |
|---|---|---|
| `PORT` | `3000` | Port server |
| `HOST` | `127.0.0.1` | `0.0.0.0` untuk WiFi (perlukan `OFFICE_TOKEN`) |
| `OFFICE_TOKEN` | kosong | Token untuk API dan web |
| `OPENCLAW_BIN` | `openclaw` | Laluan CLI OpenClaw |
| `OPENCLAW_TIMEOUT` | `600` | Had masa satu giliran agent, dalam saat |
| `DB_FILE` | `server/data/office.db` | Lokasi SQLite |
| `SAVE_DIR` | `/sdcard/Download/AiOffice` | Destinasi butang Simpan ke tablet |

## Pemulihan bila agent gagal

- **Cuba semula automatik**: ralat sementara (gateway mati, timeout, had penggunaan) dicuba semula sendiri selepas 15 saat, 1 minit, kemudian 2 minit. Had penggunaan tunggu 4 kali lebih lama. Bilangan cubaan boleh ditukar dalam Tetapan CEO → **Pemulihan** (0 hingga 3, default 2). Ralat log masuk (`missing-provider-auth`) tidak dicuba semula.
- **Nasihat**: ralat tugasan disertakan nasihat, contohnya arahan `openclaw models auth ...` untuk agent yang tiada log masuk, atau `bash office.sh start` bila gateway mati.
- **Cuba semula**: tugasan yang gagal ada butang **🔁 Cuba semula**. Langkah yang sudah siap tidak diulang; kerja sambung dari langkah yang gagal. Kalau CEO gagal semasa merancang, tugasan dirancang semula. Ini juga berfungsi untuk tugasan yang terhenti kerana server dihidupkan semula.
- **WhatsApp**: tugasan gagal (termasuk dari PWA) dimaklumkan kepada pemilik. Balas `cuba` pada mesej ralat itu, atau hantar `cuba 12`.
- **Had masa keras**: proses `openclaw agent` yang tidak keluar dihentikan selepas `OPENCLAW_TIMEOUT` + 60 saat, supaya barisan tidak tersekat bila gateway tersangkut.

## Detail agent

Tekan mana-mana watak dalam pejabat untuk buka detail kerjanya. Detail dikemas kini secara langsung.

- **CEO**: tugasan hari ini, jumlah tugasan, siap, gagal, tunggu kelulusan, susulan, laporan ditulis, pembetulan diminta, langkah ditolak pemilik, dan purata masa siap. Ada juga senarai tugasan terkini bersama Laporan CEO, dan butang ke Tetapan CEO.
- **Agent lain**: langkah hari ini, siap, gagal, pembetulan, ditolak, purata masa, dan kerja terkini bersama petikan hasil.

Tekan satu tugasan dalam senarai untuk lompat ke kad tugasan itu. API: `GET /api/agents/:id`.

## Tetapan CEO

Tekan butang **⚙ Tetapan CEO** di bahagian atas PWA. Ada dua bahagian:

- **Profil syarikat**: nama, perniagaan, produk dan harga, kawasan, cara hubungi, pelanggan sasaran, gaya bahasa dan nota lain. CEO dan semua agent baca profil ini dalam setiap tugasan. Ruangan kosong tidak dihantar kepada agent.
- **Prompt CEO**: cara CEO berfikir dan agihkan kerja. Boleh diedit bila-bila masa. Butang **Guna prompt asal** isi semula prompt default.
- **Kelulusan**: agent yang perlu kelulusan pemilik sebelum mula kerja. Default: Marketer dan Blaster, sebab kerja mereka keluar kepada orang lain. Tugasan berhenti dengan status **Tunggu kelulusan**. Tekan **Lulus** (boleh tambah catatan untuk agent) atau **Tolak** pada kad tugasan, atau balas `lulus 12` / `tolak 12 sebab` di WhatsApp. Tugasan lain terus berjalan sementara menunggu, dan tugasan yang menunggu tidak hilang walaupun server dihidupkan semula. Kalau ditolak, agent itu tidak jalan dan CEO dimaklumkan dalam semakan.
- **Semakan CEO**: hidup atau mati, bilangan pusingan pembetulan (0 hingga 2, default 1), dan prompt semakan yang boleh diedit. Setiap pusingan tambah satu panggilan agent dan satu panggilan CEO.

Format jawapan JSON CEO (pelan dan semakan) tidak termasuk dalam prompt yang boleh diedit. Server tambah format itu sendiri, jadi pelan CEO tetap boleh dibaca walaupun prompt ditukar.

Tetapan disimpan dalam `server/data/office.db`, jadi `office.sh update` tidak memadamnya. Perubahan terpakai mulai tugasan seterusnya. Tugasan yang sedang berjalan guna tetapan lama.

API: `GET /api/settings`, `PUT /api/settings`, dan `POST /api/tasks/:id/approve` dengan `{"approve": true|false, "note": "..."}`.

## Tetapan Writer

Tekan watak **Writer** di pejabat, kemudian **⚙ Tetapan Writer**. Hanya Writer menerima tetapan ini; agent lain tidak.

- **Bahasa**: BM santai, BM formal, BM rojak (campur sedikit Inggeris) atau English. Kalau arahan minta bahasa lain, Writer ikut arahan.
- **Emoji**: tiada, sedikit (1 hingga 3) atau banyak.
- **Nada**, **CTA** tetap (contoh nombor WhatsApp) dan **hashtag tetap** (untuk post media sosial sahaja).
- **Perkataan wajib** dan **perkataan larangan**: satu setiap baris atau dipisah koma. Selepas Writer siap, server semak hasil (perkataan penuh, tidak kira huruf besar) dan beritahu CEO dalam semakan. Kalau ada perkataan larangan, CEO minta Writer baiki. Ini perlukan Semakan CEO dihidupkan.
- **Prompt Writer**: boleh diedit. Butang **Guna prompt asal** isi semula prompt default.

API: `GET /api/writer` dan `PUT /api/writer`. Disimpan dalam SQLite dengan kunci `writer`, berasingan dari Tetapan CEO.

## Tetapan Editor

Tekan watak **Editor** di pejabat (nama paparan boleh ditukar, contoh Hanan), kemudian **⚙ Tetapan**. Hanya Editor menerima tetapan ini; agent lain tidak.

- **Gaya visual**: moden, korporat, meriah, minimal atau mewah.
- **Warna jenama**, **logo** (laluan fail dalam workspace Editor), **fon**, **teks tetap** (contoh nombor WhatsApp, diletak di bawah poster dan gambar, dan di skrin akhir video) dan **elakkan** (perkara yang tidak mahu dalam visual).
- **Bilangan versi**: 1 (default), 2 atau 3. Untuk poster dan gambar sahaja; video sentiasa satu versi. Editor simpan setiap versi sebagai fail berasingan dan tugasan berhenti dengan status **Tunggu kau**. PWA tunjuk gambar setiap versi dengan butang **Pilih versi n**; WhatsApp hantar gambar setiap versi, balas **pilih 2** (cara sama seperti versi Writer). Kalau Editor tidak ikut penanda versi, hasilnya dianggap satu versi dan tugasan terus berjalan.
- **Prompt Editor**: boleh diedit. Butang **Guna prompt asal** isi semula prompt default.

API: `GET /api/editor` dan `PUT /api/editor`. Disimpan dalam SQLite dengan kunci `editor`.

## Tetapan Marketer

Tekan agent Marketer (Haq) di pejabat, kemudian **⚙ Tetapan**. Hanya Marketer terima tetapan ini.

- **Platform aktif**: Facebook, Instagram, TikTok, WhatsApp Status. Setiap platform ada peraturan sendiri (panjang caption, emoji, bilangan hashtag, CTA). TikTok dapat baris HOOK untuk 3 saat pertama video.
- **Post seminggu**: sasaran untuk pelan mingguan (0 hingga 21).
- **Waktu post** dan **Tema mingguan**: Marketer pilih masa dan sudut post ikut ini.
- **Bank hashtag** dan **Bank CTA**: Marketer pilih dari bank dahulu supaya konsisten.
- **Elakkan** dan **Prompt Marketer**: sama seperti agent lain.

### Pakej post siap guna

Marketer belum post sendiri. Hasilnya ialah satu pakej bagi setiap platform: masa cadangan, laluan visual dari Editor, caption dan hashtag. Pada kad tugasan, setiap pakej ada butang **Salin** (caption dan hashtag sekali), sedia ditampal ke platform. CEO letak Marketer di hujung aliran (Writer, Editor, kemudian Marketer), jadi pakej guna teks Writer dan fail visual Editor.

Contoh arahan: "Buat post promosi pakej 4 kamera untuk Facebook dan WhatsApp Status, dengan poster".

### Saiz visual ikut platform

Bila Marketer terima gambar dari Editor, dia ubah saiz gambar pilihan kepada saiz setiap platform aktif sebelum tulis pakej. Setiap pakej dapat fail sendiri pada baris VISUAL. Gambar asal kekal penuh di tengah dengan latar kabur, jadi teks poster tidak terpotong. Video tidak diubah saiz.

Alat yang sama boleh diguna terus:

```
node ~/.openclaw/workspace-marketer/tools/hanan-video.mjs platform poster.png fb ig wa_status
node ~/.openclaw/workspace-marketer/tools/hanan-video.mjs platform poster.png tiktok --fit pad --bg '#0a3d91'
```

| Platform | Saiz |
|---|---|
| `fb` | 1200 x 630 |
| `ig` | 1080 x 1080 |
| `ig_potret` | 1080 x 1350 |
| `wa_status`, `tiktok` | 1080 x 1920 |

`--fit blur` (default), `pad` (jalur warna `--bg`) atau `cover` (penuhkan bingkai, tepi dipotong). `--out-dir` untuk folder lain. Alat dipasang ke workspace Marketer setiap kali server dihidupkan, kalau folder `~/.openclaw/workspace-marketer` wujud.

### Aliran harian Marketer

- **Serah kepada Marketer**: dalam Pustaka > Kalendar, setiap draf tulisan ada butang **📦 Serah kepada Haq**. Marketer sediakan pakej post dari teks draf dan visual yang terpasang (saiz ikut platform). Draf tunjuk nombor tugasan itu.
- **Log post**: tanda draf sebagai `dipost` (pilihan status, atau WhatsApp `dah post 15`). Tarikh post disimpan, dan Marketer terima post terkini supaya ayat pembuka, sudut dan CTA tidak berulang.
- **Jam peringatan** (Tetapan Marketer): setiap hari selepas jam itu, bot WhatsApp hantar senarai draf Kalendar hari ini, sekali sehari, hanya kalau ada draf.

Arahan WhatsApp:

| Arahan | Fungsi |
|---|---|
| `haq hari` | Serah draf hari ini (yang belum diserah, paling banyak 3) kepada Marketer |
| `haq minggu` | Writer rancang kalendar 7 hari mulai esok ikut tema, platform dan sasaran post seminggu; elak topik yang baru dipost |
| `dah post 15` | Tanda #15 sudah dipost (boleh beberapa nombor: `dah post 15 16`) |

### Kempen, A/B dan pesaing

- **Kempen bermusim**: Tahun Baru, Merdeka, Hari Malaysia, 11.11, 12.12, Krismas dan gaji hujung bulan (25 hb) dikira sendiri. Perayaan yang tarikhnya berubah disimpan dalam Tetapan Marketer > Tarikh kempen (satu baris `YYYY-MM-DD Nama`, diisi dengan tarikh 2027; `*` = anggaran anak bulan). Writer kalendar dan Marketer dapat senarai acara 45 hari sebagai sudut post. Peringatan harian beri tahu acara besar dalam 14 hari.
- **A/B**: hidupkan "Versi A/B" dalam Tetapan Marketer. Setiap platform dapat pakej A dan B (ayat pembuka dan CTA berbeza). Tekan **🏆 A menang** atau **B menang** pada kad tugasan (atau WhatsApp `menang 12 A`, `menang 12 fb B`). Marketer terima 5 keputusan terkini dan ikut gaya yang menang.
- **Pesaing**: arahan `pesaing <tampal post pesaing>` (PWA atau WhatsApp), atau hantar screenshot dengan kapsyen `pesaing`. Marketer ringkas tawaran dan sudut mereka dalam NOTA, kemudian sediakan pakej post balasan tanpa sebut nama pesaing atau reka harga.

| Arahan WhatsApp | Fungsi |
|---|---|
| `haq kempen` | Senarai acara 60 hari akan datang |
| `haq kempen raya` | Writer rancang kempen 2 minggu sebelum acara, masuk ke Kalendar (tawaran yang tiada ditulis `[TAWARAN]`) |
| `menang 12 A` | Tanda versi A menang untuk semua platform dalam tugasan #12 |
| `pesaing <teks>` | Analisis post pesaing dan cadang balasan |

### Auto-post Facebook, Instagram dan Threads

Marketer sediakan pakej dengan baris `JADUAL: YYYY-MM-DD HH:MM` (masa Malaysia). Tiada apa dipost sebelum kau lulus:

- PWA: pada kad tugasan, bahagian **📮 Auto-post**, tekan **📅 Jadual post**. Kosongkan masa untuk ikut JADUAL setiap pakej, atau pilih masa sendiri. A/B: pilih versi (lalai A).
- WhatsApp: `jadual 12`, `jadual 12 B`, `jadual 12 fb ig`, `jadual 12 2026-12-08 20:30`. Senarai: `jadual`. Batal: `batal post 5`. Cuba semula: `post semula 5`.

Server semak setiap minit dan post ke Facebook, Instagram dan Threads. Bot WhatsApp beri tahu bila post keluar (dengan pautan) atau gagal. Draf Kalendar yang diserah kepada Marketer ditanda `dipost` sendiri.

- WhatsApp Status dan TikTok tidak boleh auto-post: salin dengan tangan.
- Instagram perlukan gambar. Video belum disokong untuk auto-post.
- Tablet mesti hidup dan app OpenClaw berjalan pada masa JADUAL. Post yang terlepas lebih 6 jam ditanda `terlepas` dan tidak dipost lewat.
- Kalau server mati semasa menghantar, post ditanda `gagal` dan tidak dicuba sendiri (elak post berganda). Semak di platform dahulu.

#### Sambungan Meta (Tetapan Marketer > Sambungan Meta)

Token disimpan dalam pangkalan data tablet sahaja, dan PWA hanya tunjuk 4 aksara terakhir. Jangan kongsi token.

1. Di developers.facebook.com, buat app jenis Business. Tambah use case untuk urus Page, Instagram, dan Threads API. App dalam mod Development cukup untuk akaun sendiri (akaun kau mesti ada peranan dalam app).
2. **Facebook dan Instagram**: dalam Graph API Explorer, pilih app, beri permission `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `read_insights`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights`, `business_management`, kemudian jana token pengguna. Panjangkan token itu (Access Token Debugger > Extend). Panggil `me/accounts` dengan token panjang: salin `id` dan `access_token` Page. Token Page dari token pengguna panjang tidak tamat.
3. Isi **Facebook Page ID** dan **Token Page**, tekan **Simpan sambungan**, kemudian **Cari dari Page** untuk ID Instagram.
4. **Threads**: dalam use case Threads, tambah akaun Threads kau sebagai tester dan terima jemputan dalam app Threads. Jana token dengan `threads_basic` dan `threads_content_publish`, tukar kepada token 60 hari. ID pengguna dari `me` (graph.threads.net). Token Threads diperbaharui sendiri setiap minggu.
5. Tekan **Uji sambungan**: patut keluar nama Page, `@instagram` dan `@threads`.

Rujukan: dokumentasi Meta untuk Instagram Content Publishing, Threads API dan Pages API. Label menu di Meta mungkin berubah.

### Laporan prestasi dan draf iklan

- **Insights**: setiap post yang keluar melalui auto-post dapat angka dari Meta Insights (👁 tontonan, 👤 capaian, ❤ suka, 💬 komen, 🔁 kongsi, 🔖 simpan), dipapar pada kad tugasan. Metrik reach/impressions lama Facebook sudah dibuang oleh Meta, jadi Facebook guna `post_media_view` dan `post_total_media_view_unique`.
- **Laporan mingguan**: setiap Isnin selepas 9 pagi, kalau ada post dalam 7 hari, Marketer tulis laporan (ringkasan, terbaik, lemah, corak, 3 cadangan) dan bot hantar ke WhatsApp. Buat bila-bila: WhatsApp `haq laporan` atau butang **📊 Laporan 7 hari sekarang** dalam Tetapan Marketer.
- **Draf iklan**: arahan `iklan <butiran>` (PWA atau WhatsApp). Writer tulis teks iklan, Marketer sediakan objektif, sasaran, bajet, penempatan, teks, tajuk, butang dan visual. Isi **Bajet dan kawasan iklan** dalam Tetapan Marketer. Kau pasang iklan sendiri di Meta Ads Manager: sistem tidak belanja wang.

## Jenis visual Editor

CEO pilih satu jenis visual untuk setiap langkah Editor (medan `format`). Kalau CEO tidak pilih atau pilih jenis yang tidak sah, server teka dari kata kunci dalam tugasan dan arahan ("poster Instagram" ialah post Instagram; nama platform mengatasi perkataan poster). Kalau tiada petunjuk, tiada saiz dipaksa. Editor dapat saiz tepat dan peraturan susun atur jenis itu (zon selamat, tahap teks, format fail):

| Jenis | Saiz |
|---|---|
| `poster` | 1240 x 1754 (A4 potret) |
| `ig_post` / `ig_potret` | 1080 x 1080 / 1080 x 1350 |
| `fb_post` / `banner_fb` | 1200 x 630 / 1640 x 624 |
| `wa_status` | 1080 x 1920 |
| `thumbnail` | 1280 x 720 |
| `video_reel` / `slideshow` | 1080 x 1920 (MP4) |
| `video_landskap` | 1920 x 1080 (MP4) |

## Alat video Editor

`server/tools/hanan-video.mjs` membungkus ffmpeg supaya kerja video biasa jadi satu arahan. Ia memilih encoder yang ada pada peranti (`libx264`, `libopenh264`, `h264_mediacodec`, kemudian `mpeg4` dengan amaran), tidak pernah menimpa fail sedia ada (`nama-2.mp4`), dan mencetak `HASIL: <laluan>` pada baris akhir. Server menyalinnya ke `~/.openclaw/workspace-editor/tools/` setiap kali dihidupkan (jadi `office.sh update` dan `restart` sudah cukup), dan menambah cara guna pada tugasan Editor yang melibatkan video.

```sh
node ~/.openclaw/workspace-editor/tools/hanan-video.mjs <arahan> ...
```

| Arahan | Fungsi |
|---|---|
| `info <fail>` | Tempoh, saiz, FPS, ada audio atau tidak |
| `trim <fail> <mula> <tamat\|+tempoh>` | Potong |
| `compress <fail> [--mb 16] [--max 720]` | Mampat; `--mb` sasar saiz fail (contoh had WhatsApp) |
| `concat <f1> <f2> ... [--size 1080x1920]` | Gabung klip berbeza saiz atau tanpa audio |
| `audio <video> <muzik> [--vol 0.25]` | Tambah muzik latar, fade out di hujung |
| `subs <video> <fail.srt>` | Bakar sarikata (perlu ffmpeg dengan libass) |
| `convert <fail> <mp4\|gif\|mp3\|m4a\|wav\|jpg\|png>` | Tukar format atau ambil satu bingkai |
| `slideshow <g1> <g2> ... [--sec 3] [--fade 0.6] [--size 1080x1920] [--music f]` | Gambar jadi video, peralihan lembut, latar kabur untuk gambar berbeza nisbah |

Ujian hujung ke hujung dalam `server/test/hanan-video.test.js` guna ffmpeg sebenar dan dilangkau kalau ffmpeg tiada.

## Jenis tulisan Writer

Setiap langkah Writer ada satu jenis tulisan. Jenis itu menentukan struktur dan had panjang hasil.

| Kod | Jenis | Ringkasan |
|---|---|---|
| `caption_fb` | Caption Facebook | Hook, 3-6 ayat manfaat, CTA, 3-5 hashtag, 80-200 patah perkataan |
| `caption_ig` | Caption Instagram | Hook < 125 aksara, perenggan pendek, CTA, 5-10 hashtag |
| `caption_tiktok` | Caption TikTok | 1-3 ayat < 150 aksara, 3-5 hashtag |
| `iklan` | Iklan (Meta Ads) | Teks utama pendek/panjang, tajuk < 40, penerangan < 30, butang |
| `skrip_video` | Skrip video pendek | 30-60 saat, babak: VISUAL, TEKS SKRIN, SUARA, kemudian caption |
| `broadcast_wa` | Broadcast WhatsApp | Mesra, < 600 aksara, tiada hashtag, "Balas STOP" di hujung |
| `artikel` | Artikel / blog | Tajuk, pengenalan, 3-5 subtajuk, penutup, 500-900 patah perkataan |
| `umum` | Umum | Ikut arahan tugasan |

- CEO pilih jenis dalam pelan (`"format"` dalam setiap langkah writer). Kalau perlu beberapa jenis, CEO buat satu langkah writer untuk setiap jenis.
- Kalau CEO tidak beri jenis, atau beri jenis yang tiada, server teka dari kata kunci dalam tugasan, kemudian arahan asal (contoh `skrip`, `iklan`, `broadcast`, `artikel`, `tiktok`, `instagram`/`ig`, `facebook`/`fb`). Tiada padanan: `umum`.
- Jenis bukan media sosial (iklan, broadcast, artikel, umum) abaikan hashtag tetap dalam Tetapan Writer.
- Jenis ditunjuk sebagai label di sebelah nama Writer dalam setiap tugasan, dan disimpan dalam lajur `steps.format`.
- Struktur setiap jenis ada dalam `server/formats.js`.

### Hasil berstruktur

Writer tulis hasil dalam bahagian berlabel (contoh `CAPTION:` dan `HASHTAG:`). Server pecahkan hasil ikut label jenis tulisan itu.

| Jenis | Bahagian | Teks siap post |
|---|---|---|
| Caption FB/IG/TikTok | CAPTION, HASHTAG | Caption + hashtag |
| Iklan | TEKS UTAMA PENDEK, TEKS UTAMA PANJANG, TAJUK, PENERANGAN, BUTANG | Tiada (setiap bahagian diisi dalam ruangan berbeza di Ads Manager) |
| Skrip video | SKRIP, CAPTION | Caption |
| Broadcast WhatsApp | MESEJ | Mesej |
| Artikel | TAJUK, ARTIKEL | Tajuk + artikel |

- **PWA**: setiap bahagian ada butang **Salin**. Ada juga **📋 Salin siap post** dan **Salin teks penuh**. Hasil tanpa label dipapar seperti biasa.
- **Marketer dan Blaster** yang terima hasil Writer dapat teks siap post dengan arahan supaya guna tepat seperti ditulis.
- **WhatsApp**: laporan siap hantar teks siap post untuk caption, broadcast dan artikel (mudah forward). Skrip video dan iklan dihantar penuh. Beberapa jenis tulisan dalam satu tugasan dihantar semuanya, contoh *Writer (Caption Instagram)* dan *Writer (Broadcast WhatsApp)*.
- **Susulan**: hasil terakhir Writer disimpan ikut jenis tulisan, jadi susulan pada caption tidak bercampur dengan broadcast.
- API `GET /api/tasks`: langkah Writer ada `parts: { sections: [{label, text}], ready }`, atau `null` kalau tiada label.

### Beberapa versi

Dalam Tetapan Writer, **Bilangan versi** boleh jadi 1 (default), 2 atau 3.

- Bila 2 atau 3, Writer tulis beberapa versi (hook atau sudut berbeza), setiap satu bermula dengan `=== VERSI n ===`.
- Tugasan berhenti dengan status **Tunggu kau**. PWA tunjuk setiap versi dengan butang **Pilih versi n**. WhatsApp hantar semua versi; balas **pilih 2** (atau **pilih 12 2** untuk tugasan #12, atau balas mesej versi itu).
- Versi yang dipilih jadi hasil Writer dan dihantar kepada agent seterusnya. Kalau agent itu perlu kelulusan, kelulusan diminta selepas pilihan.
- Kalau Writer tidak ikut penanda versi, hasilnya dianggap satu versi dan tugasan terus berjalan.
- Pembetulan dari semakan CEO minta satu versi sahaja.
- API: `POST /api/tasks/:id/choose` dengan `{"n": 2}`. Langkah Writer ada `variants: [{text, parts}]` dan `chosen`.

## Pustaka tulisan dan kalendar kandungan

Tekan **📚 Pustaka** di bahagian atas PWA.

**Pustaka**
- Bila tugasan siap, setiap hasil Writer disimpan sendiri: teks siap post untuk caption, broadcast dan artikel, teks penuh untuk iklan dan skrip. Teks yang sama tidak disimpan dua kali.
- Cari, tapis ikut jenis, **Salin**, **Padam**.
- **☆/★ Pilihan**: Writer terima sehingga 2 tulisan berbintang dari jenis yang sama sebagai contoh gaya (bukan untuk disalin).
- **Guna semula**: isi kotak arahan dengan `Guna pustaka #12 sebagai asas: `. Mana-mana arahan yang sebut `pustaka #12` (sehingga 3 item) dilampirkan teks item itu untuk CEO dan semua agent, dari PWA atau WhatsApp.

**Kalendar kandungan**
- Jenis tulisan baru `kalendar`. Contoh arahan: "Buat kalendar kandungan 7 hari untuk Facebook dan Instagram" atau "Tulis 7 caption untuk minggu depan".
- Writer tulis setiap post dengan `=== POST n ===` dan label `TARIKH:` (YYYY-MM-DD), `PLATFORM:`, `CAPTION:`, `HASHTAG:`, `VISUAL:`. Writer diberi tarikh hari ini (waktu Malaysia) dan mula dari esok.
- Setiap post jadi satu item Pustaka dengan tarikh, platform dan idea visual. Tab **🗓️ Kalendar** susun ikut hari. Tarikh dan status (`draf` / `dipost`) boleh ditukar.
- Kalendar tidak guna beberapa versi.
- Marketer auto-post nanti akan ambil post `draf` dari sini.

**WhatsApp**: `pustaka` (5 terbaru), `pustaka raya` (cari), `kalendar` (post draf 7 hari akan datang).

API: `GET /api/library?q=&format=&starred=1&kalendar=1`, `PATCH /api/library/:id` dengan `{tarikh, status, starred, text}`, `DELETE /api/library/:id`. Jadual SQLite `library`.


### Pustaka visual

Hasil Editor yang menyebut fail dalam workspace disimpan juga (satu item bagi setiap langkah Editor). Tab **🎨 Visual** dalam Pustaka menunjuk pratonton gambar dan video dengan butang **Simpan ke tablet** dan **Kongsi**. Item visual ialah balasan Editor; fail dibaca dari workspace semasa paparan, jadi tiada salinan fail dibuat dan item tanpa fail yang wujud tidak disimpan.

- **Guna semula** pada item visual menulis `pustaka #id` dalam arahan, dan CEO serta Editor dapat balasan lama (dengan laluan fail) sebagai asas, contohnya "tukar warna latar dari pustaka #5".
- ⭐ pada item visual hanya penanda; hanya tulisan Writer dipakai sebagai contoh gaya.
- WhatsApp: `pustaka` senaraikan tulisan dan visual (🎨), dan `pustaka visual` senaraikan visual sahaja serta hantar fail pertama setiap item.
- API: `GET /api/library?visual=1`; setiap item ada `kind` dan `files`.

### Writer ke Hanan: tulisan dengan visual

Kalau pemilik mahu visual untuk tulisan, CEO letak langkah Writer dahulu, kemudian langkah Editor. Teks Writer dihantar kepada Editor bersama brief ikut jenis tulisan:

- **Kalendar kandungan**: satu langkah Editor sahaja. Brief senaraikan setiap post (tarikh, platform, saiz dan idea visual; paling banyak 14 post) dan minta Editor mulakan setiap post dengan `=== POST n ===` diikuti laluan fail. Saiz ikut platform: TikTok 1080 x 1920, Instagram 1080 x 1080, Facebook 1200 x 630, lain-lain 1080 x 1080. Versi visual tidak diminta untuk kalendar.
- **Skrip video** dan **iklan**: brief ikut bahagian skrip (babak, teks skrin) dan iklan (tajuk, butang).
- **Caption dan lain-lain**: brief teks pendek pada visual yang sama tepat dengan teks Writer. Harga, nombor telefon dan tawaran tidak boleh direka.

Marketer dan Blaster tetap menerima teks siap Writer walaupun Editor berada di tengah.

### Visual dipasang pada draf

Bila Editor menerima hasil Writer terus, fail visualnya dipasang pada draf Writer dalam Pustaka (lajur `media`), jadi tab Kalendar dan Pustaka menunjuk teks dan visual bersama.

- Kalendar: fail dipadankan ikut penanda `=== POST n ===`. Tanpa penanda, fail dipadankan ikut urutan hanya kalau bilangan fail sama dengan bilangan post.
- Draf tunggal menerima semua fail Editor (paling banyak 6). Kalau bilangan tidak sepadan, tiada apa dipasang supaya tidak tersalah padan; visual masih ada dalam tab Visual.
- WhatsApp `kalendar` menunjuk nama fail dan menghantar visual pertama setiap draf (paling banyak 4 draf).

### Semakan visual oleh CEO

Semasa semakan, CEO dapat nota automatik: saiz piksel sebenar fail (PNG, JPEG, GIF, WebP dibaca dari kepala fail) dibanding saiz jenis visual atau platform post kalendar, gambar terlalu kecil, tiada fail dalam balasan Editor, dan fail logo Tetapan Editor yang tiada. Video tidak disemak saiznya.

Semakan ini tidak membaca isi gambar. Teks yang terbaca, logo dan nombor telefon disemak CEO melalui senarai semak dan baris `SEMAKAN:` yang Editor diminta tulis di hujung balasan. Baris itu pengakuan Editor sendiri, bukan bukti; CEO diminta minta pembetulan kalau ia tiada atau mengaku ada yang tidak lengkap.

## WhatsApp CEO

Beri arahan kepada CEO melalui WhatsApp bila berada di luar rumah. Server Ai Office login sebagai **peranti terpaut** kepada satu nombor WhatsApp bot, sama macam WhatsApp Web, menggunakan pustaka [Baileys](https://github.com/WhiskeySockets/Baileys).

Sediakan sekali sahaja:

1. `bash office.sh update`. Arahan ini juga jalankan `npm install` dalam `server/` untuk pasang Baileys. Kali pertama mungkin ambil beberapa minit.
2. `bash office.sh restart`
3. Dalam PWA, tekan **WhatsApp**. Tandakan **Hidupkan WhatsApp CEO**, isi nombor WhatsApp kau (pemilik), kemudian tekan **Simpan**.
4. Isi nombor bot dan tekan **Dapatkan kod**.
5. Di telefon yang login nombor bot, pergi ke WhatsApp, kemudian **Linked devices → Link a device → Link with phone number instead**, dan masukkan kod itu.

Cara guna:

- Hantar arahan kepada bot dari nombor kau, contohnya "Tulis caption Facebook pakej CCTV 4 kamera". Bot balas dengan nombor tugasan.
- Bila tugasan siap, bot hantar **Laporan CEO**, hasil setiap agent, dan fail seperti poster atau video (paling banyak 6 fail, setiap satu tidak melebihi 60 MB).
- `status`: siapa sedang bekerja. `menu`: cara guna.
- Susulan: **balas (reply) laporan bot** dengan perubahan yang kau mahu, atau mula mesej dengan nombor tugasan, contohnya `#12 tukar warna merah`.
- Bila tugasan perlukan kelulusan (termasuk tugasan dari PWA), bot hantar apa yang agent akan buat dan hasil langkah sebelumnya. Balas `lulus 12`, `lulus 12 post pukul 8 malam` atau `tolak 12 harga belum muktamad`. Kalau hanya satu tugasan menunggu, `lulus` atau `tolak` tanpa nombor pun boleh.
- Mesej dari nombor lain, mesej kumpulan dan status diabaikan tanpa balasan.

Perkara penting:

- Guna nombor kedua untuk bot, bukan nombor peribadi atau nombor perniagaan utama. Cara peranti terpaut ini tidak rasmi, dan WhatsApp boleh menyekat nombor yang berkelakuan seperti bot.
- Hidupkan verifikasi dua langkah (PIN dan email) untuk nombor bot.
- Telefon yang login nombor bot perlu buka WhatsApp sekurang-kurangnya sekali setiap 14 hari. Kalau tidak, sambungan terputus.
- Sesi disimpan dalam `server/data/whatsapp-auth/`. Folder ini tidak masuk git dan tidak dipadam oleh `update`. Sesiapa yang ada folder ini boleh guna WhatsApp bot, jadi jangan kongsikan.
- Kalau `npm install` gagal, Ai Office tetap jalan, cuma WhatsApp tidak boleh dihidupkan. Status WhatsApp akan tunjuk "Pakej WhatsApp belum dipasang".

API: `GET/PUT /api/whatsapp`, `POST /api/whatsapp/pair`, `POST /api/whatsapp/logout`.

### Gambar dan post projek siap

Hantar gambar kepada bot (satu, atau album sehingga 10 gambar). Gambar disimpan dalam `~/.openclaw/workspace-marketer/masuk/` (atau `~/.openclaw/workspace/masuk/` kalau workspace Marketer tiada) dan dilampirkan pada arahan:

- Gambar dengan kapsyen: kapsyen jadi arahan, semua gambar album dilampirkan.
- Gambar tanpa kapsyen: bot balas "N gambar diterima". Arahan teks seterusnya dalam 30 minit dapat gambar itu.
- `projek <butiran>`: post projek siap dari gambar kerja pasang, contoh `projek Taman Melati, 4 kamera Tiandy`. Writer tulis caption projek (tanpa reka lokasi, pakej atau nama pelanggan), Marketer ubah saiz gambar ikut platform dan sediakan pakej post. Marketer beri NOTA kalau gambar tunjuk wajah, nombor rumah atau plat kereta.

Hanya gambar dari nombor pemilik diterima. Had 15 MB setiap gambar.

## Fail yang dihasilkan agent

Fail yang agent hasilkan (poster, video, audio, PDF) disimpan dalam folder workspace agent itu, contohnya `~/.openclaw/workspace-editor/`. Folder ni berada dalam storan peribadi app OpenClaw, jadi File Manager Android tidak boleh membukanya.

Untuk melihat fail tu, buka Ai Office. Bila hasil kerja agent menyebut laluan fail dalam workspace, PWA akan tunjuk pratonton (gambar, video atau audio) bersama dua butang:

- **Simpan ke tablet**: server salin fail ke `/sdcard/Download/AiOffice/`, jadi fail tu nampak dalam File Manager dan Galeri. Fail sedia ada tidak ditimpa. Butang ni perlukan izin storan untuk app OpenClaw: Tetapan > App > OpenClaw > Permissions > Files and media atau All files access. Lokasi boleh ditukar dengan `SAVE_DIR`.
- **Kongsi**: buka menu kongsi Android (WhatsApp, Drive, Galeri). Butang ni hanya muncul di pelayar yang menyokong perkongsian fail.

Keselamatan: `/api/file` hanya membuka fail dalam folder `~/.openclaw/workspace*`, dan hanya jenis gambar, video, audio, PDF dan teks. Fail auth dan config OpenClaw tidak boleh dibuka. Symlink yang menghala keluar dari workspace dan laluan `..` juga ditolak.

## Ujian

```sh
cd server
npm test
```

Ujian menggunakan agent palsu, jadi ia tidak memanggil OpenClaw.

## Fasa

1. Dashboard dan 5 agent (siap, artifact "Pusat Agent")
2. Tugasan: server, SQLite, pejabat ikut event sebenar (fasa ini)
3. Butiran agent dan cara agent bekerja
4. Channel OpenClaw: bot Blaster untuk WhatsApp dan Telegram
