"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Database,
  Menu,
  Package,
  Send,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import { ApprovalCard } from "@/components/shared/ApprovalCard";
import { ParallaxLayer } from "@/components/shared/ParallaxLayer";
import { Badge } from "@/components/ui/badge";

const NAV_LINKS = [
  { href: "#konteks", label: "Konteks" },
  { href: "#kemampuan", label: "Kemampuan" },
  { href: "#alur", label: "Alur Kerja" },
  { href: "#kendali", label: "Kendali Manusia" },
];

export default function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [heroScrollY, setHeroScrollY] = useState(0);

  // Interactive HITL preview state
  const [demoStatus, setDemoStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [demoLog, setDemoLog] = useState(
    "Agen menunggu keputusan Anda sebelum mengubah harga dan mengirim promo ke Telegram."
  );

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;

    const handleScroll = () => {
      rafId = 0;
      const scrollTop = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      setScrollProgress(docHeight > 0 ? Math.min(100, (scrollTop / docHeight) * 100) : 0);
      if (!reduced) {
        setHeroScrollY(Math.min(scrollTop, 700));
      }
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(handleScroll);
    };

    handleScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#fdf6e3] text-[#073642] overflow-x-clip">
      {/* Top Scroll Progress Bar */}
      <div aria-hidden="true" className="fixed top-0 inset-x-0 h-[3px] bg-[#eee8d5] z-50">
        <div
          className="h-full bg-[#b54012] transition-[width] duration-75"
          style={{ width: `${scrollProgress}%` }}
        />
      </div>

      {/* Navbar */}
      <header className="sticky top-0 z-40 border-b border-[#dcd4be] bg-[#fdf6e3]/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center font-bold text-base">
              P
            </span>
            <span className="text-lg font-semibold tracking-tight">Pranatara</span>
          </Link>

          <nav aria-label="Navigasi utama" className="hidden md:flex items-center gap-1">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="min-h-10 px-3.5 rounded-md text-sm font-medium text-[#586e75] hover:text-[#073642] hover:bg-[#eee8d5]/70 inline-flex items-center transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            <Link
              href="/login"
              className="min-h-10 px-4 rounded-md text-sm font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center transition-colors"
            >
              Masuk
            </Link>
            <Link
              href="/register"
              className="min-h-10 px-5 rounded-md bg-[#073642] text-[#fdf6e3] text-sm font-medium hover:bg-[#073642]/90 inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Mulai Gratis</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <button
            type="button"
            aria-label={mobileMenuOpen ? "Tutup menu" : "Buka menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden min-h-11 min-w-11 inline-flex items-center justify-center rounded-md border border-[#dcd4be] bg-[#fefbf3] text-[#073642]"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#dcd4be] bg-[#fefbf3] px-5 py-4 space-y-2">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-11 px-3 rounded-md text-sm font-medium text-[#073642] hover:bg-[#eee8d5] flex items-center"
              >
                {item.label}
              </a>
            ))}
            <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-[#dcd4be]">
              <Link
                href="/login"
                className="min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-sm font-medium inline-flex items-center justify-center"
              >
                Masuk
              </Link>
              <Link
                href="/register"
                className="min-h-11 rounded-md bg-[#073642] text-[#fdf6e3] text-sm font-medium inline-flex items-center justify-center"
              >
                Mulai Gratis
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* HERO SECTION WITH MULTI-LAYER PARALLAX */}
      <section className="relative pt-14 pb-20 lg:pt-24 lg:pb-28 px-5 sm:px-8">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-12 gap-12 lg:gap-10 items-center">
          {/* Left Editorial Column */}
          <div
            className="lg:col-span-6 space-y-6 will-change-transform"
            style={{ transform: `translate3d(0, ${(heroScrollY * 0.08).toFixed(1)}px, 0)` }}
          >
            <p className="text-xs font-semibold uppercase tracking-widest text-[#b54012]">
              Platform Agentic AI untuk UMKM Indonesia
            </p>
            <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.15] text-[#073642]">
              Asisten operasional yang membangun toko web, memantau stok, dan menyiapkan promo.
            </h1>
            <p className="text-base text-[#586e75] leading-relaxed max-w-xl">
              Pranatara membantu pemilik usaha masuk ke ekonomi digital tanpa coding dan tanpa prompt rumit. Agen AI menganalisis data toko dan berhenti di gerbang persetujuan sebelum setiap aksi kritis dijalankan.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Link
                href="/register"
                className="min-h-12 px-7 rounded-md bg-[#b54012] text-[#fdf6e3] text-sm font-semibold hover:bg-[#b54012]/90 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>Daftarkan Usaha Anda</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#kendali"
                className="min-h-12 px-6 rounded-md border border-[#073642]/30 bg-[#fefbf3] text-[#073642] text-sm font-semibold hover:bg-[#eee8d5] inline-flex items-center justify-center transition-colors"
              >
                Coba Simulasi Persetujuan
              </a>
            </div>
          </div>

          {/* Right Layered Parallax Preview Stage */}
          <div className="lg:col-span-6 relative">
            {/* Base Layer: Storefront Preview Card */}
            <div
              className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-5 shadow-sm will-change-transform"
              style={{ transform: `translate3d(0, ${(-heroScrollY * 0.05).toFixed(1)}px, 0)` }}
            >
              <div className="flex items-center justify-between border-b border-[#dcd4be] pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center">
                    <Store className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold">Kopi Nusantara</p>
                    <p className="text-xs text-[#586e75]">/toko/kopi-nusantara</p>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className="rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30"
                >
                  Toko Aktif
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 space-y-1">
                  <p className="text-xs text-[#586e75]">Kopi Susu Gula Aren</p>
                  <p className="text-base font-semibold tabular-nums">Rp15.300</p>
                  <p className="text-[11px] text-[#596b00] font-medium">Promo 15% aktif</p>
                </div>
                <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 space-y-1">
                  <p className="text-xs text-[#586e75]">Croissant Butter</p>
                  <p className="text-base font-semibold tabular-nums">Rp22.000</p>
                  <p className="text-[11px] text-[#b54012] font-medium">Stok tersisa 4 pcs</p>
                </div>
              </div>
            </div>

            {/* Foreground Parallax Layer 1: Floating Agent Reasoning Card */}
            <div
              className="mt-4 sm:mt-0 sm:ml-10 sm:-mt-5 relative z-10 rounded-lg border border-[#073642]/20 bg-[#073642] text-[#fdf6e3] p-5 shadow-md will-change-transform"
              style={{ transform: `translate3d(0, ${(-heroScrollY * 0.14).toFixed(1)}px, 0)` }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-[#2aa198]" />
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#eee8d5]">
                    Usulan Agen AI
                  </span>
                </div>
                <span className="text-[11px] rounded bg-[#b54012] text-[#fdf6e3] px-2 py-0.5 font-medium">
                  Menunggu Izin
                </span>
              </div>
              <p className="text-sm font-medium mt-2.5 leading-snug">
                Stok Kopi Susu masih 42 pcs dengan penjualan melambat. Siap aktifkan diskon 15% dan kirim ke Telegram?
              </p>
              <div className="flex items-center gap-2 mt-3.5 text-xs text-[#eee8d5]/80">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#2aa198]" />
                <span>Tool calling: update_promo + telegram_post</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 1: DATA KONTEKS INDONESIA (ASYMMETRIC PARALLAX BAND) */}
      <section
        id="konteks"
        className="scroll-mt-20 border-y border-[#dcd4be] bg-[#eee8d5]/60 py-16 lg:py-24 px-5 sm:px-8"
      >
        <div className="max-w-6xl mx-auto grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#1b6e68]">
              Mengapa Pranatara Dibangun
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight leading-snug">
              Pengguna AI di Indonesia sangat besar, namun operasional UMKM masih tertinggal.
            </h2>
            <p className="text-sm text-[#586e75] leading-relaxed">
              Laporan e-Conomy SEA 2026 (Google, Temasek, Bain) dan SIDT-UMKM menunjukkan bahwa pelaku usaha siap menerima bantuan agen AI, tetapi belum memiliki alat operasional yang praktis untuk pengguna non-teknis.
            </p>
          </div>

          <div className="lg:col-span-7 grid sm:grid-cols-3 gap-4">
            <ParallaxLayer speed={-0.06} maxOffset={26}>
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-2 h-full">
                <p className="text-3xl font-bold tabular-nums text-[#073642]">30,21 jt</p>
                <p className="text-xs font-semibold text-[#073642]">UMKM Non-Pertanian</p>
                <p className="text-xs text-[#586e75] leading-relaxed">
                  99,70% adalah usaha mikro dengan keterbatasan waktu dan tenaga teknis (SIDT-UMKM).
                </p>
              </div>
            </ParallaxLayer>

            <ParallaxLayer speed={0.07} maxOffset={26}>
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-2 h-full">
                <p className="text-3xl font-bold tabular-nums text-[#b54012]">15%</p>
                <p className="text-xs font-semibold text-[#073642]">Adopsi AI Operasional</p>
                <p className="text-xs text-[#586e75] leading-relaxed">
                  80% penggunaan AI masih konsumtif, baru sekitar 15% dipakai untuk bisnis (e-Conomy SEA 2026).
                </p>
              </div>
            </ParallaxLayer>

            <ParallaxLayer speed={-0.05} maxOffset={26}>
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-2 h-full">
                <p className="text-3xl font-bold tabular-nums text-[#1b6e68]">84%</p>
                <p className="text-xs font-semibold text-[#073642]">Terbuka pada Agentic</p>
                <p className="text-xs text-[#586e75] leading-relaxed">
                  Pengguna Indonesia siap memanfaatkan agen AI dalam aktivitas niaga digital (e-Conomy SEA 2026).
                </p>
              </div>
            </ParallaxLayer>
          </div>
        </div>
      </section>

      {/* SECTION 2: 3 KEMAMPUAN INTI (VARIED ASYMMETRIC RHYTHM) */}
      <section id="kemampuan" className="scroll-mt-20 py-20 lg:py-28 px-5 sm:px-8">
        <div className="max-w-6xl mx-auto space-y-12">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#b54012]">
              Tiga Pilar Utama
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight">
              Bukan chatbot tanya jawab, melainkan sistem eksekusi nyata.
            </h2>
          </div>

          {/* Flagship Full-Width Horizontal Feature */}
          <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 sm:p-10 grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1b6e68]">
                <Store className="h-4 w-4" />
                <span>01. GENERATOR TOKO WEB HYBRID</span>
              </div>
              <h3 className="text-2xl font-semibold">
                Dari daftar produk menjadi halaman toko publik dalam hitungan menit.
              </h3>
              <p className="text-sm text-[#586e75] leading-relaxed">
                Profil onboarding sektor usaha (kuliner, ritel, atau jasa) dipadukan dengan base template yang rapi. Agen AI menyusun konfigurasi tema dan copywriting secara dinamis, lalu menerbitkan tautan publik `/toko/[slug]` setelah Anda menyetujuinya.
              </p>
              <ul className="space-y-2 text-sm text-[#073642] pt-1">
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-[#596b00] shrink-0" />
                  <span>Multi-tenant URL otomatis per UMKM</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-[#596b00] shrink-0" />
                  <span>Foto produk tersimpan mandiri di MinIO</span>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-6">
              <ParallaxLayer speed={-0.07} maxOffset={30}>
                <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-5 space-y-4">
                  <div className="flex items-center gap-2 text-xs text-[#586e75] border-b border-[#dcd4be] pb-3">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#be2523]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#856400]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#596b00]" />
                    <span className="ml-2 font-mono text-[11px]">pranatara.id/toko/kopi-nusantara</span>
                  </div>
                  <div className="rounded-md bg-[#073642] text-[#fdf6e3] p-4 space-y-1">
                    <p className="text-xs uppercase tracking-wider text-[#eee8d5]/80">
                      Sektor Kuliner • Bogor
                    </p>
                    <p className="text-lg font-semibold">Selamat Datang di Kopi Nusantara</p>
                    <p className="text-xs text-[#eee8d5]/80">
                      Sajian segar harian untuk mahasiswa dan pekerja.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3">
                      <p className="font-semibold">Es Kopi Aren</p>
                      <p className="text-[#b54012] font-semibold mt-1">Rp15.300</p>
                    </div>
                    <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3">
                      <p className="font-semibold">Matcha Latte</p>
                      <p className="text-[#073642] font-semibold mt-1">Rp20.000</p>
                    </div>
                  </div>
                </div>
              </ParallaxLayer>
            </div>
          </div>

          {/* Paired Two-Column Features */}
          <div className="grid md:grid-cols-2 gap-6">
            <ParallaxLayer speed={0.05} maxOffset={24}>
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-7 space-y-4 h-full">
                <div className="h-10 w-10 rounded-md bg-[#1b6e68] text-[#fdf6e3] flex items-center justify-center">
                  <Package className="h-5 w-5" />
                </div>
                <h3 className="text-xl font-semibold">02. Agen Analisis Stok Proaktif</h3>
                <p className="text-sm text-[#586e75] leading-relaxed">
                  Membaca langsung database produk PostgreSQL untuk mendeteksi barang yang mendekati batas stok minimum maupun produk dengan perputaran lambat, lalu menyiapkan langkah penanganannya.
                </p>
                <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 text-xs text-[#586e75] flex items-center gap-2.5">
                  <Database className="h-4 w-4 text-[#1b6e68] shrink-0" />
                  <span>Query langsung ke tabel stok & penjualan (Tool Calling)</span>
                </div>
              </div>
            </ParallaxLayer>

            <ParallaxLayer speed={-0.05} maxOffset={24}>
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-7 space-y-4 h-full">
                <div className="h-10 w-10 rounded-md bg-[#b54012] text-[#fdf6e3] flex items-center justify-center">
                  <Send className="h-5 w-5" />
                </div>
                <h3 className="text-xl font-semibold">03. Agen Promosi & Auto-Post</h3>
                <p className="text-sm text-[#586e75] leading-relaxed">
                  Menyusun usulan potongan harga yang aman dan draf caption sesuai gaya bahasa usaha Anda. Begitu disetujui, harga katalog diperbarui dan promo langsung tayang ke Channel Telegram.
                </p>
                <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 text-xs text-[#586e75] flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-[#596b00] shrink-0" />
                  <span>Revisi otomatis jika Anda menolak disertai alasan</span>
                </div>
              </div>
            </ParallaxLayer>
          </div>
        </div>
      </section>

      {/* SECTION 3: STICKY SCROLL WORKFLOW + LIVE HITL PREVIEW */}
      <section
        id="alur"
        className="scroll-mt-20 border-t border-[#dcd4be] bg-[#fefbf3] py-20 lg:py-28 px-5 sm:px-8"
      >
        <div className="max-w-6xl mx-auto grid lg:grid-cols-12 gap-12">
          {/* Sticky Left Column */}
          <div className="lg:col-span-5">
            <div className="lg:sticky lg:top-28 space-y-5">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#1b6e68]">
                Arsitektur LangGraph
              </p>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight leading-snug">
                Empat tahapan kerja agen dengan kendali penuh di tangan manusia.
              </h2>
              <p className="text-sm text-[#586e75] leading-relaxed">
                Setiap tugas agen berjalan di atas state graph yang dapat berhenti di titik kritis (`interrupt()`), menyimpan konteks, dan menerima revisi jika usulan belum sesuai keinginan pemilik usaha.
              </p>
            </div>
          </div>

          {/* Scrolling Right Steps */}
          <div className="lg:col-span-7 space-y-6">
            {[
              {
                num: "01",
                title: "Instruksi Sederhana Tanpa Prompt Rumit",
                body: "Pemilik UMKM memilih tujuan cepat atau mengetik satu kalimat biasa seperti 'Analisis stok dan buat promo untuk produk sepi'.",
              },
              {
                num: "02",
                title: "Perencanaan & Pemanggilan Tool Database",
                body: "Node planner membaca profil onboarding (sektor, target pembeli, gaya bahasa) serta stok dan penjualan terkini dari PostgreSQL.",
              },
              {
                num: "03",
                title: "Gerbang Persetujuan Manusia (Approval Gate)",
                body: "Eksekusi berhenti otomatis sebelum mengubah data atau memposting ke luar. Jika Anda menolak dengan alasan, agen langsung merevisi rencananya.",
              },
              {
                num: "04",
                title: "Eksekusi Aksi Nyata",
                body: "Setelah tombol Setujui ditekan, node executor memperbarui katalog toko web dan mengirim postingan promosi melalui Telegram Bot API.",
              },
            ].map((step) => (
              <div
                key={step.num}
                className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-6 flex items-start gap-5"
              >
                <span className="h-10 w-10 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center text-sm font-semibold tabular-nums shrink-0">
                  {step.num}
                </span>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-[#073642]">{step.title}</h3>
                  <p className="text-sm text-[#586e75] leading-relaxed">{step.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 4: INTERACTIVE HUMAN-IN-THE-LOOP SANDBOX */}
      <section id="kendali" className="scroll-mt-20 py-20 lg:py-28 px-5 sm:px-8 border-t border-[#dcd4be]">
        <div className="max-w-4xl mx-auto space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#b54012]">
                Uji Coba Langsung
              </p>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                Rasakan cara kerja Human-in-the-Loop Pranatara.
              </h2>
            </div>
            {demoStatus !== "pending" && (
              <button
                type="button"
                onClick={() => {
                  setDemoStatus("pending");
                  setDemoLog(
                    "Agen menunggu keputusan Anda sebelum mengubah harga dan mengirim promo ke Telegram."
                  );
                }}
                className="min-h-10 px-4 rounded-md border border-[#dcd4be] bg-[#fefbf3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] self-start"
              >
                Ulangi Simulasi
              </button>
            )}
          </div>

          <ApprovalCard
            approvalId={101}
            status={demoStatus}
            proposal={{
              action_type: "promo_post",
              summary:
                "Aktifkan diskon 15% untuk Kopi Susu Gula Aren (Rp18.000 menjadi Rp15.300) dan kirim ke Channel Telegram.",
              reasoning:
                "Penjualan 7 hari terakhir melambat (2 cup) sementara stok masih 42 pcs. Diskon 15% menjaga margin tetap positif dan sesuai gaya bahasa santai toko Anda.",
            }}
            onApprove={() => {
              setDemoStatus("approved");
              setDemoLog(
                "Disetujui: harga promo diperbarui di database toko dan pesan promosi terkirim ke Telegram."
              );
            }}
            onReject={(_, reason) => {
              setDemoStatus("rejected");
              setDemoLog(
                `Ditolak dengan alasan "${reason}". Di aplikasi utama, LangGraph langsung mengembalikan state ke planner untuk menyusun revisi baru.`
              );
            }}
          />

          <p className="text-sm text-[#586e75] rounded-md border border-[#dcd4be] bg-[#eee8d5]/60 px-4 py-3">
            Status simulasi: <span className="font-medium text-[#073642]">{demoLog}</span>
          </p>
        </div>
      </section>

      {/* CLOSING CTA */}
      <section className="px-5 sm:px-8 pb-20">
        <div className="max-w-6xl mx-auto rounded-lg bg-[#073642] text-[#fdf6e3] p-8 sm:p-14 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="space-y-3 max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Siap mencoba asisten operasional UMKM di usaha Anda?
            </h2>
            <p className="text-sm text-[#eee8d5]/85 leading-relaxed">
              Buat akun, selesaikan 3 tahap onboarding singkat, tambahkan produk pertama, dan biarkan agen menyiapkan toko web Anda.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 shrink-0">
            <Link
              href="/register"
              className="min-h-12 px-7 rounded-md bg-[#b54012] text-[#fdf6e3] text-sm font-semibold hover:bg-[#b54012]/90 inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>Buat Akun UMKM</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="min-h-12 px-6 rounded-md border border-[#fdf6e3]/30 text-[#fdf6e3] text-sm font-semibold hover:bg-[#fdf6e3]/10 inline-flex items-center justify-center transition-colors"
            >
              Masuk
            </Link>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-[#dcd4be] bg-[#fefbf3] py-8 px-5 sm:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#586e75]">
          <div className="flex items-center gap-2">
            <span className="h-6 w-6 rounded bg-[#073642] text-[#fdf6e3] inline-flex items-center justify-center font-bold text-[11px]">
              P
            </span>
            <span className="font-semibold text-[#073642]">Pranatara</span>
            <span>• Tech League 2026</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/login" className="hover:text-[#073642] min-h-10 inline-flex items-center">
              Masuk
            </Link>
            <Link href="/register" className="hover:text-[#073642] min-h-10 inline-flex items-center">
              Daftar
            </Link>
            <Link href="/design-system" className="hover:text-[#073642] min-h-10 inline-flex items-center">
              Design System
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
