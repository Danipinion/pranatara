"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  Camera,
  Check,
  Copy,
  Edit3,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Tag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
import { AiSetupBanner } from "@/components/shared/AiSetupBanner";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  apiFetch,
  type ProductItem,
  type PromoChannel,
  type PromoScheduleItem,
} from "@/lib/api";

type StatusFilter =
  | "all"
  | "draft"
  | "pending_approval"
  | "approved_published"
  | "cancelled";

type ChannelFilter = "all" | PromoChannel;

interface PromoFormState {
  title: string;
  product_id: string;
  channel: PromoChannel;
  discount_pct: string;
  scheduled_date: string;
  scheduled_time: string;
  caption: string;
}

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "draft", label: "Draf" },
  { id: "pending_approval", label: "Menunggu Persetujuan" },
  { id: "approved_published", label: "Disetujui / Tayang" },
  { id: "cancelled", label: "Dibatalkan" },
];

const CHANNEL_FILTERS: { id: ChannelFilter; label: string }[] = [
  { id: "all", label: "Semua Kanal" },
  { id: "telegram", label: "Telegram" },
  { id: "whatsapp_draft", label: "Draf WhatsApp" },
  { id: "instagram_draft", label: "Draf Instagram" },
];

function formatRupiah(value: number): string {
  return `Rp${Math.round(value).toLocaleString("id-ID")}`;
}

function getJakartaDateParts(date: Date): { dateStr: string; timeStr: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return {
    dateStr: `${get("year")}-${get("month")}-${get("day")}`,
    timeStr: `${hour}:${get("minute")}`,
  };
}

function getDefaultScheduleParts(): { dateStr: string; timeStr: string } {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { dateStr } = getJakartaDateParts(tomorrow);
  return { dateStr, timeStr: "10:00" };
}

function formatDateGroupKey(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "unknown";
  return getJakartaDateParts(date).dateStr;
}

