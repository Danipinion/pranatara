"use client";

import {
  enableAndSubscribeWebPush,
  getWebPushStatus,
  sendTestWebPush,
  unsubscribeWebPush,
  type PushStatusSummary,
} from "@/lib/webPush";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Store,
  Trash2,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import {
  OperatingHoursDialog,
  normalizeOperatingSchedule,
} from "@/components/settings/OperatingHoursDialog";
import {
  SettingsSidebarLayout,
  type SettingsCategoryItem,
} from "@/components/settings/SettingsSidebarLayout";
import { AiProviderIntegrationCard } from "@/components/settings/AiProviderIntegrationCard";
import { QrisIntegrationCard } from "@/components/settings/QrisIntegrationCard";
import { TelegramConnectDialog } from "@/components/settings/TelegramConnectDialog";
import { Alert } from "@/components/ui/alert";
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
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  apiFetch,
  type IntegrationsState,
  type NotificationPrefs,
  type OperatingScheduleMap,
  type StoreProfile,
} from "@/lib/api";
import { fetchProvinces, fetchRegencies, type RegionItem } from "@/lib/regions";

export type StoreCategory = "profil" | "lokasi" | "agen" | "notifikasi" | "integrasi";

interface StoreSettingsTabProps {
  store: StoreProfile;
  activeCategory: StoreCategory;
  onCategoryChange: (category: StoreCategory) => void;
  onUpdated: () => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}

interface StoreFormState {
  name: string;
  sector: "kuliner" | "ritel" | "jasa";
  description: string;
  province: string;
  city: string;
  address: string;
  whatsapp_number: string;
  operating_hours: string;
  operating_schedule: OperatingScheduleMap;
  scale: "mikro" | "kecil" | "menengah";
  target_audience: string;
  promo_tone: "santai" | "profesional" | "promo_hemat";
  max_discount_pct: string;
  default_min_stock: string;
  ai_payment_methods: string[];
  ai_delivery_options: string[];
  ai_oos_behavior: "suggest_alternative" | "allow_preorder" | "notify_only";
  ai_return_policy: string;
  ai_extra_notes: string;
  notification_prefs: NotificationPrefs;
}

const SECTOR_OPTIONS: Array<{ value: "kuliner" | "ritel" | "jasa"; label: string }> = [
  { value: "kuliner", label: "Kuliner" },
  { value: "ritel", label: "Ritel / Toko" },
  { value: "jasa", label: "Jasa Lokal" },
];

const SCALE_OPTIONS: Array<{ value: "mikro" | "kecil" | "menengah"; label: string }> = [
  { value: "mikro", label: "Usaha Mikro" },
  { value: "kecil", label: "Usaha Kecil" },
  { value: "menengah", label: "Usaha Menengah" },
];

const PAYMENT_METHOD_OPTIONS = [
  "Tunai / COD",
  "QRIS",
  "Transfer Bank",
  "E-Wallet",
] as const;

const DELIVERY_OPTIONS = [
  "Ambil di Toko",
  "Antar Kurir Lokal",
  "Ojek Online",
  "Ekspedisi Reguler",
] as const;

const OOS_BEHAVIOR_OPTIONS: Array<{
  value: "suggest_alternative" | "allow_preorder" | "notify_only";
  label: string;
}> = [
  { value: "suggest_alternative", label: "Tawarkan produk lain yang tersedia" },
  { value: "allow_preorder", label: "Tawarkan pesan pre-order (PO)" },
  { value: "notify_only", label: "Informasikan stok sedang habis" },
];

const STORE_CATEGORIES: SettingsCategoryItem<StoreCategory>[] = [
  {
    id: "profil",
    label: "Profil Usaha",
    description: "Identitas & deskripsi toko",
    Icon: Store,
  },
  {
    id: "lokasi",
    label: "Lokasi & Kontak",
    description: "Alamat, jam buka, WhatsApp",
    Icon: MapPin,
  },
  {
    id: "agen",
    label: "Preferensi Agen AI",
    description: "Gaya bahasa & batas promo",
    Icon: SlidersHorizontal,
  },
  {
    id: "notifikasi",
    label: "Notifikasi",
    description: "Pemberitahuan ruang kerja",
    Icon: Bell,
  },
  {
    id: "integrasi",
    label: "Integrasi",
    description: "AI, QRIS, & Telegram",
    Icon: Send,
  },
];

const DEFAULT_NOTIFICATION_PREFS: Required<NotificationPrefs> = {
  new_approval: true,
  critical_stock: true,
  publish_failed: true,
  new_order: true,
  ai_quota_exhausted: true,
  qris_payment_paid: true,
  promo_sent: true,
  security_alert: true,
};

