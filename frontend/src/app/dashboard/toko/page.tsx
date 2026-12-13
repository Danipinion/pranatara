"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  History,
  MapPin,
  MessageCircle,
  Monitor,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Smartphone,
  Store,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  apiFetch,
  type ProductItem,
  type SlugCheckResult,
  type StorefrontState,
  type StorefrontVersionItem,
} from "@/lib/api";

type TemplateId = "ritel" | "kuliner" | "jasa";

const TEMPLATE_OPTIONS: Array<{
  id: TemplateId;
  label: string;
  description: string;
}> = [
  {
    id: "ritel",
    label: "Katalog Ritel",
    description: "Tampilan kotak produk dengan harga dan status stok yang jelas.",
  },
  {
    id: "kuliner",
    label: "Menu Kuliner",
    description: "Daftar menu rapi dengan jam buka dan tombol pesan cepat.",
  },
  {
    id: "jasa",
    label: "Halaman Jasa",
    description: "Susunan daftar layanan dengan tombol konsultasi WhatsApp.",
  },
];

const COLOR_PRESETS = [
  { hex: "#b54012", name: "Terracotta" },
  { hex: "#1b6e68", name: "Teal Laut" },
  { hex: "#596b00", name: "Zaitun" },
  { hex: "#073642", name: "Biru Kelasi" },
  { hex: "#856400", name: "Rempah" },
] as const;

const MISSING_FIELD_LABELS: Record<string, string> = {
  name: "Nama usaha belum diisi",
  description: "Deskripsi usaha belum dilengkapi",
  address: "Alamat usaha belum diisi",
  whatsapp_number: "Nomor WhatsApp kontak belum diisi",
  operating_hours: "Jam operasional belum diisi",
  products: "Belum ada produk aktif di katalog",
  hero_title: "Judul utama toko belum diisi",
};

function sanitizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "");
}

function formatDateTimeId(value: string | null | undefined): string {
  if (!value) return "Belum pernah";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Belum pernah";
  return `${date.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} WIB`;
}

function readString(obj: Record<string, unknown> | undefined, key: string, fallback = ""): string {
  const value = obj?.[key];
  return typeof value === "string" ? value : fallback;
}

function getStatusBadge(status: string, isPublished: boolean) {
  if (status === "published" || isPublished) {
    return {
      label: "Aktif",
      style: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
    };
  }
  if (status === "ready_for_review") {
    return {
      label: "Menunggu Persetujuan",
      style: "bg-[#1b6e68]/15 text-[#1b6e68] border-[#1b6e68]/30",
    };
  }
  return {
    label: "Draf",
    style: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
  };
}

