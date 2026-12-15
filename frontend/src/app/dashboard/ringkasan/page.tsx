"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  ExternalLink,
  HardDrive,
  Info,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  ShoppingBag,
  Store,
  TrendingUp,
  Upload,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useDashboard } from "@/components/providers/DashboardContext";
import { AiSetupBanner } from "@/components/shared/AiSetupBanner";
import { ChannelMetricCard, SparklineMetricCard } from "@/components/shared/MetricCards";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch, type DashboardSummary, type SalesTrendPoint } from "@/lib/api";

function formatRupiah(value: number): string {
  return `Rp${Math.round(value).toLocaleString("id-ID")}`;
}

function formatCompactRupiah(value: number): string {
  if (value >= 1_000_000) {
    const jt = value / 1_000_000;
    return `Rp${jt % 1 === 0 ? jt.toFixed(0) : jt.toFixed(1)}jt`;
  }
  if (value >= 1_000) {
    return `Rp${Math.round(value / 1_000)}rb`;
  }
  return `Rp${value}`;
}

function CompactSalesTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SalesTrendPoint }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  return (
    <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] px-2.5 py-1.5 shadow-sm text-xs space-y-0.5">
      <p className="font-semibold text-[#073642]">{point.label || label}</p>
      <p className="text-[#1b6e68] font-medium tabular-nums">
        Omzet Kotor: {formatRupiah(point.gross_revenue)}
      </p>
      <p className="text-[#586e75] tabular-nums">{point.orders_count} pesanan</p>
    </div>
  );
}

function formatDateTimeWIB(iso?: string | null): string {
  if (!iso) return "Belum pernah";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Waktu tidak valid";
  return `${new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)} WIB`;
}

function getStoreStatusMeta(status: string, isPublished: boolean) {
  if (status === "published" || isPublished) {
    return {
      label: "Toko Aktif",
      shortLabel: "Aktif",
      badgeClass: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      score: 100,
    };
  }
  if (status === "ready_for_review") {
    return {
      label: "Perlu Ditinjau",
      shortLabel: "Tinjau",
      badgeClass: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
      score: 75,
    };
  }
  return {
    label: "Draf",
    shortLabel: "Draf",
    badgeClass: "bg-[#eee8d5] text-[#586e75] border-[#dcd4be]",
    score: 40,
  };
}

function formatEventLabel(eventType: string): string {
  const map: Record<string, string> = {
    product_created: "Produk Ditambahkan",
    product_updated: "Produk Diperbarui",
    product_archived: "Produk Diarsipkan",
    product_deleted: "Produk Dihapus",
    stock_adjusted: "Mutasi Stok",
    product_imported: "Impor Katalog",
    products_imported: "Impor Katalog",
    store_created: "Toko Dibuat",
    store_updated: "Profil Usaha Diubah",
    storefront_draft_saved: "Draf Toko Disimpan",
    storefront_updated: "Draf Toko Diubah",
    storefront_publish_proposed: "Publikasi Toko Diajukan",
    storefront_published: "Toko Dipublikasikan",
    storefront_rolled_back: "Versi Toko Dikembalikan",
    storefront_rollback: "Versi Toko Dikembalikan",
    integration_connected: "Telegram Terhubung",
    integration_tested: "Tes Telegram Berhasil",
    integration_test_failed: "Tes Telegram Gagal",
    integration_disconnected: "Telegram Diputus",
    telegram_connected: "Telegram Terhubung",
    telegram_disconnected: "Telegram Diputus",
    agent_run_created: "Analisis Agen AI",
    agent_run: "Analisis Agen AI",
    agent_approval_approved: "Usulan Disetujui",
    approval_approved: "Usulan Disetujui",
    agent_approval_rejected: "Usulan Ditolak",
    approval_rejected: "Usulan Ditolak",
    agent_approval_expired: "Usulan Kedaluwarsa",
    agent_revision_created: "Revisi Agen Dibuat",
    agent_execute_succeeded: "Eksekusi Berhasil",
    execution_succeeded: "Eksekusi Berhasil",
    agent_execute_failed: "Eksekusi Gagal",
    execution_failed: "Eksekusi Gagal",
    order_created: "Transaksi Dicatat",
    order_status_updated: "Status Transaksi Diubah",
    order_cancelled: "Transaksi Dibatalkan",
    storefront_published_direct: "Toko Diterbitkan Langsung",
    promo_created: "Jadwal Promo Dibuat",
    promo_updated: "Jadwal Promo Diubah",
    promo_published_direct: "Promo Diterbitkan Langsung",
    promo_approval_requested: "Promo Didiskusikan ke Agen",
    product_variant_created: "Varian Produk Ditambah",
    product_variant_updated: "Varian Produk Diubah",
  };
  return map[eventType] || "Aktivitas Usaha";
}

