"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Store,
  Trash2,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  API_BASE_URL,
  apiFetch,
  getAccessToken,
  notifyAuthExpired,
  type OrderChannel,
  type OrderRecord,
  type OrderStatus,
  type ProductItem,
  type ProductVariantItem,
  type SalesAnalyticsResponse,
  type SalesTrendPoint,
} from "@/lib/api";

const PERIOD_OPTIONS = [
  { days: 7, label: "7 Hari" },
  { days: 14, label: "14 Hari" },
  { days: 30, label: "30 Hari" },
] as const;

const CHANNEL_FILTER_OPTIONS = [
  { value: "", label: "Semua Kanal" },
  { value: "offline", label: "Offline / Kasir" },
  { value: "online", label: "Online" },
] as const;

const STATUS_FILTER_OPTIONS = [
  { value: "", label: "Semua Status" },
  { value: "pending", label: "Menunggu" },
  { value: "paid", label: "Lunas" },
  { value: "completed", label: "Selesai" },
  { value: "cancelled", label: "Dibatalkan" },
] as const;

const CREATE_STATUS_OPTIONS: Array<{ value: Exclude<OrderStatus, "cancelled">; label: string }> = [
  { value: "paid", label: "Lunas" },
  { value: "completed", label: "Selesai" },
  { value: "pending", label: "Menunggu Pembayaran" },
];

interface DraftOrderLine {
  key: string;
  productId: string;
  variantId: string;
  quantity: string;
}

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

function formatDateTimeWIB(iso?: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return `${new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)} WIB`;
}

function getStatusMeta(status: string) {
  switch (status) {
    case "completed":
      return {
        label: "Selesai",
        className: "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      };
    case "paid":
      return {
        label: "Lunas",
        className: "rounded-md bg-[#1b6e68]/15 text-[#1b6e68] border-[#1b6e68]/30",
      };
    case "pending":
      return {
        label: "Menunggu",
        className: "rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30",
      };
    case "cancelled":
      return {
        label: "Dibatalkan",
        className: "rounded-md bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30",
      };
    default:
      return {
        label: status,
        className: "rounded-md bg-[#eee8d5] text-[#586e75] border-[#dcd4be]",
      };
  }
}

function getChannelMeta(channel: string) {
  if (channel === "online") {
    return {
      label: "Online",
      className: "rounded-md bg-[#1b6e68]/12 text-[#1b6e68] border-[#1b6e68]/30",
    };
  }
  return {
    label: "Offline / Kasir",
    className: "rounded-md bg-[#b54012]/12 text-[#b54012] border-[#b54012]/30",
  };
}

function getEffectiveUnitPrice(product: ProductItem, variant?: ProductVariantItem | null): number {
  const basePrice =
    product.promo_price !== null && product.promo_price !== undefined
      ? product.promo_price
      : product.price;
  const delta = variant ? variant.price_delta : 0;
  return Math.max(0, basePrice + delta);
}

function createEmptyLine(): DraftOrderLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    productId: "",
    variantId: "",
    quantity: "1",
  };
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: SalesTrendPoint }>;
  label?: string;
}

function SalesChartTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3 py-2 shadow-sm text-xs space-y-1">
      <p className="font-semibold text-[#073642]">{point.label || label}</p>
      <p className="text-[#1b6e68] font-medium tabular-nums">
        Omzet Kotor: {formatRupiah(point.gross_revenue)}
      </p>
      <p className="text-[#586e75] tabular-nums">Pesanan: {point.orders_count} transaksi</p>
    </div>
  );
}

function TransaksiSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Memuat data transaksi">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="h-32 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-3">
            <div className="h-3.5 w-28 rounded bg-[#eee8d5]" />
            <div className="h-7 w-32 rounded bg-[#eee8d5]" />
            <div className="h-3 w-40 rounded bg-[#eee8d5]" />
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 h-72 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5" />
        <div className="h-72 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5" />
      </div>
      <div className="h-64 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5" />
    </div>
  );
}