function buildInitialForm(store: StoreProfile): StoreFormState {
  const sector =
    store.sector === "kuliner" || store.sector === "ritel" || store.sector === "jasa"
      ? store.sector
      : "kuliner";
  const scale =
    store.scale === "mikro" || store.scale === "kecil" || store.scale === "menengah"
      ? store.scale
      : "mikro";
  const promoTone =
    store.promo_tone === "santai" ||
    store.promo_tone === "profesional" ||
    store.promo_tone === "promo_hemat"
      ? store.promo_tone
      : "santai";

  return {
    name: store.name || "",
    sector,
    description: store.description || "",
    province: store.province || "",
    city: store.city || "",
    address: store.address || "",
    whatsapp_number: store.whatsapp_number || "",
    operating_hours: store.operating_hours || "",
    operating_schedule: normalizeOperatingSchedule(
      store.operating_schedule,
      store.operating_hours
    ),
    scale,
    target_audience: store.target_audience || "",
    promo_tone: promoTone,
    max_discount_pct: String(store.max_discount_pct ?? 30),
    default_min_stock: String(store.default_min_stock ?? 5),
    ai_payment_methods: Array.isArray(store.ai_payment_methods) ? store.ai_payment_methods : [],
    ai_delivery_options: Array.isArray(store.ai_delivery_options) ? store.ai_delivery_options : [],
    ai_oos_behavior:
      store.ai_oos_behavior === "allow_preorder" || store.ai_oos_behavior === "notify_only"
        ? store.ai_oos_behavior
        : "suggest_alternative",
    ai_return_policy: store.ai_return_policy || "",
    ai_extra_notes: store.ai_extra_notes || "",
    notification_prefs: {
      new_approval:
        store.notification_prefs?.new_approval ?? DEFAULT_NOTIFICATION_PREFS.new_approval,
      critical_stock:
        store.notification_prefs?.critical_stock ?? DEFAULT_NOTIFICATION_PREFS.critical_stock,
      publish_failed:
        store.notification_prefs?.publish_failed ?? DEFAULT_NOTIFICATION_PREFS.publish_failed,
      new_order:
        store.notification_prefs?.new_order ?? DEFAULT_NOTIFICATION_PREFS.new_order,
      qris_payment_paid:
        store.notification_prefs?.qris_payment_paid ??
        DEFAULT_NOTIFICATION_PREFS.qris_payment_paid,
      ai_quota_exhausted:
        store.notification_prefs?.ai_quota_exhausted ??
        DEFAULT_NOTIFICATION_PREFS.ai_quota_exhausted,
      promo_sent:
        store.notification_prefs?.promo_sent ?? DEFAULT_NOTIFICATION_PREFS.promo_sent,
      security_alert:
        store.notification_prefs?.security_alert ?? DEFAULT_NOTIFICATION_PREFS.security_alert,
    },
  };
}

function formatDateTimeId(value: string | null | undefined): string {
  if (!value) return "Belum diverifikasi";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Belum diverifikasi";
  return `${date.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} WIB`;
}

function getStoreInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return "TK";
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function StoreSettingsTab({
  store,
  activeCategory,
  onCategoryChange,
  onUpdated,
  onDirtyChange,
}: StoreSettingsTabProps) {
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [deletingLogo, setDeletingLogo] = useState(false);
  const [hoursDialogOpen, setHoursDialogOpen] = useState(false);
  const [provinces, setProvinces] = useState<RegionItem[]>([]);
  const [cities, setCities] = useState<RegionItem[]>([]);
  const [selectedProvinceId, setSelectedProvinceId] = useState("");
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const initialForm = useMemo(() => buildInitialForm(store), [store]);
  const [form, setForm] = useState<StoreFormState>(initialForm);

  useEffect(() => {
    setForm(buildInitialForm(store));
  }, [store]);

  useEffect(() => {
    fetchProvinces().then(setProvinces);
  }, []);

  useEffect(() => {
    if (provinces.length === 0 || !form.province.trim()) {
      setSelectedProvinceId("");
      return;
    }
    const matched = provinces.find(
      (p) => p.name.toLowerCase() === form.province.trim().toLowerCase()
    );
    setSelectedProvinceId(matched?.id || "");
  }, [provinces, form.province]);

  useEffect(() => {
    if (!selectedProvinceId) {
      setCities([]);
      return;
    }
    fetchRegencies(selectedProvinceId).then(setCities);
  }, [selectedProvinceId]);

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initialForm),
    [form, initialForm]
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Telegram Integration state
  const [integrations, setIntegrations] = useState<IntegrationsState | null>(null);
  const [loadingIntegrations, setLoadingIntegrations] = useState(true);
  const [integrationsError, setIntegrationsError] = useState<string | null>(null);
  const [connectDialogOpen, setConnectDialogOpen] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [disconnectingTelegram, setDisconnectingTelegram] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushStatusSummary | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  const refreshPushStatus = useCallback(async () => {
    const summary = await getWebPushStatus();
    setPushStatus(summary);
  }, []);

  useEffect(() => {
    refreshPushStatus();
  }, [refreshPushStatus]);

  const loadIntegrations = useCallback(async () => {
    setIntegrationsError(null);
    try {
      const data = await apiFetch<IntegrationsState>("/api/v1/integrations", {}, true);
      setIntegrations(data);
    } catch (err) {
      setIntegrationsError(
        err instanceof Error ? err.message : "Gagal memuat status integrasi kanal."
      );
    } finally {
      setLoadingIntegrations(false);
    }
  }, []);

  useEffect(() => {
    loadIntegrations();
  }, [loadIntegrations]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const maxDiscount = Number.parseInt(form.max_discount_pct, 10);
    const defaultMinStock = Number.parseInt(form.default_min_stock, 10);

    if (form.name.trim().length < 2) {
      toast.error("Nama usaha minimal 2 karakter.");
      return;
    }
    if (form.description.trim().length > 500) {
      toast.error("Deskripsi usaha maksimal 500 karakter.");
      return;
    }
    if (Number.isNaN(maxDiscount) || maxDiscount < 0 || maxDiscount > 90) {
      toast.error("Batas maksimal diskon harus antara 0% sampai 90%.");
      return;
    }
    if (Number.isNaN(defaultMinStock) || defaultMinStock < 0) {
      toast.error("Stok minimum default tidak boleh negatif.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch(
        "/api/v1/stores/me",
        {
          method: "PATCH",
          body: JSON.stringify({
            name: form.name.trim(),
            sector: form.sector,
            description: form.description.trim() || null,
            province: form.province.trim() || null,
            city: form.city.trim() || null,
            address: form.address.trim() || null,
            whatsapp_number: form.whatsapp_number.trim() || null,
            operating_hours: form.operating_hours.trim() || null,
            operating_schedule: form.operating_schedule,
            scale: form.scale,
            target_audience: form.target_audience.trim() || null,
            promo_tone: form.promo_tone,
            max_discount_pct: maxDiscount,
            default_min_stock: defaultMinStock,
            ai_payment_methods: form.ai_payment_methods,
            ai_delivery_options: form.ai_delivery_options,
            ai_oos_behavior: form.ai_oos_behavior,
            ai_return_policy: form.ai_return_policy.trim() || null,
            ai_extra_notes: form.ai_extra_notes.trim() || null,
            notification_prefs: form.notification_prefs,
          }),
        },
        true
      );
      await onUpdated();
      toast.success("Perubahan pengaturan usaha berhasil disimpan.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan pengaturan.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setForm(initialForm);
    toast.info("Perubahan yang belum disimpan dibatalkan.");
  };

  const handleLogoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!allowed.has(file.type)) {
      toast.error("Format logo usaha harus JPG, PNG, atau WebP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ukuran logo usaha maksimal 5 MB.");
      return;
    }

    setUploadingLogo(true);
    try {
      const body = new FormData();
      body.append("file", file);
      await apiFetch<StoreProfile>(
        "/api/v1/stores/me/logo",
        { method: "POST", body },
        true
      );
      await onUpdated();
      toast.success("Logo usaha berhasil diperbarui.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengunggah logo usaha.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleDeleteLogo = async () => {
    if (!store.logo_url || deletingLogo) return;
    setDeletingLogo(true);
    try {
      await apiFetch<StoreProfile>("/api/v1/stores/me/logo", { method: "DELETE" }, true);
      await onUpdated();
      toast.success("Logo usaha berhasil dihapus.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus logo usaha.");
    } finally {
      setDeletingLogo(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTelegram(true);
    try {
      const resp = await apiFetch<{
        sent?: boolean;
        detail?: string;
        message?: string;
        message_id?: number | null;
      }>("/api/v1/integrations/telegram/test", { method: "POST" }, true);
      if (resp.sent === false) {
        toast.error(resp.detail || resp.message || "Tes koneksi Telegram gagal.");
      } else {
        const suffix = resp.message_id ? ` (ID Pesan: ${resp.message_id})` : "";
        toast.success(
          `${resp.detail || resp.message || "Pesan uji coba berhasil dikirim ke Telegram."}${suffix}`
        );
      }
      await loadIntegrations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tes koneksi Telegram gagal.");
    } finally {
      setTestingTelegram(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    setDisconnectingTelegram(true);
    try {
      await apiFetch("/api/v1/integrations/telegram", { method: "DELETE" }, true);
      setDisconnectDialogOpen(false);
      toast.success("Koneksi kanal Telegram telah diputuskan.");
      await loadIntegrations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memutuskan koneksi Telegram.");
    } finally {
      setDisconnectingTelegram(false);
    }
  };

  const telegram = integrations?.telegram;
  const qris = integrations?.qris;
  const selectedSectorLabel =
    SECTOR_OPTIONS.find((opt) => opt.value === form.sector)?.label ?? form.sector;
  const selectedScaleLabel =
    SCALE_OPTIONS.find((opt) => opt.value === form.scale)?.label ?? form.scale;

  return (
    <SettingsSidebarLayout
      ariaLabel="Kategori Pengaturan Usaha"
      items={STORE_CATEGORIES}
      activeId={activeCategory}
      onChange={onCategoryChange}
    >
      {activeCategory === "integrasi" ? (
        <div className="space-y-6">
          <AiProviderIntegrationCard
            ai={integrations?.ai}
            loading={loadingIntegrations}
            onRefresh={async () => {
              await loadIntegrations();
              await onUpdated();
            }}
          />

          <QrisIntegrationCard
            qris={qris}
            loading={loadingIntegrations}
            onRefresh={loadIntegrations}
            onStoreUpdated={onUpdated}
          />

          <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#dcd4be] pb-3">
              <div className="flex items-center gap-2.5">
                <Send className="h-5 w-5 text-[#1b6e68]" />
                <div>
                  <h2 className="text-base font-semibold text-[#073642]">
                    Koneksi Kanal Telegram
                  </h2>
                  <p className="text-xs text-[#586e75]">
                    Sambungkan bot dan channel Telegram untuk mengirim promosi setelah Anda menyetujuinya.
                  </p>
                </div>
              </div>

              {!loadingIntegrations && telegram && (
                <Badge
                  variant="outline"
                  className={`rounded-md px-2.5 py-1 text-xs font-medium self-start sm:self-center ${
                    telegram.connected
                      ? "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30"
                      : "bg-[#856400]/15 text-[#856400] border-[#856400]/30"
                  }`}
                >
                  {telegram.connected ? "Tersambung" : "Belum Tersambung"}
                </Badge>
              )}
            </div>

            {loadingIntegrations ? (
              <div className="py-6 flex items-center gap-3 text-sm text-[#586e75]">
                <Spinner size="sm" />
                Memuat status koneksi Telegram...
              </div>
            ) : integrationsError ? (
              <div className="space-y-3">
                <Alert
                  variant="error"
                  title="Gagal Memuat Status Telegram"
                  description={integrationsError}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setLoadingIntegrations(true);
                    loadIntegrations();
                  }}
                  className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
                >
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Coba Lagi
                </Button>
              </div>
            ) : telegram?.connected ? (
              <div className="rounded-lg border border-[#596b00]/30 bg-[#596b00]/10 p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 text-xs sm:text-sm text-[#073642]">
                    <p className="font-semibold text-[#596b00] inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" />
                      Channel Telegram Aktif
                    </p>
                    <p>
                      <span className="text-[#586e75]">Channel: </span>
                      <span className="font-medium">
                        {telegram.channel_label || "Channel Promosi"}
                      </span>
                      {" | "}
                      <span className="text-[#586e75]">ID: </span>
                      <span className="font-mono font-medium">
                        {telegram.channel_id || "-"}
                      </span>
                    </p>
                    <p className="text-xs text-[#586e75]">
                      Verifikasi terakhir: {formatDateTimeId(telegram.last_verified_at)}.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={testingTelegram}
                      onClick={handleTestTelegram}
                      className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
                    >
                      {testingTelegram ? (
                        <>
                          <Spinner size="sm" className="mr-2" />
                          Mengirim tes...
                        </>
                      ) : (
                        <>
                          <Send className="h-4 w-4 mr-2" />
                          Tes Koneksi
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setConnectDialogOpen(true)}
                      className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
                    >
                      Ganti Channel
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setDisconnectDialogOpen(true)}
                      className="min-h-11 px-4 rounded-md border-[#be2523]/40 bg-[#fefbf3] text-[#be2523] hover:bg-[#be2523]/10"
                    >
                      <Unlink className="h-4 w-4 mr-2" />
                      Putuskan
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3]/70 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#073642]">
                    Belum ada channel Telegram terhubung
                  </p>
                  <p className="text-xs text-[#586e75] max-w-xl">
                    Hubungkan channel Telegram toko agar materi promosi yang sudah Anda setujui bisa langsung diposting otomatis. Prosesnya dipandu langkah demi langkah dan bisa mendeteksi channel secara otomatis.
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={() => setConnectDialogOpen(true)}
                  className="min-h-11 px-5 rounded-md bg-[#1b6e68] text-[#fdf6e3] hover:bg-[#1b6e68]/90 shrink-0"
                >
                  <Send className="h-4 w-4 mr-2" />
                  Sambungkan Telegram
                </Button>
              </div>
            )}
          </section>

          <TelegramConnectDialog
            open={connectDialogOpen}
            onOpenChange={setConnectDialogOpen}
            initialChannelId={telegram?.channel_id}
            initialChannelLabel={telegram?.channel_label}
            isUpdating={Boolean(telegram?.connected)}
            onConnected={loadIntegrations}
          />

          {/* Disconnect Telegram Confirmation Dialog */}
          <Dialog
            open={disconnectDialogOpen}
            onOpenChange={(open) => {
              if (!open && !disconnectingTelegram) setDisconnectDialogOpen(false);
            }}
          >
            <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="text-[#073642]">
                  Putuskan Koneksi Telegram?
                </DialogTitle>
                <DialogDescription className="text-[#586e75]">
                  Token bot tersimpan akan dihapus dan agen tidak lagi dapat mengirim pesan promosi ke channel Telegram sampai Anda menyambungkannya kembali.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be]">
                <Button
                  type="button"
                  variant="outline"
                  disabled={disconnectingTelegram}
                  onClick={() => setDisconnectDialogOpen(false)}
                  className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  disabled={disconnectingTelegram}
                  onClick={handleConfirmDisconnect}
                  className="min-h-11 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90"
                >
                  {disconnectingTelegram ? (
                    <>
                      <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                      Memutuskan...
                    </>
                  ) : (
                    "Ya, Putuskan Koneksi"
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      ) : (
        <div className="space-y-6">
          {activeCategory === "profil" && (
            <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="h-16 w-16 rounded-lg border border-[#dcd4be] bg-[#073642] text-[#fdf6e3] overflow-hidden flex items-center justify-center font-semibold text-lg shrink-0">
                    {store.logo_url ? (
                      <img
                        src={store.logo_url}
                        alt={store.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span>{getStoreInitials(store.name)}</span>
                    )}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-[#073642] truncate">
                        {store.name}
                      </h2>
                      <Badge
                        variant="outline"
                        className="rounded-md bg-[#eee8d5] text-[#073642] border-[#dcd4be] text-xs"
                      >
                        {selectedSectorLabel}
                      </Badge>
                      <Badge
                        variant="outline"
                        className="rounded-md bg-[#eee8d5] text-[#586e75] border-[#dcd4be] text-xs"
                      >
                        {selectedScaleLabel}
                      </Badge>
                    </div>
                    <p className="text-xs text-[#586e75] truncate">
                      Alamat toko web: /toko/{store.slug}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handleLogoSelected}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={uploadingLogo || deletingLogo}
                      onClick={() => logoInputRef.current?.click()}
                      className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                    >
                      {uploadingLogo ? (
                        <>
                          <Spinner size="sm" className="mr-2" />
                          Mengunggah...
                        </>
                      ) : (
                        <>
                          <Camera className="h-4 w-4 mr-2" />
                          {store.logo_url ? "Ubah Logo" : "Unggah Logo"}
                        </>
                      )}
                    </Button>

                    {store.logo_url && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={uploadingLogo || deletingLogo}
                        onClick={handleDeleteLogo}
                        className="min-h-11 px-3.5 rounded-md border-[#be2523]/40 bg-[#fdf6e3] text-[#be2523] hover:bg-[#be2523]/10"
                      >
                        {deletingLogo ? (
                          <Spinner size="sm" />
                        ) : (
                          <>
                            <Trash2 className="h-4 w-4 mr-1.5" />
                            Hapus Logo
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#586e75]">
                    Logo toko (JPG, PNG, atau WebP, maks. 5 MB).
                  </p>
                </div>
              </div>
            </section>
          )}

          <form onSubmit={handleSave} className="space-y-6">
          {activeCategory === "profil" && (
            <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3">
                <Store className="h-5 w-5 text-[#b54012]" />
                <div>
                  <h2 className="text-base font-semibold text-[#073642]">Profil Usaha</h2>
                  <p className="text-xs text-[#586e75]">
                    Identitas dasar yang tampil di toko web dan dipahami oleh agen AI.
                  </p>
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="set-name">Nama Usaha</Label>
                  <Input
                    id="set-name"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Nama usaha Anda"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                  />
                </div>

                <div className="space-y-2">
                  <Label>Sektor Usaha</Label>
                  <Select
                    value={form.sector}
                    onValueChange={(v) =>
                      setForm((p) => ({
                        ...p,
                        sector: (v as "kuliner" | "ritel" | "jasa") || "kuliner",
                      }))
                    }
                  >
                    <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                      <SelectValue>{selectedSectorLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                      {SECTOR_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Skala Usaha</Label>
                  <Select
                    value={form.scale}
                    onValueChange={(v) =>
                      setForm((p) => ({
                        ...p,
                        scale: (v as "mikro" | "kecil" | "menengah") || "mikro",
                      }))
                    }
                  >
                    <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                      <SelectValue>{selectedScaleLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                      {SCALE_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="set-aud">Target Pembeli</Label>
                  <Input
                    id="set-aud"
                    value={form.target_audience}
                    onChange={(e) => setForm((p) => ({ ...p, target_audience: e.target.value }))}
                    placeholder="Segmen pembeli utama"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="set-desc">Deskripsi Usaha</Label>
                <div className="relative">
                  <Textarea
                    id="set-desc"
                    rows={3}
                    maxLength={500}
                    value={form.description}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        description: e.target.value.slice(0, 500),
                      }))
                    }
                    placeholder="Deskripsi singkat usaha"
                    className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3 pb-7 resize-none"
                  />
                  <span
                    className={`pointer-events-none absolute bottom-2 right-3 text-[11px] tabular-nums ${
                      form.description.length >= 500
                        ? "font-medium text-[#be2523]"
                        : form.description.length >= 450
                          ? "font-medium text-[#856400]"
                          : "text-[#586e75]"
                    }`}
                  >
                    {form.description.length}/500
                  </span>
                </div>
              </div>
            </section>
          )}

          {activeCategory === "lokasi" && (
            <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3">
                <MapPin className="h-5 w-5 text-[#1b6e68]" />
                <div>
                  <h2 className="text-base font-semibold text-[#073642]">Lokasi & Kontak</h2>
                  <p className="text-xs text-[#586e75]">
                    Informasi lokasi, nomor pemesanan, dan jam operasional toko.
                  </p>
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-2 min-w-0">
                  <Label htmlFor="set-prov">Provinsi</Label>
                  {provinces.length > 0 ? (
                    <Select
                      value={form.province}
                      onValueChange={(provName) => {
                        const val = provName ?? "";
                        const found = provinces.find((p) => p.name === val);
                        setSelectedProvinceId(found?.id || "");
                        setForm((p) => ({ ...p, province: val, city: "" }));
                      }}
                    >
                      <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                        <SelectValue>{form.province || "Pilih provinsi"}</SelectValue>
                      </SelectTrigger>
                      <SelectContent className="max-h-64 bg-[#fefbf3] border-[#dcd4be]">
                        {provinces.map((p) => (
                          <SelectItem key={p.id} value={p.name}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="set-prov"
                      value={form.province}
                      onChange={(e) => setForm((p) => ({ ...p, province: e.target.value }))}
                      placeholder="Nama provinsi"
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                  )}
                </div>

                <div className="space-y-2 min-w-0">
                  <Label htmlFor="set-city">Kota / Kabupaten</Label>
                  {provinces.length > 0 ? (
                    <Select
                      value={form.city}
                      disabled={!selectedProvinceId || cities.length === 0}
                      onValueChange={(val) =>
                        setForm((p) => ({ ...p, city: val ?? "" }))
                      }
                    >
                      <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                        <SelectValue>
                          {form.city ||
                            (selectedProvinceId
                              ? "Pilih kota / kabupaten"
                              : "Pilih provinsi dulu")}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent className="max-h-64 bg-[#fefbf3] border-[#dcd4be]">
                        {cities.map((c) => (
                          <SelectItem key={c.id} value={c.name}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="set-city"
                      value={form.city}
                      onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                      placeholder="Nama kota atau kabupaten"
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="set-wa">Nomor WhatsApp</Label>
                  <Input
                    id="set-wa"
                    type="tel"
                    value={form.whatsapp_number}
                    onChange={(e) => setForm((p) => ({ ...p, whatsapp_number: e.target.value }))}
                    placeholder="08xxxxxxxxxx"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                  />
                </div>

                <div className="space-y-2">
                  <Label>Jam Operasional</Label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0 min-h-11 px-3 py-2 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-sm text-[#073642] flex items-center">
                      <span className={form.operating_hours ? "truncate" : "text-[#586e75]"}>
                        {form.operating_hours || "Belum diatur"}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setHoursDialogOpen(true)}
                      className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5] shrink-0"
                    >
                      <Clock className="h-4 w-4 mr-2" />
                      Atur
                    </Button>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="set-addr">Alamat Lengkap</Label>
                <Textarea
                  id="set-addr"
                  rows={3}
                  value={form.address}
                  onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                  placeholder="Alamat lengkap usaha"
                  className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
                />
              </div>
            </section>
          )}

          {activeCategory === "agen" && (
            <div className="space-y-6">
              <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
                <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3">
                  <SlidersHorizontal className="h-5 w-5 text-[#596b00]" />
                  <div>
                    <h2 className="text-base font-semibold text-[#073642]">Preferensi Agen AI</h2>
                    <p className="text-xs text-[#586e75]">
                      Atur gaya bahasa dan batas aman agar usulan agen sesuai aturan usaha Anda.
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <Label>Gaya Bahasa Promosi</Label>
                  <RadioGroup
                    name="settings-promo-tone"
                    value={form.promo_tone}
                    onValueChange={(v) =>
                      setForm((p) => ({
                        ...p,
                        promo_tone: v as "santai" | "profesional" | "promo_hemat",
                      }))
                    }
                    options={[
                      { value: "santai", label: "Santai dan Akrab" },
                      { value: "profesional", label: "Profesional dan Informatif" },
                      { value: "promo_hemat", label: "Fokus Diskon dan Hemat" },
                    ]}
                  />
                </div>

                <div className="grid gap-5 sm:grid-cols-2 pt-2">
                  <div className="space-y-2">
                    <Label htmlFor="set-max-discount">Batas Maksimal Diskon (%)</Label>
                    <Input
                      id="set-max-discount"
                      type="number"
                      min={0}
                      max={90}
                      value={form.max_discount_pct}
                      onChange={(e) => setForm((p) => ({ ...p, max_discount_pct: e.target.value }))}
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                    <p className="text-xs text-[#586e75]">
                      Agen tidak akan mengusulkan potongan harga melebihi batas ini.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="set-min-stock">Stok Minimum Default (pcs)</Label>
                    <Input
                      id="set-min-stock"
                      type="number"
                      min={0}
                      value={form.default_min_stock}
                      onChange={(e) => setForm((p) => ({ ...p, default_min_stock: e.target.value }))}
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                    <p className="text-xs text-[#586e75]">
                      Dipakai sebagai acuan awal peringatan stok menipis untuk produk baru.
                    </p>
                  </div>
                </div>
              </section>

              <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
                <div className="border-b border-[#dcd4be] pb-3">
                  <h3 className="text-base font-semibold text-[#073642]">
                    Panduan Layanan & Tanya Jawab Pembeli
                  </h3>
                  <p className="text-xs text-[#586e75]">
                    Dipakai agen untuk menjawab pertanyaan pembeli di toko serta melengkapi materi promosi.
                  </p>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Metode Pembayaran Diterima</Label>
                    <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3]/60 px-4 py-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                      {PAYMENT_METHOD_OPTIONS.map((method) => {
                        const checked = form.ai_payment_methods.includes(method);
                        return (
                          <Checkbox
                            key={method}
                            id={`ai-pay-${method}`}
                            checked={checked}
                            onCheckedChange={(next) =>
                              setForm((p) => ({
                                ...p,
                                ai_payment_methods: next
                                  ? [...p.ai_payment_methods, method]
                                  : p.ai_payment_methods.filter((item) => item !== method),
                              }))
                            }
                            label={method}
                            className="flex w-full items-center"
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Layanan Pengiriman / Pengambilan</Label>
                    <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3]/60 px-4 py-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                      {DELIVERY_OPTIONS.map((option) => {
                        const checked = form.ai_delivery_options.includes(option);
                        return (
                          <Checkbox
                            key={option}
                            id={`ai-del-${option}`}
                            checked={checked}
                            onCheckedChange={(next) =>
                              setForm((p) => ({
                                ...p,
                                ai_delivery_options: next
                                  ? [...p.ai_delivery_options, option]
                                  : p.ai_delivery_options.filter((item) => item !== option),
                              }))
                            }
                            label={option}
                            className="flex w-full items-center"
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Jika Produk yang Ditanya Pembeli Habis</Label>
                    <Select
                      value={form.ai_oos_behavior}
                      onValueChange={(v) =>
                        setForm((p) => ({
                          ...p,
                          ai_oos_behavior:
                            (v as "suggest_alternative" | "allow_preorder" | "notify_only") ||
                            "suggest_alternative",
                        }))
                      }
                    >
                      <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                        <SelectValue>
                          {OOS_BEHAVIOR_OPTIONS.find((opt) => opt.value === form.ai_oos_behavior)
                            ?.label ?? form.ai_oos_behavior}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                        {OOS_BEHAVIOR_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="set-ai-return">Kebijakan Penukaran / Garansi</Label>
                    <Input
                      id="set-ai-return"
                      maxLength={200}
                      value={form.ai_return_policy}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          ai_return_policy: e.target.value.slice(0, 200),
                        }))
                      }
                      placeholder="Kebijakan penukaran atau garansi"
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="set-ai-notes">Instruksi & Catatan Khusus untuk Agen</Label>
                  <div className="relative">
                    <Textarea
                      id="set-ai-notes"
                      rows={3}
                      maxLength={500}
                      value={form.ai_extra_notes}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          ai_extra_notes: e.target.value.slice(0, 500),
                        }))
                      }
                      placeholder="Info halal, minimal pesan, pantangan promo, atau catatan penting lain"
                      className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3 pb-7 resize-none"
                    />
                    <span
                      className={`pointer-events-none absolute bottom-2 right-3 text-[11px] tabular-nums ${
                        form.ai_extra_notes.length >= 500
                          ? "font-medium text-[#be2523]"
                          : form.ai_extra_notes.length >= 450
                            ? "font-medium text-[#856400]"
                            : "text-[#586e75]"
                      }`}
                    >
                      {form.ai_extra_notes.length}/500
                    </span>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeCategory === "notifikasi" && (
            <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3">
                <Bell className="h-5 w-5 text-[#856400]" />
                <div>
                  <h2 className="text-base font-semibold text-[#073642]">
                    Preferensi Notifikasi
                  </h2>
                  <p className="text-xs text-[#586e75]">
                    Atur izin notifikasi langsung di perangkat ini dan pilih peristiwa toko yang perlu diberitahukan.
                  </p>
                </div>
              </div>

              {/* Status & Uji Notifikasi Browser (VAPID Web Push) */}
              <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs sm:text-sm font-semibold text-[#073642]">
                      Notifikasi Langsung Perangkat Ini
                    </p>
                    <Badge
                      variant="outline"
                      className={`text-[11px] ${
                        pushStatus?.subscribed
                          ? "border-[#5d7715]/40 bg-[#5d7715]/10 text-[#5d7715]"
                          : pushStatus?.permission === "denied"
                            ? "border-[#be2523]/40 bg-[#be2523]/10 text-[#be2523]"
                            : "border-[#dcd4be] bg-[#eee8d5] text-[#586e75]"
                      }`}
                    >
                      {!pushStatus?.supported
                        ? "Browser Tidak Mendukung"
                        : pushStatus.subscribed
                          ? "Aktif"
                          : pushStatus.permission === "denied"
                            ? "Diblokir Browser"
                            : "Belum Diaktifkan"}
                    </Badge>
                  </div>
                  <p className="text-xs text-[#586e75]">
                    {pushStatus?.permission === "denied"
                      ? "Izin notifikasi sedang diblokir di pengaturan situs browser. Ubah ke Izinkan lewat ikon pengaturan di sebelah alamat web."
                      : pushStatus?.subscribed
                        ? "Perangkat ini siap menerima notifikasi real-time meski tab sedang ditutup."
                        : "Aktifkan izin agar pemberitahuan penting langsung muncul di layar perangkat Anda."}
                  </p>
                </div>

                {pushStatus?.supported && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!pushStatus.subscribed ? (
                      <Button
                        type="button"
                        disabled={pushBusy || pushStatus.permission === "denied"}
                        onClick={async () => {
                          setPushBusy(true);
                          try {
                            const res = await enableAndSubscribeWebPush();
                            if (res.ok) {
                              toast.success(res.message);
                            } else {
                              toast.info(res.message);
                            }
                            await refreshPushStatus();
                          } catch (err) {
                            toast.error(
                              err instanceof Error
                                ? err.message
                                : "Gagal mengaktifkan notifikasi."
                            );
                          } finally {
                            setPushBusy(false);
                          }
                        }}
                        className="min-h-10 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90 text-xs"
                      >
                        {pushBusy ? "Mengaktifkan..." : "Aktifkan Notifikasi"}
                      </Button>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={pushBusy}
                          onClick={async () => {
                            setPushBusy(true);
                            try {
                              const res = await sendTestWebPush();
                              toast.success(res.message);
                            } catch (err) {
                              toast.error(
                                err instanceof Error
                                  ? err.message
                                  : "Gagal mengirim notifikasi uji coba."
                              );
                            } finally {
                              setPushBusy(false);
                            }
                          }}
                          className="min-h-10 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5] text-xs"
                        >
                          Tes Kirim Notifikasi
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={pushBusy}
                          onClick={async () => {
                            setPushBusy(true);
                            try {
                              await unsubscribeWebPush();
                              toast.info("Notifikasi langsung untuk perangkat ini dimatikan.");
                              await refreshPushStatus();
                            } catch {
                              toast.error("Gagal mematikan notifikasi perangkat.");
                            } finally {
                              setPushBusy(false);
                            }
                          }}
                          className="min-h-10 text-xs text-[#be2523] hover:bg-[#be2523]/10"
                        >
                          Matikan
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 sm:gap-x-6 sm:gap-y-4">
                <Checkbox
                  id="notif-new-approval"
                  checked={form.notification_prefs.new_approval}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({
                      ...p,
                      notification_prefs: {
                        ...p.notification_prefs,
                        new_approval: checked,
                      },
                    }))
                  }
                  label="Usulan persetujuan agen baru"
                  description="Ingatkan saat agen menyiapkan usulan promo, restok, atau publikasi yang menunggu keputusan."
                />

                <Checkbox
                  id="notif-critical-stock"
                  checked={form.notification_prefs.critical_stock}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({
                      ...p,
                      notification_prefs: {
                        ...p.notification_prefs,
                        critical_stock: checked,
                      },
                    }))
                  }
                  label="Peringatan stok kritis"
                  description="Ingatkan saat stok produk habis (0) atau turun di bawah batas minimum."
                />

                <Checkbox
                  id="notif-publish-failed"
                  checked={form.notification_prefs.publish_failed}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({
                      ...p,
                      notification_prefs: {
                        ...p.notification_prefs,
                        publish_failed: checked,
                      },
                    }))
                  }
                  label="Kegagalan publikasi toko atau promo"
                  description="Ingatkan segera bila penerbitan toko web atau pengiriman promo gagal dieksekusi."
                />

                <Checkbox
                  id="notif-new-order"
                  checked={form.notification_prefs.new_order}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({
                      ...p,
                      notification_prefs: {
                        ...p.notification_prefs,
                        new_order: checked,
                      },
                    }))
                  }
                  label="Pesanan / transaksi baru tercatat"
                  description="Ingatkan ketika transaksi kasir offline atau pesanan online baru berhasil dicatat."
                />

                <Checkbox
                  id="notif-qris-paid"
                  checked={Boolean(form.notification_prefs.qris_payment_paid)}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({
                      ...p,
                      notification_prefs: {
                        ...p.notification_prefs,
                        qris_payment_paid: checked,
                      },
                    }))
                  }
                  label="Pembayaran QRIS berhasil diterima"
                  description="Ingatkan langsung saat pembayaran QRIS dari pembeli otomatis terverifikasi lunas."
                />

                <Checkbox
                  id="notif-ai-quota"
                  checked={Boolean(form.notification_prefs.ai_quota_exhausted)}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({
                      ...p,
                      notification_prefs: {
                        ...p.notification_prefs,
                        ai_quota_exhausted: checked,
                      },
                    }))
                  }
                  label="Kuota AI platform habis"
                  description="Ingatkan saat kuota uji coba harian AI platform (10/10) habis agar bisa beralih ke AI pribadi."
                />

                <Checkbox
                  id="notif-promo-sent"
                  checked={Boolean(form.notification_prefs.promo_sent)}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({
                      ...p,
                      notification_prefs: {
                        ...p.notification_prefs,
                        promo_sent: checked,
                      },
                    }))
                  }
                  label="Pengiriman promo Telegram berhasil"
                  description="Konfirmasi langsung saat promo yang disetujui telah selesai terkirim ke channel Telegram."
                />

                <Checkbox
                  id="notif-security-alert"
                  checked={Boolean(form.notification_prefs.security_alert)}
                  onCheckedChange={(checked) =>
                    setForm((p) => ({
                      ...p,
                      notification_prefs: {
                        ...p.notification_prefs,
                        security_alert: checked,
                      },
                    }))
                  }
                  label="Keamanan akun & login perangkat baru"
                  description="Ingatkan bila akun masuk dari perangkat/IP berbeda atau ada percobaan masuk gagal berulang."
                />
              </div>
            </section>
          )}

          {/* Save / Cancel Bar */}
          <div className="rounded-lg border border-[#dcd4be] bg-[#eee8d5]/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-[#073642]">
              {isDirty
                ? "Anda memiliki perubahan pengaturan yang belum disimpan."
                : "Semua pengaturan usaha sudah tersimpan."}
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={!isDirty || saving}
                onClick={handleReset}
                className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
              >
                <RotateCcw className="h-4 w-4 mr-2" />
                Batal
              </Button>
              <Button
                type="submit"
                disabled={!isDirty || saving}
                className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
              >
                {saving ? (
                  <>
                    <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4 mr-2" />
                    Simpan Perubahan
                  </>
                )}
              </Button>
            </div>
          </div>
          </form>

          <OperatingHoursDialog
            open={hoursDialogOpen}
            onOpenChange={setHoursDialogOpen}
            schedule={form.operating_schedule}
            onApply={(nextSchedule, summaryText) =>
              setForm((p) => ({
                ...p,
                operating_schedule: nextSchedule,
                operating_hours: summaryText,
              }))
            }
          />
        </div>
      )}
    </SettingsSidebarLayout>
  );
}