function RingkasanSkeleton() {
  return (
    <div className="space-y-8 animate-pulse" aria-busy="true" aria-label="Memuat ringkasan usaha">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#dcd4be] pb-6">
        <div className="space-y-2">
          <div className="h-8 w-56 rounded-md bg-[#eee8d5]" />
          <div className="h-4 w-72 rounded-md bg-[#eee8d5]" />
        </div>
        <div className="flex gap-3">
          <div className="h-11 w-28 rounded-md bg-[#eee8d5]" />
          <div className="h-11 w-36 rounded-md bg-[#eee8d5]" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-36 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-4"
          >
            <div className="h-4 w-28 rounded bg-[#eee8d5]" />
            <div className="h-7 w-24 rounded bg-[#eee8d5]" />
            <div className="h-3 w-36 rounded bg-[#eee8d5]" />
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 h-64 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-4">
          <div className="h-5 w-40 rounded bg-[#eee8d5]" />
          <div className="h-16 rounded-md bg-[#eee8d5]" />
          <div className="h-16 rounded-md bg-[#eee8d5]" />
        </div>
        <div className="h-64 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-4">
          <div className="h-5 w-36 rounded bg-[#eee8d5]" />
          <div className="h-12 rounded-md bg-[#eee8d5]" />
          <div className="h-12 rounded-md bg-[#eee8d5]" />
          <div className="h-12 rounded-md bg-[#eee8d5]" />
        </div>
      </div>
    </div>
  );
}