function TransaksiPageContent() {
  const { store } = useDashboard();
  const searchParams = useSearchParams();
  const initialAction = searchParams.get("action");

  const [periodDays, setPeriodDays] = useState<7 | 14 | 30>(7);
  const [chartMode, setChartMode] = useState<"revenue" | "orders">("revenue");

  const [analytics, setAnalytics] = useState<SalesAnalyticsResponse | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  // Order list filters
  const [channelFilter, setChannelFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [exportingCsv, setExportingCsv] = useState(false);

  // Status update + cancel confirmation state
  const [updatingOrderId, setUpdatingOrderId] = useState<number | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OrderRecord | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  // Create order modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [catalogProducts, setCatalogProducts] = useState<ProductItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [orderChannel, setOrderChannel] = useState<OrderChannel>("offline");
  const [orderStatus, setOrderStatus] = useState<Exclude<OrderStatus, "cancelled">>("paid");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [orderNote, setOrderNote] = useState("");
  const [orderLines, setOrderLines] = useState<DraftOrderLine[]>([createEmptyLine()]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const handledInitialAction = useRef(false);

  const notifyShellRefresh = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    }
  };

  const loadAnalytics = useCallback(async () => {
    if (!store) {
      setLoadingAnalytics(false);
      return;
    }
    setLoadingAnalytics(true);
    setAnalyticsError(null);
    try {
      const data = await apiFetch<SalesAnalyticsResponse>(
        `/api/v1/analytics/sales?days=${periodDays}`,
        {},
        true
      );
      setAnalytics(data);
    } catch (err) {
      setAnalyticsError(
        err instanceof Error ? err.message : "Gagal memuat analitik penjualan. Coba lagi."
      );
    } finally {
      setLoadingAnalytics(false);
    }
  }, [store, periodDays]);

  const loadOrders = useCallback(async () => {
    if (!store) {
      setLoadingOrders(false);
      return;
    }
    setLoadingOrders(true);
    setOrdersError(null);
    try {
      const params = new URLSearchParams();
      params.set("limit", "50");
      if (channelFilter) params.set("channel", channelFilter);
      if (statusFilter) params.set("status", statusFilter);

      const data = await apiFetch<OrderRecord[]>(`/api/v1/orders?${params.toString()}`, {}, true);
      setOrders(data);
    } catch (err) {
      setOrdersError(
        err instanceof Error ? err.message : "Gagal memuat daftar transaksi. Coba lagi."
      );
    } finally {
      setLoadingOrders(false);
    }
  }, [store, channelFilter, statusFilter]);

  const loadCatalogProducts = useCallback(async () => {
    if (!store) return;
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const data = await apiFetch<ProductItem[]>("/api/v1/products?sort=name_asc", {}, true);
      setCatalogProducts(data.filter((item) => item.is_active));
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : "Gagal memuat daftar produk untuk transaksi."
      );
    } finally {
      setLoadingCatalog(false);
    }
  }, [store]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const openCreateModal = useCallback(() => {
    setOrderChannel("offline");
    setOrderStatus("paid");
    setCustomerName("");
    setCustomerPhone("");
    setOrderNote("");
    setOrderLines([createEmptyLine()]);
    setCreateError(null);
    setCreateModalOpen(true);
    loadCatalogProducts();
  }, [loadCatalogProducts]);

  useEffect(() => {
    if (handledInitialAction.current || !store) return;
    if (initialAction === "create") {
      handledInitialAction.current = true;
      openCreateModal();
    }
  }, [initialAction, store, openCreateModal]);

  // Helper maps for order creation
  const productMap = useMemo(() => {
    const map = new Map<number, ProductItem>();
    for (const product of catalogProducts) {
      map.set(product.id, product);
    }
    return map;
  }, [catalogProducts]);

  const computedLines = useMemo(() => {
    return orderLines.map((line) => {
      const prodId = Number(line.productId);
      const product = prodId ? productMap.get(prodId) ?? null : null;
      const activeVariants = (product?.variants ?? []).filter((v) => v.is_active);
      const varId = Number(line.variantId);
      const variant = varId ? activeVariants.find((v) => v.id === varId) ?? null : null;
      const qty = Number(line.quantity);
      const validQty = Number.isInteger(qty) && qty > 0 ? qty : 0;
      const availableStock = variant ? variant.stock : product ? product.stock : 0;
      const unitPrice = product ? getEffectiveUnitPrice(product, variant) : 0;
      const subtotal = product ? unitPrice * validQty : 0;
      const exceedsStock = Boolean(product) && validQty > availableStock;

      return {
        ...line,
        product,
        activeVariants,
        variant,
        validQty,
        availableStock,
        unitPrice,
        subtotal,
        exceedsStock,
      };
    });
  }, [orderLines, productMap]);

  const draftGrossTotal = useMemo(
    () => computedLines.reduce((acc, item) => acc + item.subtotal, 0),
    [computedLines]
  );

  const handleAddLine = () => {
    setOrderLines((prev) => [...prev, createEmptyLine()]);
  };

  const handleRemoveLine = (key: string) => {
    setOrderLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const handleLineChange = (key: string, field: "productId" | "variantId" | "quantity", value: string) => {
    setOrderLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        if (field === "productId") {
          return { ...line, productId: value, variantId: "" };
        }
        return { ...line, [field]: value };
      })
    );
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (computedLines.length === 0) {
      setCreateError("Tambahkan minimal 1 produk untuk mencatat transaksi.");
      return;
    }

    const payloadItems: Array<{ product_id: number; variant_id?: number; quantity: number }> = [];

    for (let i = 0; i < computedLines.length; i += 1) {
      const line = computedLines[i];
      if (!line.product) {
        setCreateError(`Pilih produk pada baris item #${i + 1}.`);
        return;
      }
      if (line.validQty <= 0) {
        setCreateError(`Jumlah item untuk "${line.product.name}" harus minimal 1.`);
        return;
      }
      if (line.exceedsStock) {
        const targetName = line.variant
          ? `${line.product.name} (${line.variant.name})`
          : line.product.name;
        setCreateError(
          `Stok "${targetName}" tidak mencukupi (tersedia ${line.availableStock} pcs).`
        );
        return;
      }
      payloadItems.push({
        product_id: line.product.id,
        ...(line.variant ? { variant_id: line.variant.id } : {}),
        quantity: line.validQty,
      });
    }

    setSubmittingOrder(true);
    try {
      const created = await apiFetch<OrderRecord>(
        "/api/v1/orders",
        {
          method: "POST",
          body: JSON.stringify({
            channel: orderChannel,
            status: orderStatus,
            customer_name: customerName.trim() || null,
            customer_phone: customerPhone.trim() || null,
            note: orderNote.trim() || null,
            items: payloadItems,
          }),
        },
        true
      );
      toast.success(
        `Transaksi ${created.order_number} berhasil dicatat (${formatRupiah(created.gross_total)}). Stok otomatis diperbarui.`
      );
      setCreateModalOpen(false);
      await Promise.all([loadAnalytics(), loadOrders()]);
      notifyShellRefresh();
    } catch (err) {
      // Keep form state intact on failure (Spec 12)
      const msg = err instanceof Error ? err.message : "Gagal mencatat transaksi.";
      setCreateError(msg);
      toast.error(msg);
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleStatusChange = async (order: OrderRecord, nextStatus: OrderStatus) => {
    if (order.status === nextStatus) return;

    if (nextStatus === "cancelled") {
      setCancelTarget(order);
      return;
    }

    setUpdatingOrderId(order.id);
    try {
      await apiFetch<OrderRecord>(
        `/api/v1/orders/${order.id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
        true
      );
      toast.success(`Status transaksi ${order.order_number} diperbarui.`);
      await Promise.all([loadAnalytics(), loadOrders()]);
      notifyShellRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memperbarui status transaksi.");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancelTarget) return;
    setCancellingOrder(true);
    try {
      await apiFetch<OrderRecord>(
        `/api/v1/orders/${cancelTarget.id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: "cancelled" }),
        },
        true
      );
      toast.success(
        `Transaksi ${cancelTarget.order_number} dibatalkan dan stok produk telah dikembalikan.`
      );
      setCancelTarget(null);
      await Promise.all([loadAnalytics(), loadOrders()]);
      notifyShellRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal membatalkan transaksi.");
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const params = new URLSearchParams();
      if (channelFilter) params.set("channel", channelFilter);
      if (statusFilter) params.set("status", statusFilter);
      const qs = params.toString();

      const token = getAccessToken();
      const headers = new Headers();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }

      const res = await fetch(`${API_BASE_URL}/api/v1/orders/export${qs ? `?${qs}` : ""}`, {
        method: "GET",
        headers,
      });

      if (res.status === 401) {
        notifyAuthExpired("Sesi Anda telah berakhir. Silakan masuk kembali.");
        return;
      }

      if (!res.ok) {
        throw new Error(`Gagal mengekspor CSV (${res.status}).`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "transaksi-pranatara.csv";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success("Laporan CSV transaksi berhasil diunduh.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengunduh file CSV.");
    } finally {
      setExportingCsv(false);
    }
  };

  const hasOrderFilters = Boolean(channelFilter) || Boolean(statusFilter);

  if (!store) {
    return (
      <Alert
        variant="info"
        title="Khusus Pemilik UMKM"
        description="Pencatatan transaksi dan analitik penjualan hanya tersedia untuk akun merchant."
      />
    );
  }

  const totalChannelOrders = analytics
    ? analytics.channel_breakdown.online_orders + analytics.channel_breakdown.offline_orders
    : 0;
  const onlinePct =
    totalChannelOrders > 0 && analytics
      ? Math.round((analytics.channel_breakdown.online_orders / totalChannelOrders) * 100)
      : 0;
  const offlinePct = totalChannelOrders > 0 ? 100 - onlinePct : 0;

  const maxTopProductRevenue = analytics?.top_products.length
    ? Math.max(...analytics.top_products.map((p) => p.gross_revenue), 1)
    : 1;

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#dcd4be] pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#073642]">
            Transaksi & Analitik
          </h1>
          <p className="text-sm text-[#586e75]">
            Catat penjualan kasir maupun online, pantau omzet kotor, dan ekspor laporan CSV.
          </p>
          {analytics?.updated_at && (
            <p className="text-xs text-[#586e75] inline-flex items-center gap-1.5 pt-0.5">
              <Clock className="h-3.5 w-3.5" />
              <span>Diperbarui {formatDateTimeWIB(analytics.updated_at)}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Period Switcher */}
          <div
            role="group"
            aria-label="Rentang waktu analitik"
            className="inline-flex rounded-md border border-[#dcd4be] bg-[#fefbf3] p-1"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = periodDays === opt.days;
              return (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setPeriodDays(opt.days)}
                  className={
                    active
                      ? "min-h-9 px-3 rounded text-xs font-semibold bg-[#073642] text-[#fdf6e3] transition-colors"
                      : "min-h-9 px-3 rounded text-xs font-medium text-[#586e75] hover:text-[#073642] transition-colors"
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={exportingCsv || !analytics?.has_transactions}
            onClick={handleExportCsv}
            className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
          >
            <Download className="h-4 w-4 mr-2" />
            {exportingCsv ? "Mengekspor..." : "Ekspor CSV"}
          </Button>

          <Button
            type="button"
            onClick={openCreateModal}
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
          >
            <Plus className="h-4 w-4 mr-2" />
            Catat Transaksi
          </Button>
        </div>
      </header>

      {/* Analytics Section */}
      {loadingAnalytics ? (
        <TransaksiSkeleton />
      ) : analyticsError ? (
        <div className="rounded-lg border border-[#be2523]/30 bg-[#fefbf3] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-[#be2523] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-base font-semibold text-[#073642]">
                Analitik penjualan tidak dapat dimuat
              </p>
              <p className="text-sm text-[#586e75]">{analyticsError}</p>
            </div>
          </div>
          <Button
            type="button"
            onClick={loadAnalytics}
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3]"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Coba Lagi
          </Button>
        </div>
      ) : analytics && analytics.has_transactions ? (
        <>
          {/* KPI Cards */}
          <section aria-label="Ringkasan metrik penjualan" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* Omzet Kotor */}
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Omzet Kotor ({analytics.period_days} Hari)
                </p>
                {analytics.revenue_change_pct !== null ? (
                  <span
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                      analytics.revenue_change_pct >= 0
                        ? "bg-[#596b00]/15 text-[#596b00]"
                        : "bg-[#be2523]/15 text-[#be2523]"
                    }`}
                  >
                    {analytics.revenue_change_pct >= 0 ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3" />
                    )}
                    {analytics.revenue_change_pct >= 0 ? "+" : ""}
                    {analytics.revenue_change_pct.toFixed(1)}%
                  </span>
                ) : (
                  <span className="rounded bg-[#eee8d5] px-1.5 py-0.5 text-[11px] font-medium text-[#586e75]">
                    Periode awal
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-2xl font-bold text-[#073642] tabular-nums">
                  {formatRupiah(analytics.gross_revenue)}
                </p>
                <p className="text-[11px] text-[#586e75]">
                  {analytics.previous_gross_revenue > 0
                    ? `Periode sebelumnya: ${formatRupiah(analytics.previous_gross_revenue)}`
                    : "Total penjualan kotor sebelum modal & biaya"}
                </p>
              </div>
            </div>

            {/* Jumlah Pesanan */}
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Jumlah Pesanan
                </p>
                <Receipt className="h-4 w-4 text-[#1b6e68]" />
              </div>
              <div className="space-y-1">
                <p className="text-2xl font-bold text-[#073642] tabular-nums">
                  {analytics.orders_count.toLocaleString("id-ID")}
                </p>
                <p className="text-[11px] text-[#586e75]">
                  Transaksi aktif dalam {analytics.period_days} hari terakhir
                </p>
              </div>
            </div>

            {/* Rata-rata Transaksi */}
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Rata-rata Transaksi
                </p>
                <TrendingUp className="h-4 w-4 text-[#b54012]" />
              </div>
              <div className="space-y-1">
                <p className="text-2xl font-bold text-[#073642] tabular-nums">
                  {formatRupiah(analytics.avg_order_value)}
                </p>
                <p className="text-[11px] text-[#586e75]">Nilai omzet kotor per transaksi</p>
              </div>
            </div>

            {/* Porsi Online vs Offline */}
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Porsi Online vs Offline
                </p>
                <Store className="h-4 w-4 text-[#073642]" />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline justify-between text-xs tabular-nums">
                  <span className="font-semibold text-[#1b6e68]">Online {onlinePct}%</span>
                  <span className="font-semibold text-[#b54012]">Offline {offlinePct}%</span>
                </div>
                <div className="h-2.5 w-full rounded-sm overflow-hidden bg-[#eee8d5] flex">
                  {onlinePct > 0 && (
                    <div style={{ width: `${onlinePct}%` }} className="bg-[#1b6e68] h-full" />
                  )}
                  {offlinePct > 0 && (
                    <div style={{ width: `${offlinePct}%` }} className="bg-[#b54012] h-full" />
                  )}
                </div>
                <p className="text-[11px] text-[#586e75] tabular-nums">
                  Online {analytics.channel_breakdown.online_orders}x · Offline{" "}
                  {analytics.channel_breakdown.offline_orders}x
                </p>
              </div>
            </div>
          </section>

          {/* Chart + Top Products */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Recharts Trend Card */}
            <section
              aria-label="Grafik tren penjualan harian"
              className="lg:col-span-2 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#073642]">
                    {chartMode === "revenue" ? "Tren Omzet Kotor Harian" : "Jumlah Pesanan Harian"}
                  </h2>
                  <p className="text-xs text-[#586e75]">
                    Berdasarkan transaksi tidak dibatalkan dalam {analytics.period_days} hari terakhir.
                  </p>
                </div>

                <div className="inline-flex rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-0.5 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setChartMode("revenue")}
                    className={
                      chartMode === "revenue"
                        ? "min-h-8 px-2.5 rounded text-xs font-semibold bg-[#1b6e68] text-[#fdf6e3]"
                        : "min-h-8 px-2.5 rounded text-xs font-medium text-[#586e75] hover:text-[#073642]"
                    }
                  >
                    Omzet Kotor
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode("orders")}
                    className={
                      chartMode === "orders"
                        ? "min-h-8 px-2.5 rounded text-xs font-semibold bg-[#b54012] text-[#fdf6e3]"
                        : "min-h-8 px-2.5 rounded text-xs font-medium text-[#586e75] hover:text-[#073642]"
                    }
                  >
                    Pesanan
                  </button>
                </div>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {chartMode === "revenue" ? (
                    <AreaChart
                      data={analytics.trend}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="pranataraOmzetFill" x1="0" y1="0" x2="0" y2="1">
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
                        width={64}
                      />
                      <Tooltip content={<SalesChartTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="gross_revenue"
                        stroke="#1b6e68"
                        strokeWidth={2.5}
                        fill="url(#pranataraOmzetFill)"
                        activeDot={{ r: 5, fill: "#b54012", stroke: "#fefbf3", strokeWidth: 2 }}
                      />
                    </AreaChart>
                  ) : (
                    <BarChart
                      data={analytics.trend}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#dcd4be" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: "#586e75" }}
                        tickLine={false}
                        axisLine={{ stroke: "#dcd4be" }}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: "#586e75" }}
                        tickLine={false}
                        axisLine={false}
                        width={36}
                      />
                      <Tooltip content={<SalesChartTooltip />} />
                      <Bar dataKey="orders_count" fill="#b54012" radius={[4, 4, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </section>

            {/* Top Produk Terlaris */}
            <section
              aria-label="Produk terlaris"
              className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 flex flex-col justify-between gap-4"
            >
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-[#073642]">Produk Terlaris</h2>
                  <p className="text-xs text-[#586e75]">
                    Kontribusi omzet kotor terbesar dalam {analytics.period_days} hari terakhir.
                  </p>
                </div>

                {analytics.top_products.length > 0 ? (
                  <ol className="space-y-3.5">
                    {analytics.top_products.slice(0, 5).map((prod, idx) => {
                      const pct = Math.max(
                        8,
                        Math.round((prod.gross_revenue / maxTopProductRevenue) * 100)
                      );
                      return (
                        <li key={`${prod.product_id ?? "deleted"}-${idx}`} className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-[#073642] truncate">
                                {idx + 1}. {prod.name}
                              </p>
                              <p className="text-[11px] text-[#586e75] tabular-nums">
                                {prod.quantity_sold} pcs terjual
                              </p>
                            </div>
                            <span className="font-semibold text-[#073642] whitespace-nowrap tabular-nums">
                              {formatRupiah(prod.gross_revenue)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-sm bg-[#eee8d5] overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className={idx === 0 ? "h-full bg-[#b54012]" : "h-full bg-[#1b6e68]"}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <div className="rounded-md border border-dashed border-[#dcd4be] bg-[#fdf6e3] p-4 text-center space-y-1">
                    <BarChart3 className="h-5 w-5 text-[#586e75] mx-auto" />
                    <p className="text-xs font-medium text-[#073642]">
                      Belum ada produk terjual pada rentang ini
                    </p>
                  </div>
                )}
              </div>

              <div className="rounded-md bg-[#eee8d5]/70 px-3 py-2 text-[11px] text-[#586e75] leading-relaxed">
                Catatan: Angka yang ditampilkan adalah <strong className="text-[#073642]">Omzet Kotor</strong>, bukan laba bersih, karena biaya modal belum dicatat.
              </div>
            </section>
          </div>
        </>
      ) : (
        /* Honest Empty State when has_transactions === false */
        <section
          aria-label="Belum ada transaksi tercatat"
          className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3] py-12 px-6 text-center space-y-4"
        >
          <div className="h-12 w-12 rounded-lg bg-[#eee8d5] flex items-center justify-center mx-auto">
            <ShoppingBag className="h-6 w-6 text-[#b54012]" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-lg font-semibold text-[#073642]">Belum ada transaksi tercatat</h2>
            <p className="text-sm text-[#586e75] leading-relaxed">
              Mulai catat penjualan kasir (offline) maupun pesanan online agar grafik tren omzet kotor, produk terlaris, dan rekomendasi agen AI terhitung dari data usaha nyata Anda.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Button
              type="button"
              onClick={openCreateModal}
              className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
            >
              <Plus className="h-4 w-4 mr-2" />
              Catat Transaksi Pertama
            </Button>
            <Link
              href="/dashboard/produk"
              className="min-h-11 px-4 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-sm font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-2 transition-colors"
            >
              <Package className="h-4 w-4" />
              <span>Cek Katalog Produk</span>
            </Link>
          </div>
        </section>
      )}

      {/* Daftar Transaksi Section */}
      <section aria-label="Daftar transaksi" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#073642]">Daftar Transaksi</h2>
            <p className="text-xs text-[#586e75]">
              Riwayat pesanan terbaru. Mengubah status ke Dibatalkan akan mengembalikan stok otomatis.
            </p>
          </div>
          {hasOrderFilters && (
            <button
              type="button"
              onClick={() => {
                setChannelFilter("");
                setStatusFilter("");
              }}
              className="min-h-9 px-3 rounded-md text-xs font-semibold text-[#b54012] hover:bg-[#b54012]/10 inline-flex items-center gap-1 self-start sm:self-auto"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Filter</span>
            </button>
          )}
        </div>

        {/* Filter Bar */}
        <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter kanal">
            {CHANNEL_FILTER_OPTIONS.map((opt) => {
              const active = channelFilter === opt.value;
              return (
                <button
                  key={opt.value || "all-channel"}
                  type="button"
                  onClick={() => setChannelFilter(opt.value)}
                  className={
                    active
                      ? "min-h-9 px-3 rounded-md text-xs font-semibold bg-[#073642] text-[#fdf6e3]"
                      : "min-h-9 px-3 rounded-md text-xs font-medium border border-[#dcd4be] bg-[#fdf6e3] text-[#586e75] hover:bg-[#eee8d5] hover:text-[#073642]"
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter status">
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt.value;
              return (
                <button
                  key={opt.value || "all-status"}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={
                    active
                      ? "min-h-9 px-3 rounded-md text-xs font-semibold bg-[#b54012] text-[#fdf6e3]"
                      : "min-h-9 px-3 rounded-md text-xs font-medium border border-[#dcd4be] bg-[#fdf6e3] text-[#586e75] hover:bg-[#eee8d5] hover:text-[#073642]"
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Orders List States */}
        {loadingOrders ? (
          <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] divide-y divide-[#dcd4be] animate-pulse">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="p-4 flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-40 rounded bg-[#eee8d5]" />
                  <div className="h-3 w-56 rounded bg-[#eee8d5]" />
                </div>
                <div className="h-6 w-24 rounded bg-[#eee8d5]" />
              </div>
            ))}
          </div>
        ) : ordersError ? (
          <div className="rounded-lg border border-[#be2523]/30 bg-[#fefbf3] p-5 space-y-3">
            <p className="text-sm font-semibold text-[#be2523]">{ordersError}</p>
            <Button
              type="button"
              variant="outline"
              onClick={loadOrders}
              className="min-h-11 rounded-md border-[#dcd4be]"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Coba Lagi
            </Button>
          </div>
        ) : orders.length > 0 ? (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>No. Transaksi & Waktu</TableHead>
                    <TableHead>Kanal & Pembeli</TableHead>
                    <TableHead>Item Dibeli</TableHead>
                    <TableHead>Omzet Kotor</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Ubah Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((order) => {
                    const statusMeta = getStatusMeta(order.status);
                    const channelMeta = getChannelMeta(order.channel);
                    const isCancelled = order.status === "cancelled";

                    return (
                      <TableRow key={order.id} className={isCancelled ? "opacity-70" : undefined}>
                        <TableCell>
                          <p className="font-mono text-xs font-semibold text-[#073642]">
                            {order.order_number}
                          </p>
                          <p className="text-[11px] text-[#586e75] tabular-nums">
                            {formatDateTimeWIB(order.created_at)}
                          </p>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline" className={channelMeta.className}>
                                {channelMeta.label}
                              </Badge>
                              {order.payment_method && (
                                <Badge
                                  variant="outline"
                                  className="rounded-md bg-[#fdf6e3] text-[#073642] border-[#dcd4be] text-[11px]"
                                >
                                  {order.payment_provider === "personal_qris"
                                    ? "QRIS Pribadi (Cek Manual)"
                                    : order.payment_method}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs font-medium text-[#073642]">
                              {order.customer_name || "Pelanggan Umum"}
                            </p>
                            {order.note && (
                              <p className="text-[11px] text-[#586e75] line-clamp-1">{order.note}</p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <ul className="space-y-0.5 text-xs text-[#073642]">
                            {order.items.slice(0, 3).map((item) => (
                              <li key={item.id} className="truncate max-w-xs">
                                <span className="font-medium">{item.product_name_snapshot}</span>
                                {item.variant_name_snapshot && (
                                  <span className="text-[#586e75]"> ({item.variant_name_snapshot})</span>
                                )}{" "}
                                <span className="text-[#586e75] tabular-nums">x{item.quantity}</span>
                              </li>
                            ))}
                            {order.items.length > 3 && (
                              <li className="text-[11px] text-[#586e75]">
                                +{order.items.length - 3} item lainnya
                              </li>
                            )}
                          </ul>
                        </TableCell>
                        <TableCell className="tabular-nums font-semibold text-[#073642]">
                          {formatRupiah(order.gross_total)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={statusMeta.className}>
                            {statusMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {isCancelled ? (
                            <span className="text-xs text-[#586e75]">Stok dikembalikan</span>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-2">
                              {order.status === "pending" && order.payment_provider === "personal_qris" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={updatingOrderId === order.id}
                                  onClick={() => handleStatusChange(order, "paid")}
                                  className="h-10 rounded-md bg-[#596b00] px-3 text-xs text-[#fdf6e3] hover:bg-[#4c5c00]"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                  Tandai Lunas
                                </Button>
                              )}
                              <select
                                aria-label={`Ubah status ${order.order_number}`}
                                value={order.status}
                                disabled={updatingOrderId === order.id}
                                onChange={(e) =>
                                  handleStatusChange(order, e.target.value as OrderStatus)
                                }
                                className="h-10 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-2.5 text-xs font-medium text-[#073642] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
                              >
                                <option value="pending">Menunggu</option>
                                <option value="paid">Lunas</option>
                                <option value="completed">Selesai</option>
                                <option value="cancelled">Batalkan (Kembalikan Stok)</option>
                              </select>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-3">
              {orders.map((order) => {
                const statusMeta = getStatusMeta(order.status);
                const channelMeta = getChannelMeta(order.channel);
                const isCancelled = order.status === "cancelled";

                return (
                  <article
                    key={order.id}
                    className={`rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 space-y-3 ${
                      isCancelled ? "opacity-75" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-[#073642]">
                          {order.order_number}
                        </p>
                        <p className="text-[11px] text-[#586e75] tabular-nums">
                          {formatDateTimeWIB(order.created_at)}
                        </p>
                      </div>
                      <Badge variant="outline" className={`${statusMeta.className} shrink-0`}>
                        {statusMeta.label}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Badge variant="outline" className={channelMeta.className}>
                        {channelMeta.label}
                      </Badge>
                      {order.payment_method && (
                        <Badge
                          variant="outline"
                          className="rounded-md bg-[#fdf6e3] text-[#073642] border-[#dcd4be] text-[11px]"
                        >
                          {order.payment_provider === "personal_qris"
                            ? "QRIS Pribadi (Cek Manual)"
                            : order.payment_method}
                        </Badge>
                      )}
                      <span className="font-medium text-[#073642]">
                        {order.customer_name || "Pelanggan Umum"}
                      </span>
                    </div>

                    <ul className="space-y-1 border-t border-[#dcd4be] pt-2.5 text-xs">
                      {order.items.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-2">
                          <span className="text-[#073642] truncate">
                            {item.product_name_snapshot}
                            {item.variant_name_snapshot ? ` (${item.variant_name_snapshot})` : ""}{" "}
                            <span className="text-[#586e75]">x{item.quantity}</span>
                          </span>
                          <span className="text-[#586e75] tabular-nums shrink-0">
                            {formatRupiah(item.subtotal)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <div className="flex items-center justify-between gap-3 border-t border-[#dcd4be] pt-3">
                      <div>
                        <p className="text-[11px] text-[#586e75]">Omzet Kotor</p>
                        <p className="text-sm font-bold text-[#073642] tabular-nums">
                          {formatRupiah(order.gross_total)}
                        </p>
                      </div>

                      {!isCancelled ? (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {order.status === "pending" && order.payment_provider === "personal_qris" && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={updatingOrderId === order.id}
                              onClick={() => handleStatusChange(order, "paid")}
                              className="h-11 rounded-md bg-[#596b00] px-3 text-xs text-[#fdf6e3] hover:bg-[#4c5c00]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                              Tandai Lunas
                            </Button>
                          )}
                          <select
                            aria-label={`Ubah status ${order.order_number}`}
                            value={order.status}
                            disabled={updatingOrderId === order.id}
                            onChange={(e) =>
                              handleStatusChange(order, e.target.value as OrderStatus)
                            }
                            className="h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3 text-xs font-medium text-[#073642]"
                          >
                            <option value="pending">Menunggu</option>
                            <option value="paid">Lunas</option>
                            <option value="completed">Selesai</option>
                            <option value="cancelled">Batalkan</option>
                          </select>
                        </div>
                      ) : (
                        <span className="text-xs text-[#586e75]">Stok dikembalikan</span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3] py-10 px-6 text-center space-y-3">
            <Receipt className="h-7 w-7 text-[#586e75] mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#073642]">
                {hasOrderFilters
                  ? "Tidak ada transaksi yang cocok dengan filter"
                  : "Belum ada transaksi dalam daftar"}
              </p>
              <p className="text-xs text-[#586e75]">
                {hasOrderFilters
                  ? "Coba ubah filter kanal atau status transaksi Anda."
                  : "Klik tombol Catat Transaksi untuk mencatat penjualan pertama."}
              </p>
            </div>
            {hasOrderFilters && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setChannelFilter("");
                  setStatusFilter("");
                }}
                className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3]"
              >
                <RotateCcw className="h-4 w-4 mr-2" />
                Reset Filter
              </Button>
            )}
          </div>
        )}
      </section>

      {/* Modal 1: Catat Transaksi */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6 sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Catat Transaksi Baru</DialogTitle>
            <DialogDescription className="text-[#586e75]">
              Pilih kanal penjualan dan produk yang dibeli. Stok produk atau varian akan otomatis berkurang setelah disimpan.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitOrder} className="space-y-5 pt-2">
            {createError && (
              <Alert variant="error" title="Periksa data transaksi" description={createError} />
            )}

            {/* Channel + Status */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Kanal Penjualan *</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderChannel("offline")}
                    className={
                      orderChannel === "offline"
                        ? "min-h-11 rounded-md bg-[#b54012] text-[#fdf6e3] text-xs font-semibold transition-colors"
                        : "min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-[#073642] text-xs font-medium hover:bg-[#eee8d5]"
                    }
                  >
                    Offline / Kasir
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderChannel("online")}
                    className={
                      orderChannel === "online"
                        ? "min-h-11 rounded-md bg-[#1b6e68] text-[#fdf6e3] text-xs font-semibold transition-colors"
                        : "min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-[#073642] text-xs font-medium hover:bg-[#eee8d5]"
                    }
                  >
                    Online
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="order-status">Status Transaksi *</Label>
                <select
                  id="order-status"
                  value={orderStatus}
                  onChange={(e) =>
                    setOrderStatus(e.target.value as Exclude<OrderStatus, "cancelled">)
                  }
                  className="h-11 w-full rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3 text-sm text-[#073642] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
                >
                  {CREATE_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Customer & Note */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="order-customer">Nama Pembeli (Opsional)</Label>
                <Input
                  id="order-customer"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Pelanggan umum"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="order-phone">Nomor WhatsApp Pembeli (Opsional)</Label>
                <Input
                  id="order-phone"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="08xxxxxxxxxx"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
                <p className="text-[11px] text-[#586e75]">
                  Jika diisi, nota transaksi otomatis dikirim ke WhatsApp pembeli.
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="order-note">Catatan (Opsional)</Label>
                <Input
                  id="order-note"
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder="Metode bayar atau keterangan singkat"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-3 border-t border-[#dcd4be] pt-4">
              <div className="flex items-center justify-between gap-2">
                <Label>Daftar Item Produk *</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddLine}
                  disabled={loadingCatalog || catalogProducts.length === 0}
                  className="min-h-9 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Tambah Item
                </Button>
              </div>

              {loadingCatalog ? (
                <div className="h-20 rounded-md bg-[#eee8d5] animate-pulse" />
              ) : catalogError ? (
                <Alert variant="error" title="Gagal memuat produk" description={catalogError} />
              ) : catalogProducts.length === 0 ? (
                <div className="rounded-md border border-dashed border-[#dcd4be] bg-[#fdf6e3] p-4 text-xs text-[#586e75] space-y-2">
                  <p>Anda belum memiliki produk aktif di katalog. Tambahkan produk terlebih dahulu.</p>
                  <Link
                    href="/dashboard/produk?action=add"
                    className="inline-flex items-center font-semibold text-[#1b6e68] hover:underline"
                  >
                    Buka Menu Produk & Stok
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  {computedLines.map((line, index) => (
                    <div
                      key={line.key}
                      className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#586e75]">
                          Item #{index + 1}
                        </span>
                        {computedLines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.key)}
                            aria-label={`Hapus item ${index + 1}`}
                            className="min-h-8 px-2 rounded text-xs text-[#be2523] hover:bg-[#be2523]/10 inline-flex items-center gap-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>

                      <div className="grid sm:grid-cols-12 gap-3">
                        <div className={line.activeVariants.length > 0 ? "sm:col-span-5" : "sm:col-span-8"}>
                          <label className="sr-only" htmlFor={`line-prod-${line.key}`}>
                            Produk
                          </label>
                          <select
                            id={`line-prod-${line.key}`}
                            required
                            value={line.productId}
                            onChange={(e) =>
                              handleLineChange(line.key, "productId", e.target.value)
                            }
                            className="h-11 w-full rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3 text-xs text-[#073642]"
                          >
                            <option value="">Pilih produk...</option>
                            {catalogProducts.map((prod) => (
                              <option key={prod.id} value={String(prod.id)}>
                                {prod.name} ({formatRupiah(prod.promo_price ?? prod.price)} · stok{" "}
                                {prod.stock})
                              </option>
                            ))}
                          </select>
                        </div>

                        {line.activeVariants.length > 0 && (
                          <div className="sm:col-span-4">
                            <label className="sr-only" htmlFor={`line-var-${line.key}`}>
                              Varian
                            </label>
                            <select
                              id={`line-var-${line.key}`}
                              value={line.variantId}
                              onChange={(e) =>
                                handleLineChange(line.key, "variantId", e.target.value)
                              }
                              className="h-11 w-full rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3 text-xs text-[#073642]"
                            >
                              <option value="">Tanpa varian (Stok utama)</option>
                              {line.activeVariants.map((variant) => (
                                <option key={variant.id} value={String(variant.id)}>
                                  {variant.name}{" "}
                                  {variant.price_delta !== 0
                                    ? `(${variant.price_delta > 0 ? "+" : ""}${formatRupiah(
                                        variant.price_delta
                                      )}) `
                                    : ""}
                                  · stok {variant.stock}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className={line.activeVariants.length > 0 ? "sm:col-span-3" : "sm:col-span-4"}>
                          <label className="sr-only" htmlFor={`line-qty-${line.key}`}>
                            Jumlah
                          </label>
                          <Input
                            id={`line-qty-${line.key}`}
                            type="number"
                            min={1}
                            step={1}
                            required
                            value={line.quantity}
                            onChange={(e) =>
                              handleLineChange(line.key, "quantity", e.target.value)
                            }
                            placeholder="Qty"
                            className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be] text-xs"
                          />
                        </div>
                      </div>

                      {line.product && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span
                            className={
                              line.exceedsStock
                                ? "text-[#be2523] font-semibold"
                                : "text-[#586e75] tabular-nums"
                            }
                          >
                            {line.exceedsStock
                              ? `Stok tidak cukup! Tersedia ${line.availableStock} pcs.`
                              : `Harga satuan: ${formatRupiah(line.unitPrice)} · Stok tersedia: ${line.availableStock} pcs`}
                          </span>
                          <span className="font-semibold text-[#073642] tabular-nums">
                            Subtotal: {formatRupiah(line.subtotal)}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Live Total Summary */}
            <div className="rounded-md border border-[#dcd4be] bg-[#eee8d5]/80 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#073642]">Total Omzet Kotor</p>
                <p className="text-[11px] text-[#586e75]">
                  Stok produk/varian akan otomatis dipotong saat disimpan.
                </p>
              </div>
              <p className="text-xl font-bold text-[#073642] tabular-nums">
                {formatRupiah(draftGrossTotal)}
              </p>
            </div>

            <DialogFooter className="pt-2 gap-2 bg-transparent border-t-0 mx-0 mb-0 p-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateModalOpen(false)}
                className="min-h-11 rounded-md border-[#dcd4be]"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={submittingOrder || catalogProducts.length === 0}
                className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3]"
              >
                <CheckCircle2 className="h-4 w-4 mr-2" />
                {submittingOrder ? "Menyimpan..." : "Simpan Transaksi"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal 2: Konfirmasi Batalkan Transaksi */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6 sm:max-w-md">
          {cancelTarget && (
            <>
              <DialogHeader>
                <DialogTitle>Batalkan Transaksi {cancelTarget.order_number}?</DialogTitle>
                <DialogDescription className="text-[#586e75] leading-relaxed">
                  Membatalkan transaksi senilai{" "}
                  <strong className="text-[#073642]">
                    {formatRupiah(cancelTarget.gross_total)}
                  </strong>{" "}
                  akan otomatis mengembalikan stok produk atau varian yang sebelumnya terpotong dan mengeluarkannya dari perhitungan omzet kotor.
                </DialogDescription>
              </DialogHeader>

              <DialogFooter className="pt-2 gap-2 bg-transparent border-t-0 mx-0 mb-0 p-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCancelTarget(null)}
                  className="min-h-11 rounded-md border-[#dcd4be]"
                >
                  Kembali
                </Button>
                <Button
                  type="button"
                  disabled={cancellingOrder}
                  onClick={handleConfirmCancelOrder}
                  className="min-h-11 px-5 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90"
                >
                  {cancellingOrder ? "Membatalkan..." : "Ya, Batalkan & Kembalikan Stok"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function TransaksiPage() {
  return (
    <Suspense fallback={<TransaksiSkeleton />}>
      <TransaksiPageContent />
    </Suspense>
  );
}
