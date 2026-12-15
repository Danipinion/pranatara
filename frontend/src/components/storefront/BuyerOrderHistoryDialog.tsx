"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  QrCode,
  Receipt,
  RefreshCw,
  Trash2,
} from "lucide-react";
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
  type PublicOrderStatusResult,
  type PublicOrdersBatchStatusResult,
  type PublicStoreProfile,
} from "@/lib/api";
import { QrisPaymentPanel } from "./QrisPaymentPanel";
import {
  type StoredBuyerOrder,
  loadBuyerOrders,
  mergeBuyerOrderStatuses,
  removeBuyerOrder,
  saveBuyerOrder,
} from "./buyer-orders";
import { formatRupiah } from "./storefront-utils";

interface BuyerOrderHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  store: PublicStoreProfile;
  primaryColor: string;
  orders: StoredBuyerOrder[];
  onOrdersChange: (next: StoredBuyerOrder[]) => void;
  onStoreOrdersSynced?: () => void;
}

function getOrderStatusMeta(status: string) {
  switch (status) {
    case "paid":
      return {
        label: "Lunas",
        className: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      };
    case "completed":
      return {
        label: "Selesai",
        className: "bg-[#1b6e68]/15 text-[#1b6e68] border-[#1b6e68]/30",
      };
    case "cancelled":
      return {
        label: "Dibatalkan",
        className: "bg-[#be2523]/12 text-[#be2523] border-[#be2523]/30",
      };
    default:
      return {
        label: "Menunggu",
        className: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
      };
  }
}

function formatDateTimeWib(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return `${date.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} WIB`;
}

