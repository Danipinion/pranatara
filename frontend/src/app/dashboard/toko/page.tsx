"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  History,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Smartphone,
  Sparkles,
  Store,
  Tablet,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
import { AiSetupBanner } from "@/components/shared/AiSetupBanner";
import {
  CmsInspectorPanel,
  type CmsInspectorTab,
} from "@/components/storefront/CmsInspectorPanel";
import { StorefrontRenderer } from "@/components/storefront/StorefrontRenderer";
import {
  type SectionId,
  type StorefrontCmsConfig,
  normalizeCmsConfig,
} from "@/components/storefront/storefront-cms";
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
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  type ProductItem,
  type PublicProductItem,
  type PublicStoreProfile,
  type SlugCheckResult,
  type StorefrontAIAssistResult,
  type StorefrontBannerUploadResult,
  type StorefrontState,
  type StorefrontVersionItem,
} from "@/lib/api";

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
  const { store, aiConfigured, platformQuotaExhausted, refreshWorkspace } = useDashboard();

  const [storefront, setStorefront] = useState<StorefrontState | null>(null);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // CMS state
  const [slug, setSlug] = useState("");
  const [cmsConfig, setCmsConfig] = useState<StorefrontCmsConfig | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState("");

  // CMS UI state
  const [activeTab, setActiveTab] = useState<CmsInspectorTab>("blocks");
  const [selectedSection, setSelectedSection] = useState<SectionId>("hero");
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [expandedCanvas, setExpandedCanvas] = useState(false);

  // Slug checker
  const [checkingSlug, setCheckingSlug] = useState(false);
  const [slugStatus, setSlugStatus] = useState<{
    checkedSlug: string;
    available: boolean;
    message: string;
  } | null>(null);

  // Banner upload
  const [uploadingBanner, setUploadingBanner] = useState(false);

  // AI collaboration
  const [aiInstruction, setAiInstruction] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiLastSummary, setAiLastSummary] = useState<string | null>(null);
  const [previousConfigBeforeAi, setPreviousConfigBeforeAi] = useState<StorefrontCmsConfig | null>(
    null
  );

  // Save / Publish / Rollback
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishingDirect, setPublishingDirect] = useState(false);
  const [proposingPublish, setProposingPublish] = useState(false);
  const [proposalCreatedId, setProposalCreatedId] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<StorefrontVersionItem | null>(null);
  const [rollingBack, setRollingBack] = useState(false);

  const hydrateCms = useCallback(
    (data: StorefrontState, fallbackName: string, fallbackSector: string, fallbackDesc: string | null) => {
      const sourceConfig =
        data.draft_theme_config && Object.keys(data.draft_theme_config).length > 0
          ? data.draft_theme_config
          : data.live_theme_config || {};

      const normalized = normalizeCmsConfig(sourceConfig, {
        name: data.name || fallbackName,
        sector: data.sector || fallbackSector,
        description: data.description ?? fallbackDesc,
      });

      setSlug(data.slug);
      setCmsConfig(normalized);
      setSavedSnapshot(JSON.stringify({ slug: data.slug, config: normalized }));
    },
    []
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
      setProducts(prodData);
      hydrateCms(sfData, store.name, store.sector, store.description);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Gagal memuat data toko web.");
    } finally {
      setLoading(false);
    }
  }, [store, hydrateCms]);

  useEffect(() => {
    loadStorefront();
  }, [loadStorefront]);

  const currentSnapshot = useMemo(() => {
    if (!cmsConfig) return "";
    return JSON.stringify({ slug: slug.replace(/-+$/, ""), config: cmsConfig });
  }, [slug, cmsConfig]);

  const isDirty = savedSnapshot !== "" && currentSnapshot !== savedSnapshot;

  const publicStorePreview = useMemo<PublicStoreProfile | null>(() => {
    if (!store || !storefront || !cmsConfig) return null;
    return {
      id: store.id,
      name: store.name,
      slug: slug || storefront.slug,
      sector: store.sector,
      description: store.description,
      address: store.address,
      city: store.city,
      province: store.province,
      promo_tone: store.promo_tone,
      whatsapp_number: store.whatsapp_number,
      logo_url: store.logo_url ?? null,
      operating_hours: store.operating_hours ?? storefront.operating_hours ?? null,
      operating_schedule: store.operating_schedule || {},
      ai_payment_methods: store.ai_payment_methods || [],
      ai_delivery_options: store.ai_delivery_options || [],
      ai_oos_behavior: store.ai_oos_behavior || "suggest_alternative",
      ai_return_policy: store.ai_return_policy ?? null,
      ai_extra_notes: store.ai_extra_notes ?? null,
      theme_config: cmsConfig as unknown as Record<string, unknown>,
      last_published_at: storefront.last_published_at ?? null,
    };
  }, [store, storefront, cmsConfig, slug]);

  const publicProductsPreview = useMemo<PublicProductItem[]>(
    () =>
      products
        .filter((p) => p.is_active)
        .map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          sku: p.sku,
          description: p.description,
          price: p.price,
          promo_price: p.promo_price,
          stock: p.stock,
          sales_count: p.sales_count,
          image_url: p.image_url,
          variants: (p.variants || [])
            .filter((v) => v.is_active)
            .map((v) => ({
              id: v.id,
              name: v.name,
              sku: v.sku,
              price_delta: v.price_delta,
              stock: v.stock,
            })),
          created_at: p.created_at,
        })),
    [products]
  );

  const previewCategories = useMemo(
    () =>
      Array.from(
        new Set(
          publicProductsPreview
            .map((p) => (p.category || "").trim())
            .filter(Boolean)
        )
      ).sort(),
    [publicProductsPreview]
  );

  const handleCheckSlug = async () => {
    const clean = sanitizeSlug(slug).replace(/-+$/, "");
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

  const handleUploadBanner = async (file: File) => {
    if (!file || uploadingBanner) return;
    setUploadingBanner(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiFetch<StorefrontBannerUploadResult>(
        "/api/v1/stores/me/storefront/banner",
        {
          method: "POST",
          body: formData,
        },
        true
      );
      setCmsConfig((prev) =>
        prev ? { ...prev, hero_image_url: res.hero_image_url } : prev
      );
      toast.success("Gambar sampul berhasil diunggah ke draf toko.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gambar sampul belum bisa diunggah.");
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleRemoveBanner = async () => {
    if (uploadingBanner) return;
    setUploadingBanner(true);
    try {
      await apiFetch<StorefrontBannerUploadResult>(
        "/api/v1/stores/me/storefront/banner",
        { method: "DELETE" },
        true
      );
      setCmsConfig((prev) => (prev ? { ...prev, hero_image_url: null } : prev));
      toast.success("Gambar sampul dihapus dari draf.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus gambar sampul.");
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleRunAiAssist = async (instructionOverride?: string) => {
    if (!cmsConfig || !store || aiLoading) return;
    const promptText = (instructionOverride ?? aiInstruction).trim();
    if (promptText.length < 3) {
      toast.error("Tulis arahan desain singkat terlebih dahulu.");
      return;
    }

    setAiLoading(true);
    try {
      const res = await apiFetch<StorefrontAIAssistResult>(
        "/api/v1/stores/me/storefront/ai-assist",
        {
          method: "POST",
          body: JSON.stringify({
            instruction: promptText,
            current_config: cmsConfig,
          }),
        },
        true
      );
      setPreviousConfigBeforeAi(cmsConfig);
      const normalized = normalizeCmsConfig(res.updated_config, {
        name: store.name,
        sector: store.sector,
        description: store.description,
      });
      setCmsConfig(normalized);
      setAiLastSummary(res.summary);
      if (!instructionOverride) {
        setAiInstruction("");
      }
      await refreshWorkspace();
      toast.success("Desain di canvas berhasil diperbarui bersama AI.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI belum bisa memproses arahan desain.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleUndoAi = () => {
    if (!previousConfigBeforeAi) return;
    setCmsConfig(previousConfigBeforeAi);
    setPreviousConfigBeforeAi(null);
    setAiLastSummary(null);
    toast.info("Perubahan AI terakhir dibatalkan.");
  };

  const handleSaveDraft = async (): Promise<boolean> => {
    if (!cmsConfig || !store) return false;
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
      const payloadConfig: Record<string, unknown> = {
        ...cmsConfig,
        template_type: store.sector,
      };
      const updated = await apiFetch<StorefrontState>(
        "/api/v1/stores/me/storefront",
        {
          method: "PATCH",
          body: JSON.stringify({
            slug: cleanSlug,
            draft_theme_config: payloadConfig,
          }),
        },
        true
      );
      setStorefront(updated);
      hydrateCms(updated, store.name, store.sector, store.description);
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

  const handlePublishDirect = async () => {
    if (publishingDirect || proposingPublish || savingDraft) return;
    setPublishingDirect(true);
    try {
      if (isDirty) {
        const saved = await handleSaveDraft();
        if (!saved) {
          setPublishingDirect(false);
          return;
        }
      }
      const updated = await apiFetch<StorefrontState>(
        "/api/v1/stores/me/storefront/publish",
        { method: "POST" },
        true
      );
      setStorefront(updated);
      if (store) {
        hydrateCms(updated, store.name, store.sector, store.description);
      }
      setProposalCreatedId(null);
      await refreshWorkspace();
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
      toast.success(`Toko web langsung tayang di /toko/${updated.slug}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menerbitkan toko web.");
    } finally {
      setPublishingDirect(false);
    }
  };

  const handleProposePublish = async () => {
    if (proposingPublish || publishingDirect || savingDraft) return;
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
      setProposalCreatedId(resp.approval_id ?? resp.id ?? null);
      toast.success(
        "Draf tampilan dikirim ke ruang Agen AI untuk ditinjau dan didiskusikan sebelum tayang."
      );
      await loadStorefront();
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengirim draf ke Agen AI.");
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
      toast.success(`Tampilan toko dikembalikan ke Versi #${rollbackTarget.version_number}.`);
      setRollbackTarget(null);
      await loadStorefront();
      await refreshWorkspace();
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengembalikan versi toko.");
    } finally {
      setRollingBack(false);
    }
  };

  const handleCopyPublicLink = async () => {
    const activeSlug = storefront?.slug || slug;
    if (!activeSlug) return;
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/toko/${activeSlug}`
        : `/toko/${activeSlug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      toast.success("Tautan toko publik disalin.");
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error("Gagal menyalin tautan.");
    }
  };

  const handleSelectSectionFromCanvas = (sectionId: SectionId) => {
    setSelectedSection(sectionId);
    setActiveTab("blocks");
    if (expandedCanvas) {
      setExpandedCanvas(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3">
        <Spinner size="lg" />
        <p className="text-sm text-[#586e75]">Memuat editor visual toko web...</p>
      </div>
    );
  }

  if (loadError || !store || !storefront || !cmsConfig || !publicStorePreview) {
    return (
      <div className="space-y-4">
        <Alert
          variant="error"
          title="Gagal Memuat Editor Toko Web"
          description={loadError || "Data toko belum tersedia."}
        />
        <Button
          variant="outline"
          onClick={() => {
            setLoading(true);
            loadStorefront();
          }}
          className="min-h-11 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642]"
        >
          <RefreshCw className="h-4 w-4 mr-2" />
          Muat Ulang
        </Button>
      </div>
    );
  }

  const badge = getStatusBadge(storefront.store_status, storefront.is_published);
  const publicHref = `/toko/${storefront.slug}`;

  return (
    <div className="space-y-6">
      {/* Studio Top Bar */}
      <section className="rounded-xl border border-[#dcd4be] bg-[#fefbf3] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-[#073642] flex items-center gap-2">
                <Store className="h-5 w-5 text-[#b54012] shrink-0" />
                <span>Editor Visual Toko Web</span>
              </h1>
              <Badge variant="outline" className={`rounded-md text-xs ${badge.style}`}>
                {badge.label}
              </Badge>
              {isDirty && (
                <Badge
                  variant="outline"
                  className="rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30 text-xs"
                >
                  Draf belum disimpan
                </Badge>
              )}
            </div>
            <p className="text-xs text-[#586e75] leading-relaxed">
              Rancang tampilan toko langsung di canvas bersama AI atau secara manual. Pratinjau di sini identik dengan halaman publik{" "}
              <span className="font-mono font-medium text-[#073642]">{publicHref}</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={handleCopyPublicLink}
              className="min-h-10 whitespace-nowrap rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] text-xs px-3.5"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 mr-1.5 text-[#596b00]" />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 mr-1.5" />
                  Salin Tautan
                </>
              )}
            </Button>

            {storefront.is_published && (
              <a
                href={publicHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 whitespace-nowrap items-center gap-1.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3.5 text-xs font-medium text-[#073642] hover:bg-[#eee8d5]"
              >
                Buka Toko
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#dcd4be] pt-3.5">
          <p className="text-xs text-[#586e75]">
            {isDirty
              ? "Ada perubahan draf yang belum disimpan."
              : storefront.is_published
                ? "Toko web sudah aktif dan dapat diakses pelanggan."
                : "Simpan draf atau langsung terbitkan toko saat tampilan sudah sesuai."}
          </p>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              disabled={savingDraft || proposingPublish || publishingDirect}
              onClick={() => handleSaveDraft()}
              className="min-h-10 whitespace-nowrap rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] text-xs px-3.5"
            >
              {savingDraft ? (
                <>
                  <Spinner size="sm" className="mr-1.5" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5 mr-1.5" />
                  Simpan Draf
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={!aiConfigured || proposingPublish || publishingDirect || savingDraft}
              onClick={handleProposePublish}
              title={
                !aiConfigured
                  ? "Atur kecerdasan AI terlebih dahulu di Pengaturan Usaha"
                  : undefined
              }
              className="min-h-10 whitespace-nowrap rounded-md border-[#073642]/30 bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] text-xs px-3.5"
            >
              {proposingPublish ? (
                <>
                  <Spinner size="sm" className="mr-1.5" />
                  Mengirim...
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5 mr-1.5 text-[#b54012]" />
                  Diskusi dengan Agen
                </>
              )}
            </Button>

            <Button
              type="button"
              disabled={publishingDirect || proposingPublish || savingDraft}
              onClick={handlePublishDirect}
              className="min-h-10 whitespace-nowrap rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90 text-xs px-4"
            >
              {publishingDirect ? (
                <>
                  <Spinner size="sm" className="mr-1.5 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Menerbitkan...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5 mr-1.5" />
                  Terbitkan Langsung
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Missing checklist warning if any */}
        {storefront.missing_fields && storefront.missing_fields.length > 0 && (
          <div className="rounded-lg border border-[#856400]/35 bg-[#856400]/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#073642]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-[#856400] shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Kelengkapan toko:</span>{" "}
                {storefront.missing_fields.join(" | ")}
              </div>
            </div>
            <Link
              href="/dashboard/pengaturan"
              className="font-semibold text-[#b54012] underline shrink-0"
            >
              Lengkapi Pengaturan
            </Link>
          </div>
        )}

        {proposalCreatedId && (
          <div className="rounded-lg border border-[#1b6e68]/35 bg-[#1b6e68]/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#073642]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#1b6e68] shrink-0" />
              <span>
                Draf tampilan (#{proposalCreatedId}) sudah dikirim ke ruang Agen AI untuk ditinjau bersama.
              </span>
            </div>
            <Link
              href="/dashboard/agen"
              className="inline-flex items-center gap-1 font-semibold text-[#1b6e68] hover:underline shrink-0"
            >
              Buka Agen AI
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}
      </section>

      {!aiConfigured ? (
        <AiSetupBanner variant="unconfigured" />
      ) : platformQuotaExhausted ? (
        <AiSetupBanner variant="quota_exhausted" />
      ) : null}

      {/* Main WordPress-style Visual CMS Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Inspector Panel (hidden when canvas is expanded full width) */}
        {!expandedCanvas && (
          <aside className="xl:col-span-4 space-y-3">
            <CmsInspectorPanel
              activeTab={activeTab}
              onTabChange={setActiveTab}
              config={cmsConfig}
              onChangeConfig={(updater) =>
                setCmsConfig((prev) => (prev ? updater(prev) : prev))
              }
              selectedSection={selectedSection}
              onSelectSection={setSelectedSection}
              storeSector={store.sector}
              slug={slug}
              onSlugChange={(val) => {
                setSlug(sanitizeSlug(val));
                setSlugStatus(null);
              }}
              onCheckSlug={handleCheckSlug}
              checkingSlug={checkingSlug}
              slugStatus={slugStatus}
              uploadingBanner={uploadingBanner}
              aiConfigured={aiConfigured && !platformQuotaExhausted}
              onUploadBanner={handleUploadBanner}
              onRemoveBanner={handleRemoveBanner}
              aiInstruction={aiInstruction}
              onAiInstructionChange={setAiInstruction}
              aiLoading={aiLoading}
              aiLastSummary={aiLastSummary}
              canUndoAi={Boolean(previousConfigBeforeAi)}
              onRunAiAssist={handleRunAiAssist}
              onUndoAi={handleUndoAi}
            />
          </aside>
        )}

        {/* Right: True Live HTML Canvas */}
        <section
          className={`${
            expandedCanvas ? "xl:col-span-12" : "xl:col-span-8"
          } rounded-xl border border-[#dcd4be] bg-[#fefbf3] overflow-hidden flex flex-col`}
        >
          {/* Canvas Chrome Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dcd4be] bg-[#eee8d5]/70 px-4 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2.5 w-2.5 rounded-full bg-[#be2523]/70 shrink-0" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#856400]/70 shrink-0" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#596b00]/70 shrink-0" />
              <span className="ml-1 rounded bg-[#fefbf3] border border-[#dcd4be] px-2.5 py-1 text-[11px] font-mono text-[#586e75] truncate">
                pranatara.id/toko/{slug || storefront.slug}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewViewport("desktop")}
                  className={`min-h-8 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                    previewViewport === "desktop"
                      ? "bg-[#073642] text-[#fdf6e3]"
                      : "text-[#586e75] hover:text-[#073642]"
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport("tablet")}
                  className={`min-h-8 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                    previewViewport === "tablet"
                      ? "bg-[#073642] text-[#fdf6e3]"
                      : "text-[#586e75] hover:text-[#073642]"
                  }`}
                >
                  <Tablet className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Tablet</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport("mobile")}
                  className={`min-h-8 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                    previewViewport === "mobile"
                      ? "bg-[#073642] text-[#fdf6e3]"
                      : "text-[#586e75] hover:text-[#073642]"
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Mobile</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setExpandedCanvas((prev) => !prev)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                title={expandedCanvas ? "Tampilkan panel editor" : "Perbesar canvas"}
              >
                {expandedCanvas ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Canvas Helper Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dcd4be] bg-[#fdf6e3] px-4 py-2 text-[11px] text-[#586e75]">
            <span>
              Pratinjau HTML langsung (100% sama dengan halaman publik). Klik blok mana saja untuk mengeditnya.
            </span>
            <button
              type="button"
              onClick={() => {
                setExpandedCanvas(false);
                setActiveTab("ai");
              }}
              className="inline-flex items-center gap-1 font-semibold text-[#b54012] hover:underline"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Minta AI Ubah Desain
            </button>
          </div>

          {/* Live HTML Canvas Viewport */}
          <div className="bg-[#eee8d5]/60 p-3 sm:p-4 overflow-x-auto">
            <div
              className={`mx-auto rounded-lg border border-[#dcd4be] shadow-sm overflow-hidden transition-all ${
                previewViewport === "mobile"
                  ? "w-[390px] max-w-full"
                  : previewViewport === "tablet"
                    ? "w-[768px] max-w-full"
                    : "w-full"
              }`}
              style={{ maxHeight: "720px", overflowY: "auto" }}
            >
              <StorefrontRenderer
                store={publicStorePreview}
                products={publicProductsPreview}
                categories={previewCategories}
                config={cmsConfig}
                mode="preview"
                previewViewport={previewViewport}
                selectedSection={selectedSection}
                onSelectSection={handleSelectSectionFromCanvas}
              />
            </div>
          </div>
        </section>
      </div>

      {/* Published Version History & Rollback */}
      <section className="rounded-xl border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3">
          <History className="h-5 w-5 text-[#073642]" />
          <div>
            <h2 className="text-base font-semibold text-[#073642]">
              Riwayat Versi Publikasi
            </h2>
            <p className="text-xs text-[#586e75]">
              Setiap publikasi tersimpan sebagai snapshot terpisah agar Anda dapat mengembalikan tampilan sebelumnya kapan saja.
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
              const verPreset = readString(ver.theme_config, "theme_preset", "solarized");
              const verColor = readString(ver.theme_config, "primary_color", "#073642");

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
                        Tema {verPreset}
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
                    className="min-h-10 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5] shrink-0 self-start sm:self-center text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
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
            description="Setelah Anda menerbitkan toko web (baik langsung maupun lewat diskusi dengan Agen AI), riwayat versi toko akan tercatat di sini."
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
              Tampilan toko publik yang sedang tayang akan langsung diganti menggunakan konfigurasi Versi #{rollbackTarget?.version_number}.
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
