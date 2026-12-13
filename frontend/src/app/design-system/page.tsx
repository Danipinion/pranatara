"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Database,
  Package,
  Search,
  Send,
  Store,
  X,
} from "lucide-react";
import { ApprovalCard } from "@/components/shared/ApprovalCard";
import {
  ChannelMetricCard,
  IntegrationCard,
  SparklineMetricCard,
} from "@/components/shared/MetricCards";
import { Accordion } from "@/components/ui/accordion";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton, Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const SECTIONS = [
  { id: "colors", label: "Warna" },
  { id: "typography", label: "Tipografi" },
  { id: "buttons", label: "Buttons" },
  { id: "badges", label: "Badges & Tags" },
  { id: "forms", label: "Form Controls" },
  { id: "selection", label: "Checkbox & Radio" },
  { id: "feedback", label: "Modal, Alert & Loading" },
  { id: "navigation", label: "Tabs, Accordion & Breadcrumb" },
  { id: "data", label: "Table, Avatar & Empty State" },
  { id: "pranatara", label: "KPI & HITL Approval" },
];

const COLOR_TOKENS = [
  { name: "Canvas (Base3)", hex: "#fdf6e3", role: "Latar utama halaman", contrast: "Base" },
  { name: "Surface (Card)", hex: "#fefbf3", role: "Permukaan kartu dan modal", contrast: "Base" },
  { name: "Subtle Fill (Base2)", hex: "#eee8d5", role: "Latar sekunder, header tabel", contrast: "Surface" },
  { name: "Border", hex: "#dcd4be", role: "Garis batas kartu dan input", contrast: "Border" },
  { name: "Primary Ink", hex: "#073642", role: "Teks utama dan tombol utama", contrast: "12.05:1 AA" },
  { name: "Secondary Ink", hex: "#586e75", role: "Label, metadata, teks pendukung", contrast: "4.99:1 AA" },
  { name: "Accent (Terracotta)", hex: "#b54012", role: "Aksi kunci dan indikator aktif", contrast: "5.48:1 AA" },
  { name: "Success (Olive)", hex: "#596b00", role: "Status disetujui dan stok aman", contrast: "5.76:1 AA" },
  { name: "Warning (Ochre)", hex: "#856400", role: "Menunggu persetujuan dan stok tipis", contrast: "5.32:1 AA" },
  { name: "Destructive (Red)", hex: "#be2523", role: "Penolakan, hapus, dan error", contrast: "5.84:1 AA" },
  { name: "Info (Teal)", hex: "#1b6e68", role: "Informasi sistem dan tautan", contrast: "5.84:1 AA" },
];

const SAMPLE_PRODUCTS = [
  { id: 1, name: "Kopi Susu Gula Aren", sector: "Kuliner", price: "Rp18.000", stock: 42, status: "Aman" },
  { id: 2, name: "Croissant Butter", sector: "Kuliner", price: "Rp22.000", stock: 4, status: "Menipis" },
  { id: 3, name: "Biji Kopi Arabika 250g", sector: "Ritel", price: "Rp75.000", stock: 19, status: "Aman" },
  { id: 4, name: "Paket Hampers Kopi", sector: "Ritel", price: "Rp145.000", stock: 2, status: "Menipis" },
];

