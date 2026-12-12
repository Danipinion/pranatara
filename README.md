# Pranatara

**Platform Akselerasi UMKM ke Ekonomi Digital Berbasis Agentic AI**

Pranatara adalah aplikasi web progresif (PWA) yang membantu pelaku UMKM bertransformasi dari operasional manual ke ekosistem ekonomi digital. Dengan pendekatan *Agentic AI* dan *Human-in-the-Loop*, pemilik UMKM cukup berperan sebagai pengambil keputusan, sementara agen AI menangani pembuatan toko digital, analisis stok, hingga otomatisasi promosi.

---

## Key Features

1. **Onboarding Adaptif:** Menyesuaikan profil sektor usaha (kuliner, ritel, jasa), skala bisnis, dan target pelanggan sebagai konteks memori agen AI.
2. **Generator Toko Web (Hybrid):** Mengubah data produk menjadi halaman toko web publik (`domain/toko/[slug]`) menggunakan *base template* per sektor yang parameternya diadaptasi otomatis oleh agen AI, lengkap dengan *live preview* sebelum dipublikasikan.
3. **Agen Analisis Stok:** Memantau stok dan riwayat transaksi secara proaktif, mendeteksi stok kritis atau produk lambat laku, serta menyusun rencana *restock* atau diskon.
4. **Agen Promosi & Auto-Post:** Menyusun draf konten promosi (*caption* + visual) untuk produk prioritas dan mempublikasikannya otomatis melalui API terbuka (Telegram Bot/Channel) setelah disetujui.
5. **Human-in-the-Loop (Approval & Revisi):** Setiap aksi kritis (publikasi toko, perubahan harga/promo, *auto-post*) berhenti di gerbang persetujuan. Jika ditolak dengan alasan, agen akan merevisi usulan dan mengajukannya kembali.

---

## Tech Stack

- **Frontend & PWA:** Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Serwist (PWA)
- **Backend & AI Agent:** FastAPI (Python), LangGraph (`interrupt()` & *Checkpointer*), Google GenAI SDK (`google-genai`)
- **Database & Storage:** PostgreSQL (data aplikasi & *state memory* LangGraph), MinIO / Local Volume
- **External APIs:** Google Gemini API, Telegram Bot API, Resend / Gmail SMTP, API Wilayah Indonesia
- **Infrastructure:** Docker Compose, Caddy / Nginx (HTTPS)

---

## System Prerequisites

- **Node.js** >= 20.x
- **Python** >= 3.11
- **Docker & Docker Compose**
- **Google Gemini API Key** (Google AI Studio)
- **Telegram Bot Token** (untuk fitur *auto-post* promosi)

---

## Environment Variables

Salin `.env.example` menjadi `.env` dan sesuaikan nilainya:

```env
# Database
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/pranatara

# AI Agent
GEMINI_API_KEY=your_gemini_api_key

# Auto-Post & Notifikasi
TELEGRAM_BOT_TOKEN=your_telegram_bot_token
TELEGRAM_CHANNEL_ID=your_channel_id
SMTP_HOST=smtp.gmail.com
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password

# Frontend
NEXT_PUBLIC_API_URL=http://localhost:8000
```

---

## Getting Started

1. **Clone repositori:**
   ```bash
   git clone https://github.com/Danipinion/pranatara.git
   cd pranatara
   ```

2. **Jalankan seluruh layanan dengan Docker Compose:**
   ```bash
   docker compose up -d --build
   ```

3. **Akses aplikasi:**
   - Frontend PWA: `http://localhost:3000`
   - Backend API Docs (Swagger): `http://localhost:8000/docs`

---

## Usage Example

1. **Registrasi & Onboarding:** Daftar akun dan pilih sektor UMKM (misal: *Kuliner*).
2. **Input Produk & Generate Toko:** Masukkan daftar produk → Agen AI menyusun konfigurasi toko web → Klik **Setujui & Terbitkan** untuk mengaktifkan link toko publik.
3. **Analisis Stok & Promosi:** Jalankan asisten agen → Agen menganalisis produk lambat laku dan menyiapkan draf promosi.
4. **Human-in-the-Loop:** Tinjau *Approval Card* → Klik **Setujui** untuk langsung *auto-post* ke kanal Telegram, atau klik **Tolak** disertai alasan agar agen merevisi drafnya.

---

## Demo Credentials

Akun demo untuk pengujian mandiri (akan aktif pada deployment final):
- **Email:** `demo@pranatara.id`
- **Password:** `PranataraDemo2026!`

---

## License & Acknowledgments

Proyek ini dikembangkan untuk **Tech League 2026 — Cabang Software Development (GDGoC IPB University)** dengan tema *"Agentic Era: Human-AI Collaboration in the Digital Economy"*.

Lisensi: MIT License.