export default function TokoWebPage() {
  const { store, refreshWorkspace } = useDashboard();

  const [storefront, setStorefront] = useState<StorefrontState | null>(null);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editable draft form
  const [slug, setSlug] = useState("");
  const [templateType, setTemplateType] = useState<TemplateId>("ritel");
  const [primaryColor, setPrimaryColor] = useState<string>("#b54012");
  const [heroTitle, setHeroTitle] = useState("");
  const [heroSubtitle, setHeroSubtitle] = useState("");
  const [operatingHours, setOperatingHours] = useState("");

  // Initial snapshot for dirty tracking
  const [savedSnapshot, setSavedSnapshot] = useState("");

  // Slug checker state
  const [checkingSlug, setCheckingSlug] = useState(false);
  const [slugStatus, setSlugStatus] = useState<{
    checkedSlug: string;
    available: boolean;
    message: string;
  } | null>(null);

  // Preview viewport toggle
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");

  // Mutations
  const [savingDraft, setSavingDraft] = useState(false);
  const [proposingPublish, setProposingPublish] = useState(false);
  const [proposalCreatedId, setProposalCreatedId] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Rollback confirmation dialog
  const [rollbackTarget, setRollbackTarget] = useState<StorefrontVersionItem | null>(null);
  const [rollingBack, setRollingBack] = useState(false);

  const hydrateForm = useCallback(
    (data: StorefrontState, fallbackSector?: string, fallbackName?: string) => {
      const sourceConfig =
        data.draft_theme_config && Object.keys(data.draft_theme_config).length > 0
          ? data.draft_theme_config
          : data.live_theme_config || {};

      const rawTemplate = readString(
        sourceConfig,
        "template_type",
        fallbackSector || "ritel"
      );
      const nextTemplate: TemplateId =
        rawTemplate === "kuliner" || rawTemplate === "jasa" || rawTemplate === "ritel"
          ? rawTemplate
          : "ritel";

      const nextColor = readString(sourceConfig, "primary_color", "#b54012");
      const nextHeroTitle = readString(
        sourceConfig,
        "hero_title",
        fallbackName ? `Selamat Datang di ${fallbackName}` : ""
      );
      const nextHeroSubtitle = readString(
        sourceConfig,
        "hero_subtitle",
        readString(sourceConfig, "tagline", "")
      );
      const nextHours =
        data.operating_hours ??
        readString(sourceConfig, "operating_hours", store?.operating_hours || "");

      setSlug(data.slug);
      setTemplateType(nextTemplate);
      setPrimaryColor(nextColor);
      setHeroTitle(nextHeroTitle);
      setHeroSubtitle(nextHeroSubtitle);
      setOperatingHours(nextHours);

      setSavedSnapshot(
        JSON.stringify({
          slug: data.slug,
          templateType: nextTemplate,
          primaryColor: nextColor,
          heroTitle: nextHeroTitle,
          heroSubtitle: nextHeroSubtitle,
          operatingHours: nextHours,
        })
      );
    },
    [store?.operating_hours]
  );

  const loadStorefront = useCallback(async () => {
    if (!store) {
      setLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const [sfData, prodData] = await Promise.all([
        apiFetch<StorefrontState>("/api/v1/stores/me/storefront", {}, true),
        apiFetch<ProductItem[]>("/api/v1/products?include_archived=false", {}, true).catch(
          () => [] as ProductItem[]
        ),
      ]);
      setStorefront(sfData);
      setProducts(prodData.slice(0, 4));
      hydrateForm(sfData, store.sector, store.name);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Gagal memuat data toko web."
      );
    } finally {
      setLoading(false);
    }
  }, [store, hydrateForm]);

  useEffect(() => {
    loadStorefront();
  }, [loadStorefront]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        slug: slug.replace(/-+$/, ""),
        templateType,
        primaryColor,
        heroTitle,
        heroSubtitle,
        operatingHours,
      }),
    [slug, templateType, primaryColor, heroTitle, heroSubtitle, operatingHours]
  );

  const isDirty = savedSnapshot !== "" && currentSnapshot !== savedSnapshot;

  const handleCheckSlug = async (slugToCheck?: string) => {
    const clean = sanitizeSlug(slugToCheck ?? slug).replace(/-+$/, "");
    setSlug(clean);
    if (clean.length < 3) {
      setSlugStatus({
        checkedSlug: clean,
        available: false,
        message: "Alamat toko minimal 3 karakter (huruf kecil, angka, atau tanda hubung).",
      });
      return;
    }
    if (storefront && clean === storefront.slug) {
      setSlugStatus({
        checkedSlug: clean,
        available: true,
        message: "Ini adalah alamat toko yang sedang Anda gunakan.",
      });
      return;
    }

    setCheckingSlug(true);
    try {
      const result = await apiFetch<SlugCheckResult>(
        `/api/v1/stores/check-slug?slug=${encodeURIComponent(clean)}`,
        {},
        true
      );
      setSlugStatus({
        checkedSlug: result.slug,
        available: result.available,
        message: result.available
          ? `Alamat /toko/${result.slug} tersedia dan bisa dipakai.`
          : `Alamat /toko/${result.slug} sudah dipakai usaha lain. Pilih nama lain.`,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memeriksa ketersediaan alamat.");
    } finally {
      setCheckingSlug(false);
    }
  };

  const handleSaveDraft = async (): Promise<boolean> => {
    const cleanSlug = sanitizeSlug(slug).replace(/-+$/, "");
    if (cleanSlug.length < 3) {
      toast.error("Alamat toko (slug) minimal 3 karakter.");
      return false;
    }
    if (slugStatus && slugStatus.checkedSlug === cleanSlug && !slugStatus.available) {
      toast.error("Alamat toko tidak tersedia. Silakan ubah terlebih dahulu.");
      return false;
    }

    setSavingDraft(true);
    try {
      const draftThemeConfig: Record<string, unknown> = {
        ...(storefront?.draft_theme_config || {}),
        template_type: templateType,
        primary_color: primaryColor,
        hero_title: heroTitle.trim(),
        hero_subtitle: heroSubtitle.trim(),
        operating_hours: operatingHours.trim() || null,
      };

      const updated = await apiFetch<StorefrontState>(
        "/api/v1/stores/me/storefront",
        {
          method: "PATCH",
          body: JSON.stringify({
            slug: cleanSlug,
            operating_hours: operatingHours.trim() || null,
            draft_theme_config: draftThemeConfig,
          }),
        },
        true
      );
      setStorefront(updated);
      hydrateForm(updated, store?.sector, store?.name);
      await refreshWorkspace();
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
      toast.success("Draf tampilan toko berhasil disimpan.");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan draf toko.");
      return false;
    } finally {
      setSavingDraft(false);
    }
  };

  const handleProposePublish = async () => {
    if (proposingPublish) return;
    setProposingPublish(true);
    try {
      if (isDirty) {
        const saved = await handleSaveDraft();
        if (!saved) {
          setProposingPublish(false);
          return;
        }
      }

      const resp = await apiFetch<{ approval_id?: number; id?: number }>(
        "/api/v1/stores/me/storefront/publish-proposal",
        { method: "POST" },
        true
      );
      const createdId = resp.approval_id ?? resp.id ?? null;
      setProposalCreatedId(createdId);
      toast.success(
        "Usulan publikasi toko berhasil dibuat. Silakan tinjau dan setujui di halaman Agen AI."
      );
      await loadStorefront();
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal mengajukan publikasi toko."
      );
    } finally {
      setProposingPublish(false);
    }
  };

  const handleConfirmRollback = async () => {
    if (!rollbackTarget || rollingBack) return;
    setRollingBack(true);
    try {
      await apiFetch(
        `/api/v1/stores/me/storefront/rollback/${rollbackTarget.id}`,
        { method: "POST" },
        true
      );
      toast.success(
        `Toko berhasil dikembalikan ke Versi #${rollbackTarget.version_number}.`
      );
      setRollbackTarget(null);
      await Promise.all([loadStorefront(), refreshWorkspace()]);
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal mengembalikan versi toko."
      );
    } finally {
      setRollingBack(false);
    }
  };

  const handleCopyUrl = async () => {
    const activeSlug = storefront?.slug || slug;
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/toko/${activeSlug}`
        : `/toko/${activeSlug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      toast.success("Tautan toko berhasil disalin.");
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error("Tidak dapat menyalin tautan otomatis. Silakan salin secara manual.");
    }
  };

  if (!store) {
    return (
      <Alert
        variant="info"
        title="Khusus Pemilik UMKM"
        description="Pengelolaan toko web hanya tersedia untuk akun pemilik usaha."
      />
    );
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-10 w-64 rounded bg-[#eee8d5] animate-pulse" />
        <div className="grid gap-6 xl:grid-cols-12">
          <div className="xl:col-span-6 h-96 rounded-lg border border-[#dcd4be] bg-[#fefbf3] animate-pulse" />
          <div className="xl:col-span-6 h-96 rounded-lg border border-[#dcd4be] bg-[#fefbf3] animate-pulse" />
        </div>
      </div>
    );
  }

  if (loadError || !storefront) {
    return (
      <div className="space-y-4">
        <Alert
          variant="error"
          title="Gagal Memuat Pengaturan Toko Web"
          description={loadError || "Data toko web tidak tersedia saat ini."}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setLoading(true);
            loadStorefront();
          }}
          className="min-h-11 px-5 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642]"
        >
          <RefreshCw className="h-4 w-4 mr-2" />
          Coba Lagi
        </Button>
      </div>
    );
  }

  const statusBadge = getStatusBadge(storefront.store_status, storefront.is_published);
  const publicPath = `/toko/${storefront.slug}`;
  const missingItems = storefront.missing_fields || [];

  return (
    <div className="space-y-8">
      {/* Header & Public URL Bar */}
      <header className="space-y-4 border-b border-[#dcd4be] pb-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#073642]">
                Toko Web
              </h1>
              <Badge
                variant="outline"
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${statusBadge.style}`}
              >
                Status: {statusBadge.label}
              </Badge>
            </div>
            <p className="text-sm text-[#586e75]">
              Atur tampilan draf toko online Anda, lihat pratinjau di layar desktop dan ponsel, lalu ajukan publikasi setelah siap.
            </p>
            <p className="text-xs text-[#586e75]">
              Publikasi terakhir: {formatDateTimeId(storefront.last_published_at)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={handleCopyUrl}
              className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
            >
              {copiedLink ? (
                <>
                  <Check className="h-4 w-4 mr-2 text-[#596b00]" />
                  Tautan Disalin
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 mr-2" />
                  Salin Tautan
                </>
              )}
            </Button>

            {storefront.is_published ? (
              <Link
                href={publicPath}
                target="_blank"
                className="min-h-11 px-4 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
              >
                Buka Toko
                <ExternalLink className="h-4 w-4" />
              </Link>
            ) : (
              <Button
                type="button"
                disabled
                title="Toko belum dipublikasikan"
                className="min-h-11 px-4 rounded-md bg-[#eee8d5] text-[#586e75]"
              >
                Buka Toko (Masih Draf)
              </Button>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#dcd4be] bg-[#eee8d5]/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="flex items-center gap-2 min-w-0">
            <Store className="h-4 w-4 text-[#b54012] shrink-0" />
            <span className="text-[#586e75]">Alamat publik toko:</span>
            <span className="font-mono font-semibold text-[#073642] truncate">
              {publicPath}
            </span>
          </div>
          {!storefront.is_published && (
            <span className="text-xs text-[#856400] font-medium">
              Belum tayang ke pembeli sampai usulan publikasi disetujui
            </span>
          )}
        </div>
      </header>

      {/* Post-proposal banner */}
      {proposalCreatedId && (
        <div className="rounded-lg border border-[#1b6e68]/40 bg-[#1b6e68]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#1b6e68]">
              Usulan Publikasi #{proposalCreatedId} Menunggu Persetujuan Anda
            </p>
            <p className="text-xs text-[#073642]">
              Perubahan draf baru akan aktif di toko publik setelah Anda menyetujuinya di halaman Agen AI.
            </p>
          </div>
          <Link
            href="/dashboard/agen"
            className="min-h-11 px-4 rounded-md bg-[#1b6e68] text-[#fdf6e3] hover:bg-[#1b6e68]/90 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 shrink-0"
          >
            Buka Halaman Agen AI
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Missing-data Checklist */}
      {missingItems.length > 0 ? (
        <section className="rounded-lg border border-[#856400]/30 bg-[#856400]/10 p-5 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[#856400] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#856400]">
                Checklist Data Sebelum Publikasi ({missingItems.length} hal perlu dilengkapi)
              </h2>
              <p className="text-xs text-[#073642]">
                Melengkapi data berikut membantu pembeli lebih percaya dan memudahkan pemesanan.
              </p>
            </div>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 pl-8 list-disc text-xs text-[#073642]">
            {missingItems.map((field) => (
              <li key={field}>{MISSING_FIELD_LABELS[field] || field}</li>
            ))}
          </ul>
          <div className="pl-8 flex flex-wrap gap-3 pt-1">
            <Link
              href="/dashboard/pengaturan"
              className="text-xs font-semibold text-[#b54012] underline underline-offset-2"
            >
              Lengkapi di Pengaturan Usaha
            </Link>
            <Link
              href="/dashboard/produk"
              className="text-xs font-semibold text-[#1b6e68] underline underline-offset-2"
            >
              Kelola Katalog Produk
            </Link>
          </div>
        </section>
      ) : (
        <div className="rounded-lg border border-[#596b00]/30 bg-[#596b00]/10 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-[#073642]">
          <CheckCircle2 className="h-4 w-4 text-[#596b00] shrink-0" />
          <span>Data utama toko sudah lengkap dan siap diajukan untuk publikasi.</span>
        </div>
      )}

      {/* Main Split: Editor + Live Preview */}
      <div className="grid gap-6 xl:grid-cols-12 items-start">
        {/* Editor Column */}
        <section className="xl:col-span-6 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-6">
          <div className="flex items-center justify-between gap-2 border-b border-[#dcd4be] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#073642]">
                Pengaturan Draf Tampilan
              </h2>
              <p className="text-xs text-[#586e75]">
                Menyimpan draf tidak mengganggu toko publik yang sedang aktif.
              </p>
            </div>
            {isDirty && (
              <Badge
                variant="outline"
                className="rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30 text-[11px]"
              >
                Belum Disimpan
              </Badge>
            )}
          </div>

          {/* Slug & availability checker */}
          <div className="space-y-2">
            <Label htmlFor="toko-slug">Alamat Toko (Slug)</Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex items-center flex-1 rounded-md border border-[#dcd4be] bg-[#fdf6e3] overflow-hidden focus-within:ring-2 focus-within:ring-[#073642]">
                <span className="px-3 text-xs text-[#586e75] bg-[#eee8d5] h-11 inline-flex items-center border-r border-[#dcd4be] shrink-0">
                  /toko/
                </span>
                <Input
                  id="toko-slug"
                  value={slug}
                  onChange={(e) => {
                    setSlug(sanitizeSlug(e.target.value));
                    setSlugStatus(null);
                  }}
                  placeholder="nama-toko-anda"
                  className="h-11 border-0 bg-transparent focus-visible:ring-0 rounded-none"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={checkingSlug}
                onClick={() => handleCheckSlug()}
                className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] shrink-0"
              >
                {checkingSlug ? (
                  <>
                    <Spinner size="sm" className="mr-2" />
                    Memeriksa...
                  </>
                ) : (
                  "Cek Alamat"
                )}
              </Button>
            </div>
            {slugStatus && (
              <p
                className={`text-xs font-medium ${
                  slugStatus.available ? "text-[#596b00]" : "text-[#be2523]"
                }`}
              >
                {slugStatus.message}
              </p>
            )}
          </div>

          {/* Sector Template Selector */}
          <div className="space-y-2.5">
            <Label>Template Sesuai Sektor Usaha</Label>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {TEMPLATE_OPTIONS.map((tpl) => {
                const selected = templateType === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplateType(tpl.id)}
                    className={`min-h-11 p-3 rounded-lg border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] ${
                      selected
                        ? "border-[#b54012] bg-[#b54012]/10"
                        : "border-[#dcd4be] bg-[#fdf6e3] hover:bg-[#eee8d5]"
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#073642]">{tpl.label}</p>
                    <p className="text-[11px] text-[#586e75] mt-1 leading-snug">
                      {tpl.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme Color Picker */}
          <div className="space-y-2.5">
            <Label>Warna Utama Tema</Label>
            <div className="flex flex-wrap gap-2.5">
              {COLOR_PRESETS.map((preset) => {
                const selected = primaryColor.toLowerCase() === preset.hex.toLowerCase();
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    onClick={() => setPrimaryColor(preset.hex)}
                    className={`min-h-11 px-3.5 rounded-md border flex items-center gap-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] ${
                      selected
                        ? "border-[#073642] bg-[#eee8d5] text-[#073642]"
                        : "border-[#dcd4be] bg-[#fdf6e3] text-[#586e75] hover:bg-[#eee8d5]"
                    }`}
                  >
                    <span
                      className="h-4 w-4 rounded-sm border border-black/15 shrink-0"
                      style={{ backgroundColor: preset.hex }}
                    />
                    <span>{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Hero Title, Subtitle, Operating Hours */}
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="toko-hero-title">Judul Utama Halaman</Label>
              <Input
                id="toko-hero-title"
                value={heroTitle}
                onChange={(e) => setHeroTitle(e.target.value)}
                placeholder="Judul sambutan toko Anda"
                className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="toko-hero-subtitle">Subjudul / Kalimat Singkat</Label>
              <Textarea
                id="toko-hero-subtitle"
                rows={2}
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                placeholder="Jelaskan keunggulan produk atau layanan Anda..."
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="toko-hours">Jam Operasional</Label>
              <Input
                id="toko-hours"
                value={operatingHours}
                onChange={(e) => setOperatingHours(e.target.value)}
                placeholder="Contoh: Senin - Sabtu, 08.00 - 20.00 WIB"
                className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-3 pt-3 border-t border-[#dcd4be]">
            <Button
              type="button"
              variant="outline"
              disabled={savingDraft || proposingPublish}
              onClick={() => handleSaveDraft()}
              className="min-h-11 flex-1 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
            >
              {savingDraft ? (
                <>
                  <Spinner size="sm" className="mr-2" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Simpan Draf
                </>
              )}
            </Button>

            <Button
              type="button"
              disabled={proposingPublish || savingDraft}
              onClick={handleProposePublish}
              className="min-h-11 flex-1 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90"
            >
              {proposingPublish ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Mengajukan...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Ajukan Publikasi (Butuh Persetujuan)
                </>
              )}
            </Button>
          </div>
        </section>

        {/* Live Preview Column */}
        <section className="xl:col-span-6 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dcd4be] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#073642]">
                Pratinjau Langsung Toko
              </h2>
              <p className="text-xs text-[#586e75]">
                Perubahan warna, teks, dan template langsung terlihat di bawah ini.
              </p>
            </div>

            <div className="inline-flex rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-1">
              <button
                type="button"
                onClick={() => setPreviewMode("desktop")}
                className={`min-h-9 px-3 rounded text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  previewMode === "desktop"
                    ? "bg-[#073642] text-[#fdf6e3]"
                    : "text-[#586e75] hover:text-[#073642]"
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode("mobile")}
                className={`min-h-9 px-3 rounded text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  previewMode === "mobile"
                    ? "bg-[#073642] text-[#fdf6e3]"
                    : "text-[#586e75] hover:text-[#073642]"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Mobile
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-[#dcd4be] bg-[#eee8d5]/50 p-3 sm:p-4">
            <div
              className={`mx-auto rounded-lg border border-[#dcd4be] bg-[#fdf6e3] overflow-hidden shadow-sm transition-all ${
                previewMode === "mobile" ? "max-w-[340px]" : "w-full"
              }`}
            >
              {/* Mock browser address bar */}
              <div className="px-3 py-2 bg-[#eee8d5] border-b border-[#dcd4be] flex items-center gap-2 text-[11px] text-[#586e75]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#be2523]/60" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#856400]/60" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#596b00]/60" />
                <span className="ml-2 font-mono truncate">
                  pranatara.id/toko/{slug || storefront.slug}
                </span>
              </div>

              {/* Hero Banner */}
              <div
                className="p-5 text-[#fdf6e3] space-y-2"
                style={{ backgroundColor: primaryColor }}
              >
                <p className="text-[11px] uppercase tracking-wider opacity-85 font-semibold">
                  {store.name}
                </p>
                <h3
                  className={`font-semibold leading-snug ${
                    previewMode === "mobile" ? "text-lg" : "text-xl"
                  }`}
                >
                  {heroTitle.trim() || `Selamat Datang di ${store.name}`}
                </h3>
                <p className="text-xs opacity-90 leading-relaxed">
                  {heroSubtitle.trim() ||
                    store.description ||
                    "Produk dan layanan pilihan terbaik dari usaha kami."}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] opacity-90">
                  {(store.city || store.province) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {[store.city, store.province].filter(Boolean).join(", ")}
                    </span>
                  )}
                  {operatingHours.trim() && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {operatingHours.trim()}
                    </span>
                  )}
                </div>
              </div>

              {/* Template-specific Body */}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                    {templateType === "kuliner"
                      ? "Daftar Menu Pilihan"
                      : templateType === "jasa"
                        ? "Daftar Layanan Tersedia"
                        : "Katalog Produk"}
                  </p>
                  <span className="text-[11px] text-[#586e75]">
                    {products.length > 0 ? `${products.length} item tampil` : "Contoh pratinjau"}
                  </span>
                </div>

                {templateType === "ritel" ? (
                  <div
                    className={`grid gap-2.5 ${
                      previewMode === "mobile" ? "grid-cols-1" : "grid-cols-2"
                    }`}
                  >
                    {(products.length > 0
                      ? products
                      : [
                          { id: -1, name: "Produk Unggulan 1", price: 35000, promo_price: null, stock: 12 },
                          { id: -2, name: "Produk Unggulan 2", price: 50000, promo_price: 42500, stock: 8 },
                        ]
                    ).map((prod) => (
                      <div
                        key={prod.id}
                        className="rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 space-y-1"
                      >
                        <p className="text-xs font-semibold text-[#073642] truncate">
                          {prod.name}
                        </p>
                        <div className="flex items-center gap-1.5 text-xs tabular-nums">
                          {prod.promo_price ? (
                            <>
                              <span className="font-semibold" style={{ color: primaryColor }}>
                                Rp{prod.promo_price.toLocaleString("id-ID")}
                              </span>
                              <span className="line-through text-[11px] text-[#586e75]">
                                Rp{prod.price.toLocaleString("id-ID")}
                              </span>
                            </>
                          ) : (
                            <span className="font-semibold text-[#073642]">
                              Rp{prod.price.toLocaleString("id-ID")}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#596b00]">
                          Stok tersedia: {prod.stock}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(products.length > 0
                      ? products
                      : [
                          {
                            id: -1,
                            name: templateType === "kuliner" ? "Menu Favorit Hari Ini" : "Paket Layanan Utama",
                            price: 25000,
                            promo_price: null,
                            stock: 15,
                          },
                          {
                            id: -2,
                            name: templateType === "kuliner" ? "Paket Hemat Keluarga" : "Layanan Cepat Express",
                            price: 65000,
                            promo_price: 55000,
                            stock: 10,
                          },
                        ]
                    ).map((prod) => (
                      <div
                        key={prod.id}
                        className="rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#073642] truncate">
                            {prod.name}
                          </p>
                          <p className="text-[11px] text-[#586e75]">
                            {templateType === "kuliner"
                              ? "Siap dipesan hari ini"
                              : "Tersedia sesuai jadwal operasional"}
                          </p>
                        </div>
                        <span
                          className="text-xs font-semibold tabular-nums shrink-0"
                          style={{ color: primaryColor }}
                        >
                          Rp{(prod.promo_price ?? prod.price).toLocaleString("id-ID")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Preview WhatsApp CTA */}
                <div className="pt-2 border-t border-[#dcd4be] flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#586e75] truncate">
                    {store.address || "Alamat usaha tampil di sini"}
                  </span>
                  <span
                    className="px-3 py-1.5 rounded text-[11px] font-medium text-[#fdf6e3] inline-flex items-center gap-1 shrink-0"
                    style={{ backgroundColor: primaryColor }}
                  >
                    <MessageCircle className="h-3 w-3" />
                    Hubungi WhatsApp
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Published Version History & Rollback */}
      <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3">
          <History className="h-5 w-5 text-[#073642]" />
          <div>
            <h2 className="text-base font-semibold text-[#073642]">
              Riwayat Versi Publikasi
            </h2>
            <p className="text-xs text-[#586e75]">
              Setiap publikasi tersimpan sebagai versi terpisah agar Anda dapat mengembalikan tampilan sebelumnya kapan saja.
            </p>
          </div>
        </div>

        {storefront.versions && storefront.versions.length > 0 ? (
          <div className="divide-y divide-[#dcd4be] rounded-lg border border-[#dcd4be] bg-[#fdf6e3]">
            {storefront.versions.map((ver, index) => {
              const verTitle = readString(
                ver.theme_config,
                "hero_title",
                `Konfigurasi Versi #${ver.version_number}`
              );
              const verTpl = readString(ver.theme_config, "template_type", store.sector);
              const verColor = readString(ver.theme_config, "primary_color", "#b54012");

              return (
                <div
                  key={ver.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#073642]">
                        Versi #{ver.version_number}
                      </span>
                      {index === 0 && (
                        <Badge
                          variant="outline"
                          className="rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 text-[11px]"
                        >
                          Terbaru
                        </Badge>
                      )}
                      <span className="inline-flex items-center gap-1.5 text-xs text-[#586e75]">
                        <span
                          className="h-3 w-3 rounded-sm border border-black/15"
                          style={{ backgroundColor: verColor }}
                        />
                        Template {verTpl}
                      </span>
                    </div>
                    <p className="text-xs text-[#073642] truncate">{verTitle}</p>
                    <p className="text-[11px] text-[#586e75]">
                      Dipublikasikan pada {formatDateTimeId(ver.created_at)}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setRollbackTarget(ver)}
                    className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5] shrink-0 self-start sm:self-center"
                  >
                    <RotateCcw className="h-4 w-4 mr-2" />
                    Kembalikan Versi
                  </Button>
                </div>
              );
            })}
          </div>
        ) : (
          <Alert
            variant="info"
            title="Belum ada versi yang dipublikasikan"
            description="Setelah Anda mengajukan publikasi dan menyetujuinya di halaman Agen AI, riwayat versi toko akan tercatat di sini."
          />
        )}
      </section>

      {/* Rollback Confirmation Dialog */}
      <Dialog
        open={Boolean(rollbackTarget)}
        onOpenChange={(open) => {
          if (!open && !rollingBack) setRollbackTarget(null);
        }}
      >
        <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#073642]">
              Kembalikan Toko ke Versi #{rollbackTarget?.version_number}?
            </DialogTitle>
            <DialogDescription className="text-[#586e75]">
              Tampilan toko publik yang sedang tayang akan langsung diganti menggunakan konfigurasi Versi #{rollbackTarget?.version_number}. Tindakan ini akan dicatat di riwayat aktivitas.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be]">
            <Button
              type="button"
              variant="outline"
              disabled={rollingBack}
              onClick={() => setRollbackTarget(null)}
              className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={rollingBack}
              onClick={handleConfirmRollback}
              className="min-h-11 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90"
            >
              {rollingBack ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Mengembalikan...
                </>
              ) : (
                "Ya, Kembalikan Versi"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