export default function DesignSystemPage() {
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>(["Kuliner"]);
  const [searchQuery, setSearchQuery] = useState("");
  const [segment, setSegment] = useState<"harian" | "mingguan" | "bulanan">("harian");
  const [checks, setChecks] = useState({ telegram: true, whatsapp: false, email: true });
  const [sectorRadio, setSectorRadio] = useState("kuliner");
  const [activeTab, setActiveTab] = useState("ringkasan");
  const [showEmptyTable, setShowEmptyTable] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMessage, setModalMessage] = useState("");
  const [demoStatus, setDemoStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [lastAction, setLastAction] = useState("Menunggu keputusan pemilik UMKM.");
  const [integrations, setIntegrations] = useState({
    telegram: true,
    storefront: true,
    minio: false,
  });

  const handleCopyHex = (hex: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(hex).catch(() => {});
    }
    setCopiedHex(hex);
    setTimeout(() => setCopiedHex(null), 1500);
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const filteredProducts = showEmptyTable
    ? []
    : SAMPLE_PRODUCTS.filter((item) =>
        item.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
      );

  return (
    <div className="min-h-screen bg-[#fdf6e3] text-[#073642]">
      {/* Mobile / Tablet Sticky Section Nav */}
      <nav
        aria-label="Navigasi Design System"
        className="lg:hidden sticky top-0 z-30 border-b border-[#dcd4be] bg-[#fefbf3]/95 backdrop-blur px-4 py-2.5 overflow-x-auto"
      >
        <div className="flex items-center gap-2 min-w-max">
          {SECTIONS.map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="min-h-10 inline-flex items-center px-3 rounded-md text-xs font-medium text-[#586e75] hover:text-[#073642] hover:bg-[#eee8d5] transition-colors"
            >
              {sec.label}
            </a>
          ))}
        </div>
      </nav>

      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10 lg:py-14 flex flex-col lg:flex-row gap-10 lg:gap-12">
        {/* Desktop Sticky Sidebar */}
        <aside className="hidden lg:block w-56 shrink-0">
          <div className="sticky top-10 space-y-6">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#b54012]">
                Pranatara UI
              </p>
              <p className="text-base font-semibold text-[#073642]">Design System</p>
              <p className="text-xs text-[#586e75]">Solarized Light, Poppins</p>
            </div>
            <nav aria-label="Daftar bagian Design System" className="flex flex-col gap-1">
              {SECTIONS.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  className="min-h-10 flex items-center px-3 py-2 rounded-md text-sm text-[#586e75] hover:text-[#073642] hover:bg-[#eee8d5] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
                >
                  {sec.label}
                </a>
              ))}
            </nav>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0 space-y-16">
          {/* Page Header */}
          <header className="space-y-3 border-b border-[#dcd4be] pb-8">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#073642]">
              Design System Pranatara
            </h1>
            <p className="text-sm sm:text-base text-[#586e75] max-w-2xl leading-relaxed">
              Referensi lengkap token warna Solarized Light (teruji WCAG AA), tipografi Poppins, dan komponen reusable untuk membangun seluruh antarmuka Pranatara.
            </p>
          </header>

          {/* 1. Colors */}
          <section id="colors" className="scroll-mt-20 space-y-5">
            <div className="space-y-1">
              <h2 className="text-xl font-semibold">1. Token Warna (Solarized Light)</h2>
              <p className="text-sm text-[#586e75]">
                Klik kartu warna untuk menyalin kode hex. Semua pasangan teks memenuhi rasio kontras minimal 4.5:1.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4">
              {COLOR_TOKENS.map((token) => (
                <button
                  key={token.hex}
                  type="button"
                  onClick={() => handleCopyHex(token.hex)}
                  className="text-left rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-3.5 hover:border-[#073642] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
                >
                  <div
                    className="h-14 w-full rounded-md border border-[#dcd4be]/80 mb-3"
                    style={{ backgroundColor: token.hex }}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#073642] truncate">{token.name}</span>
                    {copiedHex === token.hex ? (
                      <Check className="h-3.5 w-3.5 text-[#596b00] shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[#586e75] shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-[#586e75] font-mono mt-0.5">
                    {token.hex} ({token.contrast})
                  </p>
                  <p className="text-xs text-[#586e75] mt-1 line-clamp-1">{token.role}</p>
                </button>
              ))}
            </div>
          </section>

          {/* 2. Typography */}
          <section id="typography" className="scroll-mt-20 space-y-5">
            <h2 className="text-xl font-semibold">2. Skala Tipografi (Poppins)</h2>
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] divide-y divide-[#dcd4be]">
              <div className="p-6 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-8">
                <span className="w-32 shrink-0 text-xs text-[#586e75]">H1 / 32px Semi</span>
                <p className="text-3xl font-semibold tracking-tight">Ringkasan Operasional Toko</p>
              </div>
              <div className="p-6 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-8">
                <span className="w-32 shrink-0 text-xs text-[#586e75]">H2 / 20px Semi</span>
                <p className="text-xl font-semibold">Usulan Promosi Menunggu Persetujuan</p>
              </div>
              <div className="p-6 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-8">
                <span className="w-32 shrink-0 text-xs text-[#586e75]">H3 / 16px Semi</span>
                <p className="text-base font-semibold">Kopi Susu Gula Aren (250ml)</p>
              </div>
              <div className="p-6 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-8">
                <span className="w-32 shrink-0 text-xs text-[#586e75]">Body / 14px Reg</span>
                <p className="text-sm leading-relaxed text-[#073642]">
                  Agen membaca stok dan riwayat penjualan harian, lalu menyusun usulan diskon tanpa mengubah harga sebelum Anda menyetujuinya.
                </p>
              </div>
              <div className="p-6 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-8">
                <span className="w-32 shrink-0 text-xs text-[#586e75]">Tabular / KPI</span>
                <p className="text-2xl font-bold tabular-nums">Rp1.450.000</p>
              </div>
            </div>
          </section>

          {/* 3. Buttons */}
          <section id="buttons" className="scroll-mt-20 space-y-5">
            <h2 className="text-xl font-semibold">3. Buttons & States</h2>
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">Varian Utama</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90">
                    Simpan Produk
                  </Button>
                  <Button className="min-h-11 px-6 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90">
                    Terbitkan Toko
                  </Button>
                  <Button className="min-h-11 px-6 rounded-md bg-[#eee8d5] text-[#073642] hover:bg-[#dcd4be]">
                    Simpan Draf
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11 px-6 rounded-md border-[#073642]/30 bg-transparent text-[#073642] hover:bg-[#eee8d5]"
                  >
                    Pratinjau
                  </Button>
                  <Button className="min-h-11 px-6 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90">
                    Hapus Produk
                  </Button>
                  <Button variant="ghost" className="min-h-11 px-5 rounded-md text-[#073642] hover:bg-[#eee8d5]">
                    Batal
                  </Button>
                </div>
              </div>

              <div className="space-y-3 border-t border-[#dcd4be] pt-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  State Interaktif (Loading, Disabled, Icon)
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button disabled className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3]">
                    <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                    Memproses Agen...
                  </Button>
                  <Button disabled variant="outline" className="min-h-11 px-6 rounded-md border-[#dcd4be]">
                    Disabled
                  </Button>
                  <Button
                    variant="outline"
                    aria-label="Lanjut ke langkah berikutnya"
                    className="min-h-11 w-11 rounded-md border-[#dcd4be] bg-[#fdf6e3]"
                  >
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Badges & Tags */}
          <section id="badges" className="scroll-mt-20 space-y-5">
            <h2 className="text-xl font-semibold">4. Badges & Filter Tags</h2>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Status Semantik (Ikon + Teks)
                </p>
                <div className="flex flex-wrap gap-3">
                  <Badge
                    variant="outline"
                    className="rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 px-3 py-1.5 gap-1.5"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Disetujui
                  </Badge>
                  <Badge
                    variant="outline"
                    className="rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30 px-3 py-1.5 gap-1.5"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    Menunggu Persetujuan
                  </Badge>
                  <Badge
                    variant="outline"
                    className="rounded-md bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30 px-3 py-1.5 gap-1.5"
                  >
                    <AlertCircle className="h-3.5 w-3.5" />
                    Ditolak
                  </Badge>
                </div>
              </div>

              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Filter Tag Interaktif (Klik untuk Toggle)
                </p>
                <div className="flex flex-wrap gap-2.5">
                  {["Kuliner", "Ritel", "Jasa", "Stok Menipis"].map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`min-h-10 px-4 rounded-md text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] ${
                          active
                            ? "bg-[#b54012] text-[#fdf6e3] border-[#b54012]"
                            : "bg-[#fdf6e3] text-[#073642] border-[#dcd4be] hover:bg-[#eee8d5]"
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                  {selectedTags.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTags([])}
                      className="min-h-10 px-3 rounded-md text-xs font-medium text-[#586e75] hover:text-[#073642] inline-flex items-center gap-1"
                    >
                      Reset <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 5. Form Controls */}
          <section id="forms" className="scroll-mt-20 space-y-5">
            <h2 className="text-xl font-semibold">5. Form Controls & Search</h2>
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-6">
              {/* Search Bar */}
              <div className="space-y-2">
                <Label htmlFor="ds-search" className="text-sm font-medium text-[#073642]">
                  Pencarian (terhubung langsung ke Tabel Produk di bawah)
                </Label>
                <div className="relative flex items-center">
                  <Search className="h-4 w-4 text-[#586e75] absolute left-4 pointer-events-none" />
                  <Input
                    id="ds-search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Ketik nama produk, misal: Kopi atau Croissant..."
                    className="h-11 rounded-md pl-11 pr-20 bg-[#fdf6e3] border-[#dcd4be]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-3 text-xs font-medium text-[#586e75] hover:text-[#073642] px-2 py-1"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>

              {/* Inputs Grid */}
              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="ds-input-normal" className="text-sm font-medium">
                    Nama Usaha
                  </Label>
                  <Input
                    id="ds-input-normal"
                    placeholder="Contoh: Kopi Nusantara"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="ds-input-error" className="text-sm font-medium">
                    Nomor WhatsApp (Contoh State Error)
                  </Label>
                  <Input
                    id="ds-input-error"
                    defaultValue="0812"
                    aria-invalid="true"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#be2523] focus-visible:ring-[#be2523]"
                  />
                  <p className="text-xs font-medium text-[#be2523]">
                    Nomor WhatsApp minimal 10 digit angka.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-sm font-medium">Sektor UMKM</Label>
                  <Select defaultValue="kuliner">
                    <SelectTrigger className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="kuliner">Kuliner dan Minuman</SelectItem>
                      <SelectItem value="ritel">Ritel dan Toko Kelontong</SelectItem>
                      <SelectItem value="jasa">Jasa Lokal</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-sm font-medium">Segmented Control (Periode)</Label>
                  <div className="inline-flex h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-1 w-full">
                    {(["harian", "mingguan", "bulanan"] as const).map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setSegment(item)}
                        className={`flex-1 rounded text-sm font-medium capitalize transition-colors ${
                          segment === item
                            ? "bg-[#073642] text-[#fdf6e3]"
                            : "text-[#586e75] hover:text-[#073642]"
                        }`}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="ds-textarea" className="text-sm font-medium">
                  Catatan atau Instruksi Agen
                </Label>
                <Textarea
                  id="ds-textarea"
                  rows={3}
                  placeholder="Contoh: Fokus promosikan produk dengan margin di atas 25 persen..."
                  className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3.5"
                />
              </div>
            </div>
          </section>

          {/* 6. Checkbox & Radio */}
          <section id="selection" className="scroll-mt-20 space-y-5">
            <h2 className="text-xl font-semibold">6. Checkbox & Radio Group</h2>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Checkbox (Checked, Unchecked, Indeterminate, Disabled)
                </p>
                <div className="flex flex-col">
                  <Checkbox
                    id="cb-tg"
                    checked={checks.telegram}
                    onCheckedChange={(v) => setChecks((p) => ({ ...p, telegram: v }))}
                    label="Auto-post ke Channel Telegram"
                    description="Kirim promo otomatis setelah disetujui."
                  />
                  <Checkbox
                    id="cb-wa"
                    checked={checks.whatsapp}
                    onCheckedChange={(v) => setChecks((p) => ({ ...p, whatsapp: v }))}
                    label="Kirim Ringkasan ke WhatsApp"
                  />
                  <Checkbox
                    id="cb-indet"
                    indeterminate
                    label="Sebagian Produk Dipilih (Indeterminate)"
                    onCheckedChange={() => {}}
                  />
                  <Checkbox
                    id="cb-dis"
                    disabled
                    checked
                    label="Wajib Persetujuan Pemilik (Disabled Checked)"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Radio Group (Pilihan Tunggal)
                </p>
                <RadioGroup
                  name="sektor-umkm"
                  value={sectorRadio}
                  onValueChange={setSectorRadio}
                  options={[
                    {
                      value: "kuliner",
                      label: "Kuliner",
                      description: "Template menu harian, foto makanan, dan promo jam ramai.",
                    },
                    {
                      value: "ritel",
                      label: "Ritel",
                      description: "Katalog stok produk, kategori barang, dan diskon cuci gudang.",
                    },
                    {
                      value: "jasa",
                      label: "Jasa Lokal",
                      description: "Daftar layanan, estimasi harga, dan pemesanan jadwal.",
                    },
                    {
                      value: "ekspor",
                      label: "Ekspor Lintas Negara (Segera Hadir)",
                      disabled: true,
                    },
                  ]}
                />
              </div>
            </div>
          </section>

          {/* 7. Modal, Alerts & Loading */}
          <section id="feedback" className="scroll-mt-20 space-y-5">
            <h2 className="text-xl font-semibold">7. Modal, Alert & Loading States</h2>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-4">
                <Alert
                  variant="info"
                  title="Agen siap menganalisis stok"
                  description="Data produk dari 7 hari terakhir akan dipakai sebagai dasar rekomendasi."
                />
                <Alert
                  variant="success"
                  title="Toko berhasil diterbitkan"
                  description="Pelanggan sekarang dapat mengakses katalog di /toko/kopi-nusantara."
                />
                <Alert
                  variant="warning"
                  title="3 produk mendekati batas stok minimum"
                  description="Tinjau usulan restock dari agen sebelum stok habis."
                />
                <Alert
                  variant="error"
                  title="Gagal mengirim ke Telegram"
                  description="Periksa TELEGRAM_BOT_TOKEN pada pengaturan integrasi."
                />
              </div>

              <div className="space-y-6">
                <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                    Modal Konfirmasi (Tekan Esc untuk Menutup)
                  </p>
                  <Dialog open={modalOpen} onOpenChange={setModalOpen}>
                    <DialogTrigger className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] text-sm font-medium inline-flex items-center justify-center hover:bg-[#073642]/90 transition-colors">
                      Buka Modal Konfirmasi
                    </DialogTrigger>
                    <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6">
                      <DialogHeader>
                        <DialogTitle className="text-lg font-semibold text-[#073642]">
                          Terbitkan Toko ke Publik?
                        </DialogTitle>
                        <DialogDescription className="text-sm text-[#586e75] pt-1">
                          Setelah diterbitkan, seluruh produk yang aktif akan muncul pada halaman toko publik Anda.
                        </DialogDescription>
                      </DialogHeader>
                      <DialogFooter className="gap-2 pt-4">
                        <Button
                          variant="outline"
                          className="min-h-11 rounded-md border-[#dcd4be]"
                          onClick={() => setModalOpen(false)}
                        >
                          Batal
                        </Button>
                        <Button
                          className="min-h-11 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90"
                          onClick={() => {
                            setModalOpen(false);
                            setModalMessage("Konfirmasi diterima: toko diterbitkan.");
                          }}
                        >
                          Ya, Terbitkan
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  {modalMessage && <p className="text-xs font-medium text-[#596b00]">{modalMessage}</p>}
                </div>

                <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                    Spinner & Skeleton Loading
                  </p>
                  <div className="flex items-center gap-5">
                    <Spinner size="sm" />
                    <Spinner size="md" />
                    <Spinner size="lg" />
                  </div>
                  <div className="space-y-2.5 pt-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 8. Navigation & Disclosure */}
          <section id="navigation" className="scroll-mt-20 space-y-5">
            <h2 className="text-xl font-semibold">8. Tabs, Accordion & Breadcrumb</h2>
            <div className="space-y-6">
              {/* Breadcrumb */}
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] px-5 py-3.5">
                <ol className="flex items-center flex-wrap gap-1.5 text-sm">
                  <li className="text-[#586e75]">Dashboard</li>
                  <li>
                    <ChevronRight className="h-4 w-4 text-[#586e75]" />
                  </li>
                  <li className="text-[#586e75]">Agen AI</li>
                  <li>
                    <ChevronRight className="h-4 w-4 text-[#586e75]" />
                  </li>
                  <li className="font-medium text-[#073642]">Persetujuan Promosi</li>
                </ol>
              </div>

              {/* Tabs */}
              <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-4">
                <Tabs
                  activeId={activeTab}
                  onChange={setActiveTab}
                  items={[
                    { id: "ringkasan", label: "Ringkasan Toko" },
                    { id: "pending", label: "Menunggu Persetujuan", count: 2 },
                    { id: "riwayat", label: "Riwayat Eksekusi", count: 14 },
                  ]}
                />
                <div className="text-sm text-[#586e75] leading-relaxed pt-1">
                  {activeTab === "ringkasan" &&
                    "Menampilkan performa stok harian, status toko publik, dan tautan katalog aktif."}
                  {activeTab === "pending" &&
                    "Daftar aksi agen yang berhenti di gerbang Human-in-the-Loop menunggu keputusan Anda."}
                  {activeTab === "riwayat" &&
                    "Catatan seluruh perubahan harga promo, pengiriman PO, dan publikasi Telegram yang telah dieksekusi."}
                </div>
              </div>

              {/* Accordion */}
              <Accordion
                defaultOpenId="q1"
                items={[
                  {
                    id: "q1",
                    question: "Apakah agen bisa mengubah harga produk tanpa izin saya?",
                    answer:
                      "Tidak. Setiap perubahan harga, publikasi toko, atau auto-post promosi berhenti di kartu persetujuan sampai Anda menekan tombol Setujui.",
                  },
                  {
                    id: "q2",
                    question: "Apa yang terjadi jika saya menolak usulan agen?",
                    answer:
                      "Anda menuliskan alasan penolakan, lalu agen otomatis merevisi usulannya sesuai masukan tersebut dan mengajukannya kembali.",
                  },
                ]}
              />
            </div>
          </section>

          {/* 9. Data Display: Table, Avatar & Empty State */}
          <section id="data" className="scroll-mt-20 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">9. Table, Avatar & Empty State</h2>
              <Button
                variant="outline"
                size="sm"
                className="min-h-10 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] self-start"
                onClick={() => setShowEmptyTable((v) => !v)}
              >
                {showEmptyTable ? "Tampilkan Data Tabel" : "Uji Empty State"}
              </Button>
            </div>

            {/* Avatars */}
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-3">
                <Avatar initials="KN" size="sm" tone="primary" />
                <Avatar initials="KN" size="md" tone="primary" status="online" />
                <Avatar initials="UM" size="lg" tone="accent" status="busy" />
                <Avatar initials="AG" size="md" tone="subtle" status="offline" />
              </div>
              <div className="border-l border-[#dcd4be] pl-6">
                <p className="text-sm font-semibold text-[#073642]">Kopi Nusantara</p>
                <p className="text-xs text-[#586e75]">Pemilik UMKM, Sektor Kuliner</p>
              </div>
            </div>

            {/* Table or Empty State */}
            {filteredProducts.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produk</TableHead>
                    <TableHead>Sektor</TableHead>
                    <TableHead>Harga</TableHead>
                    <TableHead>Stok</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredProducts.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">{item.name}</TableCell>
                      <TableCell className="text-[#586e75]">{item.sector}</TableCell>
                      <TableCell className="tabular-nums">{item.price}</TableCell>
                      <TableCell className="tabular-nums">{item.stock} pcs</TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            item.status === "Aman"
                              ? "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30"
                              : "rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30"
                          }
                        >
                          {item.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3] py-12 px-6 text-center space-y-3">
                <Package className="h-8 w-8 text-[#586e75] mx-auto" />
                <p className="text-base font-semibold text-[#073642]">Belum ada produk yang cocok</p>
                <p className="text-sm text-[#586e75] max-w-md mx-auto">
                  Ubah kata kunci pencarian atau tambahkan produk pertama agar agen bisa mulai menganalisis stok.
                </p>
                <Button
                  className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3]"
                  onClick={() => {
                    setShowEmptyTable(false);
                    setSearchQuery("");
                  }}
                >
                  Tampilkan Semua Produk
                </Button>
              </div>
            )}
          </section>

          {/* 10. Pranatara KPIs & HITL Approval Card */}
          <section id="pranatara" className="scroll-mt-20 space-y-6 pb-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">10. Dashboard KPI & HITL Approval Card</h2>
              <Button
                variant="outline"
                size="sm"
                className="min-h-10 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] self-start"
                onClick={() => {
                  setDemoStatus("pending");
                  setLastAction("Menunggu keputusan pemilik UMKM.");
                }}
              >
                Reset Simulasi
              </Button>
            </div>

            {/* Row 1: Metric Cards with Sparkline */}
            <div className="grid gap-5 md:grid-cols-3">
              <SparklineMetricCard
                title="Omzet Katalog"
                period="Minggu"
                value="Rp4,8 jt"
                delta="+18%"
                deltaLabel="minggu lalu"
                positive
                points={[28, 34, 31, 46, 52, 48, 64]}
                peakLabel="23%"
                strokeColor="#1b6e68"
              />
              <SparklineMetricCard
                title="Produk Terjual"
                period="Hari"
                value="86 pcs"
                delta="-6%"
                deltaLabel="kemarin"
                positive={false}
                points={[62, 58, 66, 50, 54, 42, 46]}
                peakLabel="14%"
                strokeColor="#b54012"
              />
              <SparklineMetricCard
                title="Aksi Agen Disetujui"
                period="Bulan"
                value="92%"
                delta="+12%"
                deltaLabel="bulan lalu"
                positive
                points={[68, 74, 72, 81, 88, 86, 92]}
                peakLabel="92%"
                strokeColor="#596b00"
              />
            </div>

            {/* Row 2: Channel Metric Cards with Progress Ring */}
            <div className="grid gap-5 md:grid-cols-3">
              <ChannelMetricCard
                icon={<Store className="h-5 w-5 text-[#fdf6e3]" />}
                iconBg="bg-[#073642]"
                name="Toko Web Publik"
                subtitle="/toko/kopi-nusantara"
                primaryValue="342"
                delta="+24%"
                positive
                primaryCaption="Kunjungan minggu ini"
                score={84}
                scoreCaption="Kesiapan"
              />
              <ChannelMetricCard
                icon={<Send className="h-5 w-5 text-[#fdf6e3]" />}
                iconBg="bg-[#b54012]"
                name="Auto-Post Telegram"
                subtitle="Channel Promo UMKM"
                primaryValue="14 Post"
                delta="+15%"
                positive
                primaryCaption="Konten disetujui"
                score={76}
                scoreCaption="Respon"
              />
              <ChannelMetricCard
                icon={<Package className="h-5 w-5 text-[#fdf6e3]" />}
                iconBg="bg-[#1b6e68]"
                name="Kesehatan Stok"
                subtitle="24 produk terpantau"
                primaryValue="21 Aman"
                delta="-3 tipis"
                positive={false}
                primaryCaption="Di atas batas minimum"
                score={88}
                scoreCaption="Stok Sehat"
              />
            </div>

            {/* Row 3: Integration Action Cards */}
            <div className="grid gap-5 md:grid-cols-3">
              <IntegrationCard
                icon={<Send className="h-5 w-5 text-[#fdf6e3]" />}
                iconBg="bg-[#1b6e68]"
                name="Telegram Bot"
                provider="Pranatara"
                description="Publikasikan draf promo dan foto produk otomatis setelah disetujui pemilik."
                connected={integrations.telegram}
                onToggle={() =>
                  setIntegrations((prev) => ({ ...prev, telegram: !prev.telegram }))
                }
              />
              <IntegrationCard
                icon={<Store className="h-5 w-5 text-[#fdf6e3]" />}
                iconBg="bg-[#073642]"
                name="Storefront Publik"
                provider="Pranatara"
                description="Aktifkan halaman katalog web adaptif sesuai sektor usaha dan stok terkini."
                connected={integrations.storefront}
                onToggle={() =>
                  setIntegrations((prev) => ({ ...prev, storefront: !prev.storefront }))
                }
              />
              <IntegrationCard
                icon={<Database className="h-5 w-5 text-[#fdf6e3]" />}
                iconBg="bg-[#b54012]"
                name="MinIO Storage"
                provider="Self-Host"
                description="Simpan gambar produk dan aset promosi langsung pada server pribadi."
                connected={integrations.minio}
                onToggle={() =>
                  setIntegrations((prev) => ({ ...prev, minio: !prev.minio }))
                }
              />
            </div>

            <ApprovalCard
              approvalId={1}
              status={demoStatus}
              proposal={{
                action_type: "promo_post",
                summary: "Usulan diskon 15% untuk Kopi Susu Gula Aren dan auto-post ke Telegram.",
                reasoning:
                  "Penjualan produk ini paling rendah minggu ini (2 terjual) sementara stok masih 42 pcs. Diskon 15% menjaga margin tetap positif.",
              }}
              onApprove={() => {
                setDemoStatus("approved");
                setLastAction("Disetujui: agen memperbarui harga promo dan mengirim ke Telegram.");
              }}
              onReject={(_, reason) => {
                setDemoStatus("rejected");
                setLastAction(`Ditolak dengan alasan "${reason}". Agen menyusun revisi usulan.`);
              }}
            />
            <p className="text-xs text-[#586e75]">Log simulasi: {lastAction}</p>
          </section>
        </main>
      </div>
    </div>
  );
}
