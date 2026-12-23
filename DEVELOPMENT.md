# Server Kontroller

Dashboard monitoring VPS ringan untuk Vercel. Agen Ubuntu mengirim CPU, RAM, disk, load, dan uptime setiap menit. Data disimpan 7 hari.

## 1. Database gratis

Buat database PostgreSQL gratis di Neon, lalu salin connection string-nya.

## 2. Deploy ke Vercel

Import repository ini ke Vercel dan tambahkan environment variables dari `.env.example`:

- `DATABASE_URL`: connection string PostgreSQL
- `AGENT_TOKEN`: token acak untuk agen VPS
- `ADMIN_PASSWORD`: password login dashboard
- `AUTH_SECRET`: secret acak untuk cookie login

Generate token/secret dengan `openssl rand -hex 32`. Setelah deploy, buka URL Vercel dan login. Tabel database dibuat otomatis saat request pertama.

## 3. Pasang agen di Ubuntu

Salin isi folder `agent` ke VPS, lalu jalankan:

```bash
sudo mkdir -p /opt/server-controller /etc/server-controller
sudo cp server-agent.sh /opt/server-controller/
sudo chmod 700 /opt/server-controller/server-agent.sh
sudo cp server-controller.service server-controller.timer /etc/systemd/system/
sudo nano /etc/server-controller/agent.env
```

Isi file `agent.env`:

```env
CONTROLLER_URL=https://nama-project.vercel.app
AGENT_TOKEN=token-yang-sama-dengan-vercel
SERVER_ID=production-01
```

Amankan dan aktifkan:

```bash
sudo chmod 600 /etc/server-controller/agent.env
sudo systemctl daemon-reload
sudo systemctl enable --now server-controller.timer
sudo systemctl start server-controller.service
sudo systemctl status server-controller.service
```

Agen hanya membaca `/proc`, `df`, dan mengirim HTTPS keluar. Tidak membuka port baru serta tidak mengubah Nginx, aplikasi, atau database production.

## Kontrol akses SSH kontraktor

Dashboard dapat mengantrekan pemberian, perpanjangan, dan pencabutan akses SSH. Saat admin menekan tombol pembuatan akses, key khusus kontraktor dibuat di browser dan paket ZIP diunduh satu kali. Hanya public key yang dikirim ke API; private key tidak dikirim ke Vercel atau disimpan di database.

Paket berisi private key khusus kontraktor, public key, `connect.ps1`, `connect.sh`, contoh SSH config, dan `ACCESS.md` untuk manusia atau coding agent. Jangan gunakan atau membagikan key owner. Agent membuat akun Linux berawalan `contractor-`, memasang key dengan batas waktu, melaporkan sesi SSH aktif, dan memutus sesi saat akses dicabut.

Setelah memperbarui aplikasi web, salin versi terbaru `agent/server-agent.sh` ke `/opt/server-controller/server-agent.sh` pada VPS dan pastikan service berjalan sebagai root agar dapat mengelola akun kontraktor. Agent tetap hanya mengambil perintah terbatas `grant` dan `revoke`; dashboard tidak menyediakan terminal atau eksekusi perintah bebas.
