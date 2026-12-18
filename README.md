# Snow Surprise — 90-Second Daily Gauntlet (RUN Winter Jam)

Status: **Snow Surprise local build ready — user approved continuing
2026-12-18 ("Lanjut RUN Winter Jam bre"). NOT deployed, NOT submitted.**
Belum ada deploy / publish / Enter the jam, belum pakai credits.
Predeploy strict bersih 17/17 (storage pindah ke SDK appStorage,
game.config.json portrait). Thumbnail 512x512 JPG siap
(thumbnail-512.jpg). Blocker berikutnya: login CLI belum beres
(callback localhost) — jalur Import from GitHub via Studio atau
API key; user klik Enter the jam sendiri nanti. Deadline submission
**12 Jan 2027 03:00 WIB**.

Tema resmi RUN Winter Jam: **Snow Surprise** — "something unexpected
waiting in the snow". Rules mewajibkan game baru atau mode/event baru
substansial bertema; reskin saja tidak cukup, jadi mode di bawah ini
mekanik baru, bukan ganti warna.

Catatan eligibilitas: **Indonesia belum disebut eksplisit di rules RUN**
(bukti jalur bayar Tipalti ke Indonesia ada, tapi bukan jaminan sponsor
mengaktifkannya). Kalau lanjut, **user klik Enter the jam sendiri** di
Creator Hub setelah publish publik — jangan submit otomatis (klausul
automated entries). Detail cek resmi:
`~/workspace/goals/run-winter-jam/hidden_files/check-2026-12-18.md`.

## Cara main
Buka `index.html` di browser (atau serve folder ini). Arena portrait-friendly,
jalan juga di desktop.

- Gerak: drag (touch/mouse) atau WASD / tombol panah. Fisika velocity-based:
  di es jadi licin, angin badai mendorong.
- Ambil **snowflake** buat poin, **golden gift** bonus 50, **ice shield**
  nahan satu hit. Hindari **snow gremlin**. 3 hati, combo multiplier
  sampai x5, kena hit combo reset. Bertahan 90 detik = bonus finish +
  bonus hati tersisa. Skor masuk leaderboard harian lokal + personal best.
- ⛄ **Snow mounds (mekanik tema utama):** 12 gundukan salju terkubur
  muncul sepanjang run; sentuh buat menggali. Isinya surprise seeded:
  - 🎁 Gift cache +75
  - ❄️ Deep freeze — semua gremlin membeku 3,5 detik (tidak bisa nge-hit)
  - 🛡️ Ice shield
  - ♥ Warm cocoa +1 hati (hati penuh → +40 poin)
  - 🧊 Slippery ice patch 8 detik — lebih cepat tapi susah dikendalikan
  - 👹 Monster burst — 2 gremlin meledak keluar, combo reset
  Komposisi bag dijamin campur (3 gift, 2 freeze, 2 shield, 1 heart,
  2 ice, 2 monster), diacak seed harian: semua pemain hari yang sama
  dapat surprise yang sama di tempat yang sama, tapi tidak tahu mound
  mana isinya apa sampai digali.
- 🌨️🏔️ **Weather phase events:** 3 event seeded per run, diumumkan
  banner 3 detik sebelumnya — blizzard (angin mendorong pemain+gremlin,
  gremlin melambat, whiteout), avalanche (dinding salju menyapu turun,
  dorongan ke bawah, footing licin, gremlin lebih cepat), blizzard lagi
  di akhir run.
- Seed harian deterministik (pickup, gremlin, mound, cuaca). Main hari
  beruntun = streak naik.
- Pause: tombol ⏸ / P / Esc. Mute: 🔊 / M. Reduced-motion dihormati.

## File
- `index.html`, `style.css` — shell + HUD (termasuk counter ⛄ surprises)
  + banner event + overlay tutorial.
- `logic.js` — logic murni tanpa DOM: seed, jadwal spawn, surprise bag +
  `resolveSurprise`, weather phases (`createPhaseEvents`, `phaseAt`,
  `phaseWarningAt`, `phaseModifiers`, `movementModifiers`), skor,
  streak, leaderboard. Bisa diuji di Node.
- `game.js` — render canvas prosedural winter (Snow Scout, gremlin,
  mound, snowflake, gift, snowfall/blizzard/avalanche), input drag+WASD,
  audio WebAudio sintetis.
- `sdk-adapter.js` — adapter aman, diverifikasi ke docs resmi
  2026-12-17; perilaku tidak berubah di build ini. Prototype tanpa
  bundler memakai global host kalau ada, no-op kalau tidak; saat deploy
  install `@series-inc/rundot-game-sdk` dan import dari
  `@series-inc/rundot-game-sdk/api`, bentuk panggilannya sama.
- `tests/logic.test.cjs` — `node --test tests/logic.test.cjs` dari folder
  ini (18 tests: determinisme, bag surprise, resolve tiap outcome,
  phase windows/modifiers, movement gabungan, skor/streak/leaderboard).
- `screenshot-snow.png` — frame gameplay lokal saat blizzard (game.js
  asli dijalankan di Node dengan stub canvas, draw calls-nya
  dirasterisasi; headless Chrome di VM ini terblokir policy).
- `screenshot-title.png` — screenshot lama era prototype theme-agnostic.

Tanpa aset eksternal/font/network. Streak/best score lewat SDK appStorage
(browser storage diblokir di iframe RUN; lokal = sesi saja).

## Sebelum submit (checklist — belum ada yang dikerjakan)
- [x] Keputusan user: gas lanjut (2026-12-18), sadar lisensi luas +
      Indonesia belum eksplisit.
- [ ] Cek ulang eligibilitas Indonesia + rules final sebelum entry.
- [x] Mode Snow Surprise substansial dibangun + tests hijau (lokal).
- [x] `sdk-adapter.js` diverifikasi ke docs SDK resmi (2026-12-17).
- [x] Thumbnail 512x512 JPG + predeploy strict 17/17.
- [ ] Putuskan jalur Import from GitHub vs CLI deploy (login CLI
      callback localhost belum beres); install SDK package saat deploy.
- [ ] Uji sentuh fisik + satu run penuh 90 detik di browser.
- [ ] Publish publik, lalu user klik **Enter the jam** sendiri.
- [ ] Deadline: 2027-01-12 03:00 WIB.
