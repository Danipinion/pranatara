"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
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
  type PublicOrderCreateResult,
  type PublicStoreProfile,
} from "@/lib/api";
import {
  type CartLineItem,
  formatRupiah,
  humanizeDeliveryOption,
  humanizePaymentMethod,
} from "./storefront-utils";

interface StoreCartDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  store: PublicStoreProfile;
  primaryColor: string;
  items: CartLineItem[];
  onUpdateQuantity: (key: string, nextQty: number) => void;
  onRemoveItem: (key: string) => void;
  onClearCart: () => void;
  onOrderCreated: () => void;
}

export function StoreCartDialog({
  open,
  onOpenChange,
  store,
  primaryColor,
  items,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onOrderCreated,
}: StoreCartDialogProps) {
  const paymentOptions = useMemo(
    () => (store.ai_payment_methods || []).map(humanizePaymentMethod),
    [store.ai_payment_methods]
  );
  const deliveryOptions = useMemo(
    () => (store.ai_delivery_options || []).map(humanizeDeliveryOption),
    [store.ai_delivery_options]
  );

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [deliveryOption, setDeliveryOption] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<PublicOrderCreateResult | null>(null);

  useEffect(() => {
    if (paymentOptions.length > 0 && !paymentMethod) {
      setPaymentMethod(paymentOptions[0]);
    }
  }, [paymentOptions, paymentMethod]);

  useEffect(() => {
    if (deliveryOptions.length > 0 && !deliveryOption) {
      setDeliveryOption(deliveryOptions[0]);
    }
  }, [deliveryOptions, deliveryOption]);

  const totalItems = items.reduce((acc, item) => acc + item.quantity, 0);
  const grandTotal = items.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0);

  const needsAddress =
    deliveryOption !== "" && !deliveryOption.toLowerCase().includes("ambil di toko");

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0 || submitting) return;

    const cleanName = customerName.trim();
    if (cleanName.length < 2) {
      toast.error("Masukkan nama pembeli minimal 2 karakter.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiFetch<PublicOrderCreateResult>(
        `/api/v1/stores/public/${encodeURIComponent(store.slug)}/orders`,
        {
          method: "POST",
          body: JSON.stringify({
            customer_name: cleanName,
            customer_phone: customerPhone.trim() || null,
            payment_method: paymentMethod || null,
            delivery_option: deliveryOption || null,
            delivery_address: needsAddress ? deliveryAddress.trim() || null : null,
            note: note.trim() || null,
            items: items.map((item) => ({
              product_id: item.productId,
              variant_id: item.variantId,
              quantity: item.quantity,
            })),
          }),
        },
        false
      );
      setReceipt(result);
      onClearCart();
      onOrderCreated();
      toast.success("Pesanan berhasil dikirim ke toko.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Pesanan belum dapat diproses.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen && !submitting) {
      if (receipt) {
        setReceipt(null);
        setNote("");
      }
      onOpenChange(false);
    } else {
      onOpenChange(nextOpen);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-xl max-h-[90vh] overflow-y-auto">
        {receipt ? (
          <>
            <DialogHeader>
              <div className="flex items-center gap-2.5 text-[#596b00] mb-1">
                <CheckCircle2 className="h-6 w-6" />
                <DialogTitle className="text-lg font-semibold text-[#073642]">
                  Pesanan Berhasil Dibuat
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs text-[#586e75]">
                Pesanan Anda sudah tercatat di sistem {store.name}. Simpan nomor pesanan di bawah ini.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#586e75]">Nomor Pesanan</span>
                  <span className="font-mono font-semibold text-[#073642]">
                    {receipt.order_number}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#586e75]">Status</span>
                  <span className="rounded bg-[#856400]/15 px-2 py-0.5 font-medium text-[#856400]">
                    Menunggu Konfirmasi Toko
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] divide-y divide-[#dcd4be]">
                {receipt.items.map((item, idx) => (
                  <div
                    key={`${item.product_id}-${item.variant_id}-${idx}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#073642] truncate">
                        {item.product_name}
                        {item.variant_name ? ` (${item.variant_name})` : ""}
                      </p>
                      <p className="text-[#586e75] tabular-nums">
                        {item.quantity} x {formatRupiah(item.unit_price)}
                      </p>
                    </div>
                    <span className="font-semibold text-[#073642] tabular-nums shrink-0">
                      {formatRupiah(item.subtotal)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between px-4 py-3 text-sm font-bold text-[#073642]">
                  <span>Total Pesanan</span>
                  <span className="tabular-nums" style={{ color: primaryColor }}>
                    {formatRupiah(receipt.gross_total)}
                  </span>
                </div>
              </div>
            </div>

            <DialogFooter className="flex-col sm:flex-row gap-2.5 bg-[#eee8d5]/60 border-t border-[#dcd4be]">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleClose(false)}
                className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
              >
                Kembali ke Toko
              </Button>
              {receipt.whatsapp_url && (
                <a
                  href={receipt.whatsapp_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium text-[#fdf6e3] hover:opacity-95"
                  style={{ backgroundColor: primaryColor }}
                >
                  <MessageCircle className="h-4 w-4" />
                  Kirim Konfirmasi ke WhatsApp
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmitOrder} className="space-y-5">
            <DialogHeader>
              <DialogTitle className="text-lg font-semibold text-[#073642] flex items-center gap-2">
                <ShoppingBag className="h-5 w-5" style={{ color: primaryColor }} />
                Keranjang Belanja ({totalItems})
              </DialogTitle>
              <DialogDescription className="text-xs text-[#586e75]">
                Periksa pesanan Anda lalu lengkapi data singkat untuk mengirim pesanan ke {store.name}.
              </DialogDescription>
            </DialogHeader>

            {items.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fdf6e3] py-10 px-4 text-center space-y-2">
                <ShoppingBag className="h-8 w-8 mx-auto text-[#586e75]/60" />
                <p className="text-sm font-medium text-[#073642]">Keranjang masih kosong</p>
                <p className="text-xs text-[#586e75]">
                  Pilih produk atau layanan dari halaman toko untuk mulai memesan.
                </p>
              </div>
            ) : (
              <>
                {/* Line items */}
                <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] divide-y divide-[#dcd4be]">
                  {items.map((item) => (
                    <div
                      key={item.key}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#073642] truncate">
                          {item.productName}
                        </p>
                        {item.variantName && (
                          <p className="text-xs text-[#586e75]">Varian: {item.variantName}</p>
                        )}
                        <p className="text-xs font-medium tabular-nums mt-0.5" style={{ color: primaryColor }}>
                          {formatRupiah(item.unitPrice)}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2.5">
                        <div className="inline-flex items-center rounded-md border border-[#dcd4be] bg-[#fefbf3]">
                          <button
                            type="button"
                            aria-label="Kurangi"
                            onClick={() => onUpdateQuantity(item.key, item.quantity - 1)}
                            className="flex h-9 w-9 items-center justify-center text-[#073642] hover:bg-[#eee8d5]"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-8 text-center text-xs font-semibold tabular-nums text-[#073642]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label="Tambah"
                            disabled={!item.allowPreorder && item.quantity >= item.maxStock}
                            onClick={() => onUpdateQuantity(item.key, item.quantity + 1)}
                            className="flex h-9 w-9 items-center justify-center text-[#073642] hover:bg-[#eee8d5] disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label="Hapus item"
                          onClick={() => onRemoveItem(item.key)}
                          className="flex h-9 w-9 items-center justify-center rounded-md text-[#be2523] hover:bg-[#be2523]/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="flex items-center justify-between px-4 py-3 bg-[#eee8d5]/50">
                    <span className="text-sm font-semibold text-[#073642]">Total Sementara</span>
                    <span className="text-base font-bold tabular-nums" style={{ color: primaryColor }}>
                      {formatRupiah(grandTotal)}
                    </span>
                  </div>
                </div>

                {/* Buyer details */}
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="checkout-name">Nama Anda *</Label>
                      <Input
                        id="checkout-name"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Nama lengkap"
                        className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="checkout-phone">Nomor WhatsApp (Opsional)</Label>
                      <Input
                        id="checkout-phone"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="08xxxxxxxxxx"
                        className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                      />
                    </div>
                  </div>

                  {paymentOptions.length > 0 && (
                    <div className="space-y-1.5">
                      <Label>Metode Pembayaran</Label>
                      <div className="flex flex-wrap gap-2">
                        {paymentOptions.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setPaymentMethod(opt)}
                            className={`min-h-10 rounded-md border px-3 text-xs font-medium transition-colors ${
                              paymentMethod === opt
                                ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                                : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {deliveryOptions.length > 0 && (
                    <div className="space-y-1.5">
                      <Label>Pengiriman / Pengambilan</Label>
                      <div className="flex flex-wrap gap-2">
                        {deliveryOptions.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setDeliveryOption(opt)}
                            className={`min-h-10 rounded-md border px-3 text-xs font-medium transition-colors ${
                              deliveryOption === opt
                                ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                                : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {needsAddress && (
                    <div className="space-y-1.5">
                      <Label htmlFor="checkout-address">Alamat Pengiriman</Label>
                      <Textarea
                        id="checkout-address"
                        rows={2}
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="Alamat lengkap tujuan"
                        className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="checkout-note">Catatan (Opsional)</Label>
                    <Input
                      id="checkout-note"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Catatan tambahan"
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                  </div>
                </div>
              </>
            )}

            <DialogFooter className="flex-col sm:flex-row gap-2.5 bg-[#eee8d5]/60 border-t border-[#dcd4be]">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => handleClose(false)}
                className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
              >
                Tutup
              </Button>
              {items.length > 0 && (
                <Button
                  type="submit"
                  disabled={submitting}
                  className="min-h-11 flex-1 rounded-md text-[#fdf6e3] hover:opacity-95"
                  style={{ backgroundColor: primaryColor }}
                >
                  {submitting ? (
                    <>
                      <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                      Mengirim Pesanan...
                    </>
                  ) : (
                    `Buat Pesanan (${formatRupiah(grandTotal)})`
                  )}
                </Button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