export function BuyerOrderHistoryDialog({
  open,
  onOpenChange,
  store,
  primaryColor,
  orders,
  onOrdersChange,
  onStoreOrdersSynced,
}: BuyerOrderHistoryDialogProps) {
  const [syncing, setSyncing] = useState(false);
  const [payingOrder, setPayingOrder] = useState<StoredBuyerOrder | null>(null);

  const syncAllStatuses = useCallback(async () => {
    const current = loadBuyerOrders(store.slug);
    if (current.length === 0) return;
    setSyncing(true);
    try {
      const numbers = current.map((o) => o.order_number).join(",");
      const resp = await apiFetch<PublicOrdersBatchStatusResult>(
        `/api/v1/stores/public/${encodeURIComponent(store.slug)}/orders/status?order_numbers=${encodeURIComponent(numbers)}`,
        {},
        false
      );
      const mapped: StoredBuyerOrder[] = (resp.orders || []).map((o) => ({
        order_id: o.order_id,
        order_number: o.order_number,
        status: o.status,
        gross_total: o.gross_total,
        payment_method: o.payment_method ?? null,
        customer_name: o.customer_name ?? null,
        items: o.items || [],
        qris: o.qris ?? null,
        whatsapp_url: o.whatsapp_url ?? null,
        paid_at: o.paid_at ?? null,
        created_at: o.created_at,
      }));
      const merged = mergeBuyerOrderStatuses(store.slug, mapped);
      onOrdersChange(merged);
    } catch {
      // keep locally cached orders
    } finally {
      setSyncing(false);
    }
  }, [store.slug, onOrdersChange]);

  useEffect(() => {
    if (open) {
      setPayingOrder(null);
      void syncAllStatuses();
    }
  }, [open, syncAllStatuses]);

  const handleQrisPaid = (updated: PublicOrderStatusResult) => {
    const updatedOrder: StoredBuyerOrder = {
      order_id: updated.order_id,
      order_number: updated.order_number,
      status: updated.status,
      gross_total: updated.gross_total,
      payment_method: updated.payment_method ?? "QRIS",
      customer_name: updated.customer_name ?? null,
      items: updated.items || [],
      qris: updated.qris ?? null,
      whatsapp_url: updated.whatsapp_url ?? null,
      paid_at: updated.paid_at,
      created_at: updated.created_at,
    };
    const next = saveBuyerOrder(store.slug, updatedOrder);
    onOrdersChange(next);
    setPayingOrder(null);
    onStoreOrdersSynced?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-xl max-h-[90vh] overflow-y-auto">
        {payingOrder ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-lg font-semibold text-[#073642] flex items-center gap-2">
                <QrCode className="h-5 w-5 text-[#b54012]" />
                Selesaikan Pembayaran QRIS
              </DialogTitle>
              <DialogDescription className="text-xs text-[#586e75]">
                {payingOrder.qris?.mode === "personal_manual"
                  ? "QRIS sudah mengunci nominal tagihan pesanan Anda. Setelah bayar, toko akan memverifikasi mutasi masuk."
                  : "Pesanan Anda akan langsung berstatus lunas dan masuk ke admin toko setelah QRIS dibayar."}
              </DialogDescription>
            </DialogHeader>

            <QrisPaymentPanel
              slug={store.slug}
              storeName={store.name}
              orderNumber={payingOrder.order_number}
              grossTotal={payingOrder.gross_total}
              initialQris={payingOrder.qris}
              primaryColor={primaryColor}
              onPaid={handleQrisPaid}
            />

            <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be]">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPayingOrder(null)}
                className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
              >
                Kembali ke Riwayat
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <div className="flex items-center justify-between gap-2 pr-6">
                <DialogTitle className="text-lg font-semibold text-[#073642] flex items-center gap-2">
                  <Receipt className="h-5 w-5" style={{ color: primaryColor }} />
                  Riwayat Pesanan Saya
                </DialogTitle>
                {orders.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={syncing}
                    onClick={() => void syncAllStatuses()}
                    className="min-h-9 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs px-3"
                  >
                    {syncing ? (
                      <Spinner size="sm" />
                    ) : (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                        Perbarui
                      </>
                    )}
                  </Button>
                )}
              </div>
              <DialogDescription className="text-xs text-[#586e75]">
                Riwayat pesanan di {store.name} tersimpan otomatis di peramban Anda tanpa perlu login.
              </DialogDescription>
            </DialogHeader>

            {orders.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fdf6e3] py-10 px-4 text-center space-y-2">
                <Receipt className="h-8 w-8 mx-auto text-[#586e75]/60" />
                <p className="text-sm font-medium text-[#073642]">
                  Belum ada riwayat pesanan di toko ini
                </p>
                <p className="text-xs text-[#586e75]">
                  Setelah Anda membuat pesanan, struk dan status terbarunya akan otomatis tersimpan di sini.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((order) => {
                  const statusMeta = getOrderStatusMeta(order.status);
                  const canResumeQris =
                    order.status === "pending" &&
                    Boolean(order.qris || (order.payment_method || "").toLowerCase().includes("qris"));

                  return (
                    <div
                      key={order.order_number}
                      className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[#073642]">
                              {order.order_number}
                            </span>
                            {order.payment_method && (
                              <span className="rounded border border-[#dcd4be] bg-[#fefbf3] px-2 py-0.5 text-[10px] font-medium text-[#586e75]">
                                {order.payment_method}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#586e75] inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatDateTimeWib(order.created_at)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusMeta.className}`}
                          >
                            {order.status === "paid" || order.status === "completed" ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : null}
                            {statusMeta.label}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onOrdersChange(removeBuyerOrder(store.slug, order.order_number))
                            }
                            aria-label="Hapus dari riwayat perangkat"
                            className="flex h-7 w-7 items-center justify-center rounded text-[#586e75] hover:bg-[#eee8d5] hover:text-[#be2523]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1 text-xs text-[#073642]">
                        {order.items.map((it, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2">
                            <span className="truncate text-[#586e75]">
                              {it.product_name}
                              {it.variant_name ? ` (${it.variant_name})` : ""} x{it.quantity}
                            </span>
                            <span className="tabular-nums font-medium shrink-0">
                              {formatRupiah(it.subtotal)}
                            </span>
                          </div>
                        ))}
                        <div className="flex items-center justify-between pt-2 border-t border-[#dcd4be] font-semibold">
                          <span>Total</span>
                          <span className="tabular-nums" style={{ color: primaryColor }}>
                            {formatRupiah(order.gross_total)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        {canResumeQris && (
                          <Button
                            type="button"
                            onClick={() => setPayingOrder(order)}
                            className="min-h-9 rounded-md px-3.5 text-xs font-semibold text-[#fdf6e3]"
                            style={{ backgroundColor: primaryColor }}
                          >
                            <QrCode className="h-3.5 w-3.5 mr-1.5" />
                            Bayar QRIS Sekarang
                          </Button>
                        )}
                        {order.whatsapp_url && (
                          <a
                            href={order.whatsapp_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3 text-xs font-medium text-[#073642] hover:bg-[#eee8d5]"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp Toko
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be]">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
              >
                Tutup
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