function formatDateGroupHeading(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "Jadwal Lainnya";
  return date.toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatTimeWib(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "-";
  const time = date.toLocaleTimeString("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${time} WIB`;
}

function getChannelMeta(channel: string) {
  if (channel === "whatsapp_draft") {
    return {
      label: "Draf WhatsApp",
      badgeClass: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      Icon: MessageCircle,
      isShareDraft: true,
    };
  }
  if (channel === "instagram_draft") {
    return {
      label: "Draf Instagram",
      badgeClass: "bg-[#b54012]/15 text-[#b54012] border-[#b54012]/30",
      Icon: Camera,
      isShareDraft: true,
    };
  }
  return {
    label: "Telegram",
    badgeClass: "bg-[#1b6e68]/15 text-[#1b6e68] border-[#1b6e68]/30",
    Icon: Send,
    isShareDraft: false,
  };
}

function getStatusMeta(status: string) {
  switch (status) {
    case "pending_approval":
      return {
        label: "Menunggu Persetujuan",
        badgeClass: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
      };
    case "approved":
      return {
        label: "Disetujui",
        badgeClass: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      };
    case "published":
      return {
        label: "Tayang",
        badgeClass: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      };
    case "cancelled":
      return {
        label: "Dibatalkan",
        badgeClass: "bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30",
      };
    default:
      return {
        label: "Draf",
        badgeClass: "bg-[#eee8d5] text-[#586e75] border-[#dcd4be]",
      };
  }
}

function buildEmptyForm(): PromoFormState {
  const { dateStr, timeStr } = getDefaultScheduleParts();
  return {
    title: "",
    product_id: "none",
    channel: "telegram",
    discount_pct: "10",
    scheduled_date: dateStr,
    scheduled_time: timeStr,
    caption: "",
  };
}

export default function PromosiPage() {
  const { store, aiConfigured } = useDashboard();
  const maxDiscountPct = store?.max_discount_pct ?? 30;

  const [promos, setPromos] = useState<PromoScheduleItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("all");

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<PromoScheduleItem | null>(null);
  const [form, setForm] = useState<PromoFormState>(buildEmptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittingForm, setSubmittingForm] = useState(false);

  // Per-item action states
  const [requestingApprovalId, setRequestingApprovalId] = useState<number | null>(null);
  const [recentlyRequestedApproval, setRecentlyRequestedApproval] = useState<{
    promoTitle: string;
    approvalId?: number | null;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [publishingDirectId, setPublishingDirectId] = useState<number | null>(null);

  // Delete confirmation dialog
  const [deletingTarget, setDeletingTarget] = useState<PromoScheduleItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!store) {
      setLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const [promoData, productData] = await Promise.all([
        apiFetch<PromoScheduleItem[]>("/api/v1/promos", {}, true),
        apiFetch<ProductItem[]>("/api/v1/products", {}, true).catch(() => [] as ProductItem[]),
      ]);
      setPromos(promoData);
      setProducts(productData.filter((p) => p.is_active));
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Gagal memuat kalender promosi toko."
      );
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const productsById = useMemo(() => {
    const map = new Map<number, ProductItem>();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  const filteredPromos = useMemo(() => {
    return promos
      .filter((item) => {
        if (statusFilter === "draft" && item.status !== "draft") return false;
        if (statusFilter === "pending_approval" && item.status !== "pending_approval") {
          return false;
        }
        if (
          statusFilter === "approved_published" &&
          item.status !== "approved" &&
          item.status !== "published"
        ) {
          return false;
        }
        if (statusFilter === "cancelled" && item.status !== "cancelled") return false;

        if (channelFilter !== "all" && item.channel !== channelFilter) return false;
        return true;
      })
      .sort(
        (a, b) =>
          new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
      );
  }, [promos, statusFilter, channelFilter]);

  const groupedPromos = useMemo(() => {
    const groups: { key: string; heading: string; items: PromoScheduleItem[] }[] = [];
    const groupMap = new Map<string, { key: string; heading: string; items: PromoScheduleItem[] }>();
    for (const item of filteredPromos) {
      const key = formatDateGroupKey(item.scheduled_at);
      let existing = groupMap.get(key);
      if (!existing) {
        existing = {
          key,
          heading: formatDateGroupHeading(item.scheduled_at),
          items: [],
        };
        groupMap.set(key, existing);
        groups.push(existing);
      }
      existing.items.push(item);
    }
    return groups;
  }, [filteredPromos]);

  const counts = useMemo(() => {
    let draft = 0;
    let pending = 0;
    let active = 0;
    for (const item of promos) {
      if (item.status === "draft") draft += 1;
      else if (item.status === "pending_approval") pending += 1;
      else if (item.status === "approved" || item.status === "published") active += 1;
    }
    return { total: promos.length, draft, pending, active };
  }, [promos]);

  const selectedProduct = useMemo(() => {
    if (!form.product_id || form.product_id === "none") return null;
    const id = Number.parseInt(form.product_id, 10);
    return Number.isNaN(id) ? null : productsById.get(id) ?? null;
  }, [form.product_id, productsById]);

  const openCreateModal = () => {
    setEditingPromo(null);
    setForm(buildEmptyForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (promo: PromoScheduleItem) => {
    const parsedDate = new Date(promo.scheduled_at);
    const { dateStr, timeStr } = Number.isNaN(parsedDate.getTime())
      ? getDefaultScheduleParts()
      : getJakartaDateParts(parsedDate);

    const normalizedChannel: PromoChannel =
      promo.channel === "whatsapp_draft" || promo.channel === "instagram_draft"
        ? promo.channel
        : "telegram";

    setEditingPromo(promo);
    setForm({
      title: promo.title,
      product_id: promo.product_id ? String(promo.product_id) : "none",
      channel: normalizedChannel,
      discount_pct: String(promo.discount_pct ?? 0),
      scheduled_date: dateStr,
      scheduled_time: timeStr,
      caption: promo.caption || "",
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const title = form.title.trim();
    if (title.length < 2) {
      setFormError("Judul promosi minimal 2 karakter.");
      return;
    }

    const discountPct = Number.parseInt(form.discount_pct || "0", 10);
    if (Number.isNaN(discountPct) || discountPct < 0) {
      setFormError("Persentase diskon tidak boleh negatif.");
      return;
    }
    if (discountPct > maxDiscountPct) {
      setFormError(
        `Diskon ${discountPct}% melebihi batas maksimal toko Anda (${maxDiscountPct}%). Ubah nilai diskon atau sesuaikan batas di Pengaturan Usaha.`
      );
      return;
    }

    if (!form.scheduled_date || !form.scheduled_time) {
      setFormError("Tanggal dan jam jadwal promosi wajib diisi.");
      return;
    }

    const scheduledIso = `${form.scheduled_date}T${form.scheduled_time}:00+07:00`;
    if (Number.isNaN(new Date(scheduledIso).getTime())) {
      setFormError("Format tanggal atau waktu jadwal tidak valid.");
      return;
    }

    const productId =
      form.product_id && form.product_id !== "none"
        ? Number.parseInt(form.product_id, 10)
        : null;

    const bodyPayload = {
      title,
      product_id: Number.isNaN(productId ?? NaN) ? null : productId,
      channel: form.channel,
      discount_pct: discountPct,
      scheduled_at: scheduledIso,
      caption: form.caption.trim() || null,
    };

    setSubmittingForm(true);
    try {
      if (editingPromo) {
        await apiFetch<PromoScheduleItem>(
          `/api/v1/promos/${editingPromo.id}`,
          {
            method: "PATCH",
            body: JSON.stringify(bodyPayload),
          },
          true
        );
        toast.success("Jadwal promosi berhasil diperbarui.");
      } else {
        await apiFetch<PromoScheduleItem>(
          "/api/v1/promos",
          {
            method: "POST",
            body: JSON.stringify(bodyPayload),
          },
          true
        );
        toast.success("Jadwal promosi berhasil disimpan sebagai draf.");
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal menyimpan jadwal promosi.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmittingForm(false);
    }
  };

  const handlePublishDirect = async (promo: PromoScheduleItem) => {
    if (publishingDirectId !== null || requestingApprovalId !== null) return;
    setPublishingDirectId(promo.id);
    try {
      const resp = await apiFetch<{
        promo: PromoScheduleItem;
        message: string;
        share_text?: string | null;
        wa_me_url?: string | null;
      }>(
        `/api/v1/promos/${promo.id}/publish`,
        { method: "POST" },
        true
      );
      toast.success(resp.message || `Promo "${promo.title}" berhasil diterbitkan.`);
      await loadData();
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Gagal menerbitkan promo secara langsung."
      );
    } finally {
      setPublishingDirectId(null);
    }
  };

  const handleRequestApproval = async (promo: PromoScheduleItem) => {
    if (requestingApprovalId !== null || publishingDirectId !== null) return;
    setRequestingApprovalId(promo.id);
    try {
      const resp = await apiFetch<{
        approval_id?: number;
        id?: number;
        promo?: PromoScheduleItem;
      }>(
        `/api/v1/promos/${promo.id}/request-approval`,
        { method: "POST" },
        true
      );
      const approvalId = resp?.approval_id ?? resp?.promo?.approval_id ?? null;
      setRecentlyRequestedApproval({
        promoTitle: promo.title,
        approvalId,
      });
      toast.success(
        "Draf promo dikirim ke ruang Agen AI untuk ditinjau dan didiskusikan sebelum tayang."
      );
      await loadData();
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Gagal mengirim promo ke Agen AI."
      );
    } finally {
      setRequestingApprovalId(null);
    }
  };

  const handleCopyCaption = async (promo: PromoScheduleItem) => {
    const product = promo.product_id ? productsById.get(promo.product_id) : null;
    const productName = promo.product_name || product?.name;
    const fallbackCaption = [
      promo.title,
      productName
        ? promo.discount_pct > 0
          ? `${productName} diskon ${promo.discount_pct}%!`
          : productName
        : null,
      store?.name ? `Pesan sekarang di ${store.name}.` : null,
    ]
      .filter(Boolean)
      .join("\n");

    const textToCopy = (promo.caption && promo.caption.trim()) || fallbackCaption;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedId(promo.id);
      toast.success("Teks promosi siap bagikan berhasil disalin.");
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === promo.id ? null : prev));
      }, 2000);
    } catch {
      toast.error("Tidak dapat menyalin teks otomatis. Salin secara manual dari pratinjau.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTarget || deleting) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/v1/promos/${deletingTarget.id}`, { method: "DELETE" }, true);
      toast.success(`Jadwal "${deletingTarget.title}" berhasil dihapus.`);
      setDeletingTarget(null);
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal menghapus jadwal promosi."
      );
    } finally {
      setDeleting(false);
    }
  };

  if (!store) {
    return (
      <Alert
        variant="info"
        title="Khusus Pemilik UMKM"
        description="Kalender promosi multi-kanal hanya tersedia untuk akun pemilik usaha."
      />
    );
  }

  const parsedDiscount = Number.parseInt(form.discount_pct || "0", 10);
  const previewPromoPrice =
    selectedProduct && !Number.isNaN(parsedDiscount) && parsedDiscount >= 0 && parsedDiscount <= 90
      ? Math.max(0, Math.round((selectedProduct.price * (100 - parsedDiscount)) / 100))
      : null;

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#dcd4be] pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#073642]">
            Kalender Promosi
          </h1>
          <p className="text-sm text-[#586e75]">
            Kelola jadwal promosi lintas kanal (Telegram, WhatsApp, dan Instagram). Anda dapat langsung menerbitkannya sendiri atau mendiskusikannya terlebih dahulu bersama Agen AI.
          </p>
        </div>

        <Button
          type="button"
          onClick={openCreateModal}
          className="min-h-11 px-5 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90 shrink-0 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4 mr-2" />
          Buat Jadwal Promo
        </Button>
      </header>

      {!aiConfigured && <AiSetupBanner />}

      {/* Post-approval submission callout with direct link to /dashboard/agen */}
      {recentlyRequestedApproval && (
        <div className="rounded-lg border border-[#1b6e68]/40 bg-[#1b6e68]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 text-sm text-[#073642]">
            <p className="font-semibold text-[#1b6e68]">
              Draf promo &ldquo;{recentlyRequestedApproval.promoTitle}&rdquo; siap didiskusikan di Agen AI
            </p>
            <p className="text-xs text-[#586e75]">
              Buka halaman Agen AI untuk meninjau, meminta revisi materi, atau langsung menyetujuinya.
            </p>
          </div>
          <Link
            href="/dashboard/agen"
            className="min-h-11 px-4 rounded-md bg-[#073642] text-[#fdf6e3] text-xs font-semibold hover:bg-[#073642]/90 inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <span>Buka Halaman Agen AI</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Compact Overview Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 space-y-1">
          <p className="text-xs text-[#586e75]">Total Jadwal</p>
          <p className="text-2xl font-semibold text-[#073642] tabular-nums">
            {counts.total}
          </p>
        </div>
        <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 space-y-1">
          <p className="text-xs text-[#586e75]">Draf Siap Diterbitkan</p>
          <p className="text-2xl font-semibold text-[#073642] tabular-nums">
            {counts.draft}
          </p>
        </div>
        <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 space-y-1">
          <p className="text-xs text-[#586e75]">Menunggu Persetujuan</p>
          <p className="text-2xl font-semibold text-[#856400] tabular-nums">
            {counts.pending}
          </p>
        </div>
        <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 space-y-1">
          <p className="text-xs text-[#586e75]">Disetujui / Tayang</p>
          <p className="text-2xl font-semibold text-[#596b00] tabular-nums">
            {counts.active}
          </p>
        </div>
      </section>

      {/* Filters Bar */}
      <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Status filter chips */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter status promosi">
            {STATUS_FILTERS.map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`min-h-11 px-3.5 rounded-md text-xs sm:text-sm font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] ${
                    active
                      ? "bg-[#073642] text-[#fdf6e3] border-[#073642]"
                      : "bg-[#fdf6e3] text-[#073642] border-[#dcd4be] hover:bg-[#eee8d5]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Channel select + refresh */}
          <div className="flex items-center gap-2 shrink-0">
            <Select
              value={channelFilter}
              onValueChange={(v) => setChannelFilter((v as ChannelFilter) || "all")}
            >
              <SelectTrigger className="w-48 h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be] text-xs sm:text-sm">
                <SelectValue>
                  {CHANNEL_FILTERS.find((opt) => opt.id === channelFilter)?.label || "Semua Kanal"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                {CHANNEL_FILTERS.map((opt) => (
                  <SelectItem key={opt.id} value={opt.id}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLoading(true);
                loadData();
              }}
              disabled={loading}
              aria-label="Muat ulang kalender promosi"
              className="min-h-11 px-3 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </section>

      {/* Main Content: Loading / Error / Empty / Timeline */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-3 animate-pulse"
            >
              <div className="h-4 w-44 rounded bg-[#eee8d5]" />
              <div className="h-5 w-2/3 rounded bg-[#eee8d5]" />
              <div className="h-14 w-full rounded bg-[#eee8d5]/70" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="space-y-3">
          <Alert
            variant="error"
            title="Gagal Memuat Kalender Promosi"
            description={loadError}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setLoading(true);
              loadData();
            }}
            className="min-h-11 px-5 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Coba Lagi
          </Button>
        </div>
      ) : promos.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3] py-12 px-6 text-center space-y-3">
          <CalendarClock className="h-9 w-9 text-[#b54012] mx-auto" />
          <h2 className="text-base font-semibold text-[#073642]">
            Belum ada jadwal promosi tersimpan
          </h2>
          <p className="text-sm text-[#586e75] max-w-md mx-auto">
            Susun rencana promo untuk Telegram, WhatsApp, atau Instagram. Anda bisa langsung menerbitkannya sendiri atau berdiskusi dulu dengan Agen AI.
          </p>
          <div className="pt-2">
            <Button
              type="button"
              onClick={openCreateModal}
              className="min-h-11 px-6 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90"
            >
              <Plus className="h-4 w-4 mr-2" />
              Buat Jadwal Promo Pertama
            </Button>
          </div>
        </div>
      ) : groupedPromos.length === 0 ? (
        <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-[#073642]">
            Tidak ada jadwal promosi yang cocok dengan filter
          </p>
          <p className="text-xs text-[#586e75]">
            Ubah pilihan status atau kanal untuk melihat jadwal promosi lainnya.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setStatusFilter("all");
              setChannelFilter("all");
            }}
            className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
          >
            Reset Filter
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedPromos.map((group) => (
            <section key={group.key} className="space-y-3">
              <div className="flex items-center gap-2.5">
                <CalendarClock className="h-4 w-4 text-[#b54012] shrink-0" />
                <h2 className="text-sm font-semibold text-[#073642] capitalize">
                  {group.heading}
                </h2>
                <span className="text-xs text-[#586e75]">
                  ({group.items.length} jadwal)
                </span>
              </div>

              <div className="space-y-3 border-l-2 border-[#dcd4be] pl-4 sm:pl-5 ml-2">
                {group.items.map((promo) => {
                  const channelMeta = getChannelMeta(promo.channel);
                  const ChannelIcon = channelMeta.Icon;
                  const statusMeta = getStatusMeta(promo.status);
                  const linkedProduct = promo.product_id
                    ? productsById.get(promo.product_id) ?? null
                    : null;
                  const productName = promo.product_name || linkedProduct?.name || null;
                  const canEdit =
                    promo.status === "draft" || promo.status === "cancelled";
                  const canRequestApproval = promo.status === "draft";
                  const isRequesting = requestingApprovalId === promo.id;
                  const isPublishingDirect = publishingDirectId === promo.id;

                  return (
                    <article
                      key={promo.id}
                      className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 sm:p-5 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold tabular-nums text-[#073642] bg-[#eee8d5] px-2.5 py-1 rounded-md">
                              {formatTimeWib(promo.scheduled_at)}
                            </span>
                            <Badge
                              variant="outline"
                              className={`rounded-md px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1.5 ${channelMeta.badgeClass}`}
                            >
                              <ChannelIcon className="h-3.5 w-3.5" />
                              {channelMeta.label}
                            </Badge>
                            {promo.discount_pct > 0 && (
                              <Badge
                                variant="outline"
                                className="rounded-md px-2.5 py-1 text-xs font-medium bg-[#b54012]/10 text-[#b54012] border-[#b54012]/30 inline-flex items-center gap-1"
                              >
                                <Tag className="h-3 w-3" />
                                Diskon {promo.discount_pct}%
                              </Badge>
                            )}
                          </div>

                          <h3 className="text-base font-semibold text-[#073642] leading-snug">
                            {promo.title}
                          </h3>

                          {productName && (
                            <p className="text-xs text-[#586e75]">
                              Produk terkait:{" "}
                              <span className="font-medium text-[#073642]">
                                {productName}
                              </span>
                              {linkedProduct && promo.discount_pct > 0 && (
                                <span className="ml-1.5 tabular-nums">
                                  ({formatRupiah(linkedProduct.price)} menjadi{" "}
                                  <span className="font-semibold text-[#b54012]">
                                    {formatRupiah(
                                      Math.round(
                                        (linkedProduct.price *
                                          (100 - promo.discount_pct)) /
                                          100
                                      )
                                    )}
                                  </span>
                                  )
                                </span>
                              )}
                            </p>
                          )}
                        </div>

                        <Badge
                          variant="outline"
                          className={`rounded-md px-2.5 py-1 text-xs font-medium self-start shrink-0 ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </Badge>
                      </div>

                      {promo.caption && (
                        <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3 text-xs sm:text-sm text-[#073642] whitespace-pre-line leading-relaxed">
                          {promo.caption}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#dcd4be]">
                        <div className="flex flex-wrap items-center gap-2">
                          {canRequestApproval && (
                            <>
                              <Button
                                type="button"
                                disabled={isPublishingDirect || isRequesting}
                                onClick={() => handlePublishDirect(promo)}
                                className="min-h-11 px-4 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90 text-xs sm:text-sm"
                              >
                                {isPublishingDirect ? (
                                  <>
                                    <Spinner
                                      size="sm"
                                      className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]"
                                    />
                                    Menerbitkan...
                                  </>
                                ) : (
                                  <>
                                    <Send className="h-4 w-4 mr-2" />
                                    Terbitkan Langsung
                                  </>
                                )}
                              </Button>

                              <Button
                                type="button"
                                variant="outline"
                                disabled={!aiConfigured || isRequesting || isPublishingDirect}
                                onClick={() => handleRequestApproval(promo)}
                                title={
                                  !aiConfigured
                                    ? "Atur kecerdasan AI terlebih dahulu di Pengaturan Usaha"
                                    : undefined
                                }
                                className="min-h-11 px-4 rounded-md border-[#073642]/30 bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] text-xs sm:text-sm"
                              >
                                {isRequesting ? (
                                  <>
                                    <Spinner size="sm" className="mr-2" />
                                    Mengirim...
                                  </>
                                ) : (
                                  <>
                                    <Sparkles className="h-4 w-4 mr-2 text-[#b54012]" />
                                    Diskusi dengan Agen
                                  </>
                                )}
                              </Button>
                            </>
                          )}

                          {promo.status === "pending_approval" && (
                            <Link
                              href="/dashboard/agen"
                              className="min-h-11 px-4 rounded-md border border-[#1b6e68]/40 bg-[#1b6e68]/10 text-[#1b6e68] hover:bg-[#1b6e68]/15 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5"
                            >
                              <span>Tinjau di Agen AI</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          )}

                          {(channelMeta.isShareDraft || Boolean(promo.caption)) && (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => handleCopyCaption(promo)}
                              className="min-h-11 px-3.5 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] text-xs sm:text-sm"
                            >
                              {copiedId === promo.id ? (
                                <>
                                  <Check className="h-4 w-4 mr-1.5 text-[#596b00]" />
                                  Tersalin
                                </>
                              ) : (
                                <>
                                  <Copy className="h-4 w-4 mr-1.5" />
                                  {channelMeta.isShareDraft
                                    ? "Salin Teks Siap Bagikan"
                                    : "Salin Caption"}
                                </>
                              )}
                            </Button>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {canEdit && (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => openEditModal(promo)}
                              className="min-h-11 px-3.5 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] text-xs sm:text-sm"
                            >
                              <Edit3 className="h-4 w-4 mr-1.5" />
                              Ubah
                            </Button>
                          )}

                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setDeletingTarget(promo)}
                            className="min-h-11 px-3.5 rounded-md border-[#be2523]/30 bg-[#fdf6e3] text-[#be2523] hover:bg-[#be2523]/10 text-xs sm:text-sm"
                          >
                            <Trash2 className="h-4 w-4 mr-1.5" />
                            Hapus
                          </Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Create / Edit Promo Schedule Modal */}
      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open && !submittingForm) setModalOpen(false);
        }}
      >
        <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#073642]">
              {editingPromo ? "Ubah Jadwal Promo" : "Buat Jadwal Promo"}
            </DialogTitle>
            <DialogDescription className="text-[#586e75]">
              Jadwal baru disimpan sebagai draf. Setelah tersimpan, Anda bisa langsung menerbitkannya sendiri atau mendiskusikannya dulu bersama Agen AI.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveSchedule} className="space-y-4">
            {formError && (
              <Alert variant="error" title="Periksa Data Jadwal" description={formError} />
            )}

            <div className="space-y-2">
              <Label htmlFor="promo-title">Judul Promosi</Label>
              <Input
                id="promo-title"
                required
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="Promo Akhir Pekan"
                className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Kanal Promosi</Label>
                <Select
                  value={form.channel}
                  onValueChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      channel: (v as PromoChannel) || "telegram",
                    }))
                  }
                >
                  <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                    <SelectValue>{getChannelMeta(form.channel).label}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                    <SelectItem value="telegram">Telegram</SelectItem>
                    <SelectItem value="whatsapp_draft">Draf WhatsApp</SelectItem>
                    <SelectItem value="instagram_draft">Draf Instagram</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="promo-discount">
                  Diskon % (Maks. {maxDiscountPct}%)
                </Label>
                <Input
                  id="promo-discount"
                  type="number"
                  min={0}
                  max={maxDiscountPct}
                  value={form.discount_pct}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, discount_pct: e.target.value }))
                  }
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Produk Terkait (Opsional)</Label>
              <Select
                value={form.product_id}
                onValueChange={(v) =>
                  setForm((p) => ({ ...p, product_id: v || "none" }))
                }
              >
                <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                  <SelectValue>
                    {selectedProduct
                      ? `${selectedProduct.name} (${formatRupiah(selectedProduct.price)})`
                      : "Tanpa produk tertentu (promo umum)"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                  <SelectItem value="none">Tanpa produk tertentu (promo umum)</SelectItem>
                  {products.map((product) => (
                    <SelectItem key={product.id} value={String(product.id)}>
                      {product.name} ({formatRupiah(product.price)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedProduct && previewPromoPrice !== null && (
                <p className="text-xs text-[#586e75] tabular-nums">
                  Harga normal {formatRupiah(selectedProduct.price)} menjadi{" "}
                  <span className="font-semibold text-[#b54012]">
                    {formatRupiah(previewPromoPrice)}
                  </span>
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="promo-date">Tanggal Tayang (WIB)</Label>
                <Input
                  id="promo-date"
                  type="date"
                  required
                  value={form.scheduled_date}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, scheduled_date: e.target.value }))
                  }
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="promo-time">Jam Tayang (WIB)</Label>
                <Input
                  id="promo-time"
                  type="time"
                  required
                  value={form.scheduled_time}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, scheduled_time: e.target.value }))
                  }
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="promo-caption">Teks / Caption Promosi</Label>
              <Textarea
                id="promo-caption"
                rows={4}
                value={form.caption}
                onChange={(e) => setForm((p) => ({ ...p, caption: e.target.value }))}
                placeholder="Tulis pesan promo yang akan dikirim atau dibagikan ke pembeli..."
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3 text-sm"
              />
            </div>

            <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be] pt-3">
              <Button
                type="button"
                variant="outline"
                disabled={submittingForm}
                onClick={() => setModalOpen(false)}
                className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={submittingForm}
                className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
              >
                {submittingForm ? (
                  <>
                    <Spinner
                      size="sm"
                      className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]"
                    />
                    Menyimpan...
                  </>
                ) : editingPromo ? (
                  "Simpan Perubahan"
                ) : (
                  "Simpan Jadwal"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deletingTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeletingTarget(null);
        }}
      >
        <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#073642]">
              Hapus Jadwal Promosi?
            </DialogTitle>
            <DialogDescription className="text-[#586e75]">
              Jadwal &ldquo;{deletingTarget?.title}&rdquo; akan dihapus permanen dari kalender promosi Anda. Tindakan ini tidak mengubah harga produk yang sudah aktif.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be]">
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeletingTarget(null)}
              className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="min-h-11 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90"
            >
              {deleting ? (
                <>
                  <Spinner
                    size="sm"
                    className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]"
                  />
                  Menghapus...
                </>
              ) : (
                "Ya, Hapus Jadwal"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