export default function RingkasanPage() {
  const { user, store, aiConfigured, platformQuotaExhausted } = useDashboard();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    if (!store) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<DashboardSummary>("/api/v1/dashboard/summary", {}, true);
      setSummary(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memuat ringkasan usaha. Periksa koneksi Anda lalu coba lagi."
      );
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  if (!store) {
    return (
      <div className="space-y-6">
        <header className="border-b border-[#dcd4be] pb-6 space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Halo, {user.username}
          </h1>
          <p className="text-sm text-[#586e75]">Ringkasan aktivitas akun Anda.</p>
        </header>
        <Alert
          variant="info"
          title="Akun Pembeli"
          description="Anda masuk dengan peran pembeli. Kelola keamanan sesi perangkat melalui menu Pengaturan > Profil Pengguna > Keamanan."
        />
      </div>
    );
  }

  if (loading) {
    return <RingkasanSkeleton />;
  }

  if (error || !summary) {
    return (
      <div className="space-y-6">
        <header className="border-b border-[#dcd4be] pb-6 space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">{store.name}</h1>
          <p className="text-sm text-[#586e75]">Ringkasan kondisi usaha hari ini.</p>
        </header>

        <div className="rounded-lg border border-[#be2523]/30 bg-[#fefbf3] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-[#be2523] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-base font-semibold text-[#073642]">
                Ringkasan tidak dapat dimuat
              </p>
              <p className="text-sm text-[#586e75]">
                {error || "Terjadi kendala saat mengambil data ringkasan dari server."}
              </p>
            </div>
          </div>
          <Button
            type="button"
            onClick={loadSummary}
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Coba Lagi
          </Button>
        </div>
      </div>
    );
  }

  const totalProducts = summary.total_active_products;
  const totalAlertStock = summary.critical_stock_count + summary.low_stock_count;
  const safeStockPct =
    totalProducts > 0 ? Math.round((summary.safe_stock_count / totalProducts) * 100) : 100;
  const photoCompletePct =
    totalProducts > 0
      ? Math.round(((totalProducts - summary.products_without_image) / totalProducts) * 100)
      : 100;

  const isPublished = summary.store_status === "published" || store.is_published;
  const statusMeta = getStoreStatusMeta(summary.store_status, isPublished);
  const storeSlug = summary.store_slug || store.slug;

  const locationParts = [store.city, store.province].filter(Boolean).join(", ");
  const headerSubtitle = [
    locationParts || "Lokasi belum dilengkapi",
    store.sector ? `Sektor ${store.sector}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const criticalPct = totalProducts > 0 ? (summary.critical_stock_count / totalProducts) * 100 : 0;
  const lowPct = totalProducts > 0 ? (summary.low_stock_count / totalProducts) * 100 : 0;
  const safePctBar = totalProducts > 0 ? (summary.safe_stock_count / totalProducts) * 100 : 0;

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#dcd4be] pb-6">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#073642] truncate">
              {store.name}
            </h1>
            <Badge
              variant="outline"
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </Badge>
          </div>
          <p className="text-sm text-[#586e75] capitalize">{headerSubtitle}</p>
          <p className="text-xs text-[#586e75] inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            <span>Diperbarui {formatDateTimeWIB(summary.updated_at)}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isPublished && (
            <a
              href={`/toko/${storeSlug}`}
              target="_blank"
              rel="noreferrer"
              className="min-h-11 px-4 rounded-md border border-[#dcd4be] bg-[#fefbf3] text-sm font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-2 transition-colors"
            >
              <span>Buka Toko</span>
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
          <Link
            href="/dashboard/produk?action=add"
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] text-sm font-medium hover:bg-[#073642]/90 inline-flex items-center gap-2 transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Produk</span>
          </Link>
        </div>
      </header>

      {!aiConfigured ? (
        <AiSetupBanner variant="unconfigured" />
      ) : platformQuotaExhausted ? (
        <AiSetupBanner variant="quota_exhausted" />
      ) : null}

      {/* Primary Metric Cards */}
      <section aria-label="Metrik utama usaha" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SparklineMetricCard
          title="Produk Aktif"
          period="Katalog"
          value={`${totalProducts}`}
          delta={
            summary.products_without_image > 0
              ? `${summary.products_without_image} tanpa foto`
              : "Semua berfoto"
          }
          deltaLabel="kelengkapan foto"
          positive={summary.products_without_image === 0}
          points={[
            Math.max(totalProducts - 3, 0),
            Math.max(totalProducts - 2, 0),
            Math.max(totalProducts - 1, 0),
            totalProducts,
          ]}
          peakLabel={`${photoCompletePct}%`}
          strokeColor="#1b6e68"
        />

        <SparklineMetricCard
          title="Stok Perlu Cek"
          period="Inventori"
          value={`${totalAlertStock}`}
          delta={
            summary.critical_stock_count > 0
              ? `${summary.critical_stock_count} habis`
              : `${summary.low_stock_count} menipis`
          }
          deltaLabel="stok aman"
          positive={totalAlertStock === 0}
          points={[
            summary.critical_stock_count,
            summary.low_stock_count,
            summary.safe_stock_count,
          ]}
          peakLabel={`${safeStockPct}%`}
          strokeColor={totalAlertStock > 0 ? "#b54012" : "#596b00"}
        />

        <ChannelMetricCard
          icon={<Bot className="h-5 w-5 text-[#fdf6e3]" />}
          iconBg="bg-[#b54012]"
          name="Usulan Agen AI"
          subtitle="Menunggu keputusan"
          primaryValue={`${summary.pending_approvals_count}`}
          delta={summary.pending_approvals_count > 0 ? "Perlu tinjau" : "Beres"}
          positive={summary.pending_approvals_count === 0}
          primaryCaption="Semua aksi butuh izin Anda"
          score={summary.pending_approvals_count === 0 ? 100 : 50}
          scoreCaption="Antrean"
        />

        <ChannelMetricCard
          icon={<Store className="h-5 w-5 text-[#fdf6e3]" />}
          iconBg="bg-[#073642]"
          name="Toko Web Publik"
          subtitle={`/toko/${storeSlug}`}
          primaryValue={statusMeta.shortLabel}
          delta={isPublished ? "Tayang" : "Belum tayang"}
          positive={isPublished}
          primaryCaption={
            summary.last_published_at
              ? `Terbit ${formatDateTimeWIB(summary.last_published_at)}`
              : "Belum pernah dipublikasikan"
          }
          score={statusMeta.score}
          scoreCaption="Kesiapan"
        />
      </section>

      {/* Sales Section: Real 7-Day Gross Revenue & Trend Chart OR Honest Empty State */}
      {summary.has_transactions ? (
        <section
          aria-label="Performa penjualan 7 hari terakhir"
          className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-md bg-[#1b6e68]/15 text-[#1b6e68] flex items-center justify-center shrink-0">
                <TrendingUp className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#073642]">
                  Performa Penjualan (7 Hari Terakhir)
                </h2>
                <p className="text-xs text-[#586e75]">
                  Total omzet kotor dari transaksi aktif (sebelum biaya modal dan operasional).
                </p>
              </div>
            </div>
            <Link
              href="/dashboard/transaksi"
              className="min-h-11 px-4 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-semibold text-[#073642] hover:bg-[#eee8d5] inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
            >
              <span>Buka Analitik Transaksi</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid gap-5 lg:grid-cols-12 items-center">
            <div className="lg:col-span-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
              <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium text-[#586e75]">Omzet Kotor (7 Hari)</p>
                  <p className="text-lg font-bold text-[#073642] tabular-nums">
                    {formatRupiah(summary.gross_revenue_7d ?? 0)}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className="rounded-md bg-[#1b6e68]/12 text-[#1b6e68] border-[#1b6e68]/30 text-[11px]"
                >
                  Omzet Kotor
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:col-span-2 lg:col-span-1">
                <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5">
                  <p className="text-[11px] font-medium text-[#586e75]">Pesanan (7 Hari)</p>
                  <p className="text-base font-bold text-[#073642] tabular-nums">
                    {(summary.orders_count_7d ?? 0).toLocaleString("id-ID")}
                  </p>
                </div>
                <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5">
                  <p className="text-[11px] font-medium text-[#586e75]">Rata-rata Order</p>
                  <p className="text-base font-bold text-[#073642] tabular-nums">
                    {formatRupiah(summary.avg_order_value_7d ?? 0)}
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 h-44 w-full">
              {summary.sales_trend_7d && summary.sales_trend_7d.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={summary.sales_trend_7d}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="ringkasanOmzetFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#1b6e68" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#1b6e68" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#dcd4be" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#586e75" }}
                      tickLine={false}
                      axisLine={{ stroke: "#dcd4be" }}
                    />
                    <YAxis
                      tickFormatter={formatCompactRupiah}
                      tick={{ fontSize: 11, fill: "#586e75" }}
                      tickLine={false}
                      axisLine={false}
                      width={58}
                    />
                    <Tooltip content={<CompactSalesTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="gross_revenue"
                      stroke="#1b6e68"
                      strokeWidth={2.5}
                      fill="url(#ringkasanOmzetFill)"
                      activeDot={{ r: 4, fill: "#b54012", stroke: "#fefbf3", strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full rounded-md border border-dashed border-[#dcd4be] bg-[#fdf6e3] flex items-center justify-center text-xs text-[#586e75]">
                  Grafik harian akan muncul saat transaksi 7 hari terakhir tersedia.
                </div>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section
          aria-label="Ringkasan penjualan"
          className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5">
            <div className="h-10 w-10 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0">
              <ShoppingBag className="h-5 w-5 text-[#586e75]" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#073642]">
                Belum ada transaksi tercatat
              </h2>
              <p className="text-xs text-[#586e75] leading-relaxed max-w-2xl">
                Grafik omzet kotor dan produk terlaris akan tampil otomatis setelah transaksi mulai tercatat. Mulai catat penjualan kasir atau online di menu Transaksi.
              </p>
            </div>
          </div>
          <Link
            href="/dashboard/transaksi?action=create"
            className="min-h-11 px-4 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-semibold text-[#073642] hover:bg-[#eee8d5] inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
          >
            <Receipt className="h-3.5 w-3.5 text-[#b54012]" />
            <span>Catat Transaksi</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      )}

      {/* Priority Attention + Stock Health */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Perlu Perhatian */}
        <section
          aria-label="Perlu perhatian"
          className="lg:col-span-2 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#073642]">Perlu Perhatian</h2>
              <p className="text-xs text-[#586e75]">
                Prioritas tindakan hari ini berdasarkan data katalog dan toko Anda.
              </p>
            </div>
            <Badge
              variant="outline"
              className="rounded-md bg-[#eee8d5] text-[#073642] border-[#dcd4be] tabular-nums"
            >
              {summary.attention_items.length} item
            </Badge>
          </div>

          {summary.attention_items.length > 0 ? (
            <ul className="space-y-3">
              {summary.attention_items.map((item, idx) => {
                const isCritical = item.severity === "critical";
                const isWarning = item.severity === "warning";
                const Icon = isCritical ? AlertCircle : isWarning ? AlertTriangle : Info;
                const toneClasses = isCritical
                  ? "border-[#be2523]/30 bg-[#be2523]/5"
                  : isWarning
                  ? "border-[#856400]/30 bg-[#856400]/5"
                  : "border-[#1b6e68]/30 bg-[#1b6e68]/5";
                const iconColor = isCritical
                  ? "text-[#be2523]"
                  : isWarning
                  ? "text-[#856400]"
                  : "text-[#1b6e68]";

                return (
                  <li
                    key={`${item.type}-${idx}`}
                    className={`rounded-lg border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${toneClasses}`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${iconColor}`} />
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-sm font-semibold text-[#073642]">{item.title}</p>
                        <p className="text-xs text-[#586e75] leading-relaxed">{item.reason}</p>
                      </div>
                    </div>
                    <Link
                      href={item.cta_href || "/dashboard/produk"}
                      className="min-h-11 px-3.5 rounded-md border border-[#dcd4be] bg-[#fefbf3] text-xs font-semibold text-[#073642] hover:bg-[#eee8d5] inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                    >
                      <span>{item.cta_label || "Tindak Lanjuti"}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="rounded-lg border border-[#596b00]/25 bg-[#596b00]/5 p-5 flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#596b00] shrink-0" />
              <div>
                <p className="text-sm font-semibold text-[#073642]">
                  Semua kondisi usaha terpantau aman
                </p>
                <p className="text-xs text-[#586e75]">
                  Tidak ada stok habis, foto produk kosong, atau usulan agen yang tertunda saat ini.
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Kesehatan Stok */}
        <section
          aria-label="Kesehatan stok"
          className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#073642]">Kesehatan Stok</h2>
              <p className="text-xs text-[#586e75]">
                Klik kategori stok untuk membuka daftar produk terfilter.
              </p>
            </div>

            {totalProducts > 0 ? (
              <div
                className="h-2.5 w-full rounded-sm overflow-hidden bg-[#eee8d5] flex"
                aria-label="Proporsi kesehatan stok"
              >
                {criticalPct > 0 && (
                  <div style={{ width: `${criticalPct}%` }} className="bg-[#be2523] h-full" />
                )}
                {lowPct > 0 && (
                  <div style={{ width: `${lowPct}%` }} className="bg-[#856400] h-full" />
                )}
                {safePctBar > 0 && (
                  <div style={{ width: `${safePctBar}%` }} className="bg-[#596b00] h-full" />
                )}
              </div>
            ) : (
              <p className="text-xs text-[#586e75] rounded-md bg-[#eee8d5]/70 p-3">
                Tambahkan produk terlebih dahulu untuk memantau kesehatan stok.
              </p>
            )}

            <div className="space-y-2.5">
              <Link
                href="/dashboard/produk?stock_status=critical"
                className="min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3.5 py-2.5 flex items-center justify-between hover:border-[#be2523] transition-colors"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-[#073642]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#be2523]" />
                  Stok Habis (Kritis)
                </span>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#be2523] tabular-nums">
                  {summary.critical_stock_count}
                  <ArrowRight className="h-3.5 w-3.5 text-[#586e75]" />
                </span>
              </Link>

              <Link
                href="/dashboard/produk?stock_status=low"
                className="min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3.5 py-2.5 flex items-center justify-between hover:border-[#856400] transition-colors"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-[#073642]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#856400]" />
                  Stok Menipis
                </span>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#856400] tabular-nums">
                  {summary.low_stock_count}
                  <ArrowRight className="h-3.5 w-3.5 text-[#586e75]" />
                </span>
              </Link>

              <Link
                href="/dashboard/produk?stock_status=safe"
                className="min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3.5 py-2.5 flex items-center justify-between hover:border-[#596b00] transition-colors"
              >
                <span className="flex items-center gap-2.5 text-sm font-medium text-[#073642]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#596b00]" />
                  Stok Aman
                </span>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#596b00] tabular-nums">
                  {summary.safe_stock_count}
                  <ArrowRight className="h-3.5 w-3.5 text-[#586e75]" />
                </span>
              </Link>
            </div>
          </div>

          <Link
            href="/dashboard/produk"
            className="min-h-11 w-full rounded-md border border-[#dcd4be] bg-[#eee8d5]/60 text-xs font-semibold text-[#073642] hover:bg-[#eee8d5] inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>Lihat Semua Produk</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      </div>

      {/* Recent Activities + Integrations Status */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Aktivitas Terbaru */}
        <section
          aria-label="Aktivitas terbaru"
          className="lg:col-span-2 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#073642]">Aktivitas Terbaru</h2>
              <p className="text-xs text-[#586e75]">
                Catatan perubahan produk, stok, toko web, dan keputusan agen AI.
              </p>
            </div>
            <Link
              href="/dashboard/pengaturan?tab=profil&kategori=keamanan"
              className="text-xs font-semibold text-[#1b6e68] hover:underline min-h-11 inline-flex items-center"
            >
              Lihat Riwayat Lengkap
            </Link>
          </div>

          {summary.recent_activities.length > 0 ? (
            <ol className="divide-y divide-[#dcd4be]">
              {summary.recent_activities.map((act) => (
                <li key={act.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <span className="inline-block text-[11px] font-semibold text-[#1b6e68]">
                      {formatEventLabel(act.event_type)}
                    </span>
                    <p className="text-sm text-[#073642] leading-snug">{act.summary}</p>
                  </div>
                  <time className="text-xs text-[#586e75] whitespace-nowrap shrink-0 tabular-nums">
                    {formatDateTimeWIB(act.created_at)}
                  </time>
                </li>
              ))}
            </ol>
          ) : (
            <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fdf6e3] p-6 text-center space-y-1">
              <p className="text-sm font-medium text-[#073642]">Belum ada aktivitas tercatat</p>
              <p className="text-xs text-[#586e75]">
                Setiap perubahan produk, stok, atau keputusan agen akan tampil di sini.
              </p>
            </div>
          )}
        </section>

        {/* Status Integrasi */}
        <section
          aria-label="Status integrasi"
          className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-[#073642]">Status Integrasi</h2>
            <p className="text-xs text-[#586e75]">
              Kesiapan kanal promosi dan layanan pendukung usaha.
            </p>
          </div>

          <div className="space-y-3">
            <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 rounded-md bg-[#1b6e68]/15 text-[#1b6e68] flex items-center justify-center shrink-0">
                  <Send className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#073642]">Kanal Telegram</p>
                  <p className="text-xs text-[#586e75] truncate">
                    {summary.integrations_status.telegram_connected
                      ? "Siap kirim promosi"
                      : "Belum dihubungkan"}
                  </p>
                </div>
              </div>
              <Badge
                variant="outline"
                className={
                  summary.integrations_status.telegram_connected
                    ? "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 shrink-0"
                    : "rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30 shrink-0"
                }
              >
                {summary.integrations_status.telegram_connected ? "Terhubung" : "Belum"}
              </Badge>
            </div>

            <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 rounded-md bg-[#073642]/10 text-[#073642] flex items-center justify-center shrink-0">
                  <HardDrive className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#073642]">Penyimpanan Foto</p>
                  <p className="text-xs text-[#586e75] truncate">Unggah gambar katalog</p>
                </div>
              </div>
              <Badge
                variant="outline"
                className={
                  summary.integrations_status.storage_ready
                    ? "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 shrink-0"
                    : "rounded-md bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30 shrink-0"
                }
              >
                {summary.integrations_status.storage_ready ? "Siap" : "Gangguan"}
              </Badge>
            </div>

            <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 rounded-md bg-[#b54012]/12 text-[#b54012] flex items-center justify-center shrink-0">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#073642]">Agen AI</p>
                  <p className="text-xs text-[#586e75] truncate">Analisis stok & draf promo</p>
                </div>
              </div>
              <Badge
                variant="outline"
                className={
                  summary.integrations_status.agent_ready && aiConfigured
                    ? "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 shrink-0"
                    : "rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30 shrink-0"
                }
              >
                {summary.integrations_status.agent_ready && aiConfigured ? "Siap" : "Belum Diatur"}
              </Badge>
            </div>
          </div>

          <Link
            href="/dashboard/pengaturan"
            className="min-h-11 w-full rounded-md border border-[#dcd4be] bg-[#eee8d5]/60 text-xs font-semibold text-[#073642] hover:bg-[#eee8d5] inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>Atur Koneksi Integrasi</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      </div>

      {/* Aksi Cepat */}
      <section aria-label="Aksi cepat" className="space-y-3">
        <h2 className="text-base font-semibold text-[#073642]">Aksi Cepat</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              href: "/dashboard/produk?action=add",
              title: "Tambah Produk",
              desc: "Masukkan produk baru lengkap dengan harga, stok, dan foto.",
              icon: Package,
            },
            {
              href: "/dashboard/produk?action=import",
              title: "Impor Katalog CSV",
              desc: "Unggah banyak produk sekaligus dengan pratinjau validasi.",
              icon: Upload,
            },
            {
              href: "/dashboard/agen",
              title: "Analisis Stok & Promo",
              desc: "Minta agen AI cek stok menipis atau siapkan draf promosi.",
              icon: Bot,
            },
            {
              href: "/dashboard/toko",
              title: "Kelola Toko Web",
              desc: "Atur tampilan toko publik, pratinjau ponsel, dan ajukan terbit.",
              icon: Store,
            },
          ].map((card) => {
            const Icon = card.icon;
            const agentLocked = card.href === "/dashboard/agen" && !aiConfigured;
            if (agentLocked) {
              return (
                <div
                  key={card.href}
                  aria-disabled="true"
                  className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3]/60 p-5 flex flex-col justify-between gap-4 opacity-75"
                >
                  <div className="space-y-2">
                    <Icon className="h-5 w-5 text-[#586e75]" />
                    <p className="text-sm font-semibold text-[#073642]">{card.title}</p>
                    <p className="text-xs text-[#586e75] leading-relaxed">
                      Nonaktif sampai penyedia kecerdasan AI dipilih.
                    </p>
                  </div>
                  <Link
                    href="/dashboard/pengaturan?tab=usaha&kategori=integrasi"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#b54012] hover:underline"
                  >
                    Atur Kecerdasan AI <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              );
            }
            return (
              <Link
                key={card.href}
                href={card.href}
                className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 hover:border-[#073642] transition-colors flex flex-col justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
              >
                <div className="space-y-2">
                  <Icon className="h-5 w-5 text-[#b54012]" />
                  <p className="text-sm font-semibold text-[#073642]">{card.title}</p>
                  <p className="text-xs text-[#586e75] leading-relaxed">{card.desc}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#073642]">
                  Buka <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
