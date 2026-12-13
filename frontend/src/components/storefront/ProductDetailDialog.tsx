"use client";

import { useEffect, useState } from "react";
import {
  Check,
  MessageCircle,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Tag,
} from "lucide-react";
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
import type { PublicProductItem, PublicProductVariant, PublicStoreProfile } from "@/lib/api";
import {
  buildWhatsAppUrl,
  formatRupiah,
  getDiscountPercent,
  getVariantEffectivePrice,
} from "./storefront-utils";

interface ProductDetailDialogProps {
  product: PublicProductItem | null;
  store: PublicStoreProfile;
  primaryColor: string;
  onClose: () => void;
  onAddToCart: (
    product: PublicProductItem,
    variant: PublicProductVariant | null,
    quantity: number
  ) => void;
}

export function ProductDetailDialog({
  product,
  store,
  primaryColor,
  onClose,
  onAddToCart,
}: ProductDetailDialogProps) {
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (!product) return;
    setQuantity(1);
    if (product.variants && product.variants.length > 0) {
      const firstAvailable = product.variants.find((v) => v.stock > 0) || product.variants[0];
      setSelectedVariantId(firstAvailable.id);
    } else {
      setSelectedVariantId(null);
    }
  }, [product]);

  if (!product) return null;

  const allowPreorder = store.ai_oos_behavior === "allow_preorder";
  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? null;

  const availableStock = selectedVariant ? selectedVariant.stock : product.stock;
  const isOutOfStock = availableStock <= 0;
  const canOrder = !isOutOfStock || allowPreorder;
  const maxQty = isOutOfStock && allowPreorder ? 99 : Math.max(1, availableStock);

  const effectivePrice = getVariantEffectivePrice(product, selectedVariant);
  const normalPrice = Math.max(
    0,
    product.price + (selectedVariant ? selectedVariant.price_delta : 0)
  );
  const discountPct = getDiscountPercent(normalPrice, effectivePrice < normalPrice ? effectivePrice : null);

  const waMessage = `Halo ${store.name}, saya tertarik dengan ${product.name}${
    selectedVariant ? ` (varian ${selectedVariant.name})` : ""
  } seharga ${formatRupiah(effectivePrice)}. Apakah tersedia?`;
  const waUrl = buildWhatsAppUrl(store.whatsapp_number, waMessage);

  const handleAdd = () => {
    if (!canOrder) return;
    onAddToCart(product, selectedVariant, quantity);
    onClose();
  };

  return (
    <Dialog open={Boolean(product)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            {product.category && (
              <Badge
                variant="outline"
                className="rounded-md bg-[#eee8d5] text-[#073642] border-[#dcd4be] text-[11px]"
              >
                {product.category}
              </Badge>
            )}
            {discountPct !== null && (
              <Badge
                variant="outline"
                className="rounded-md bg-[#b54012]/12 text-[#b54012] border-[#b54012]/30 text-[11px]"
              >
                <Tag className="h-3 w-3 mr-1" />
                Hemat {discountPct}%
              </Badge>
            )}
          </div>
          <DialogTitle className="text-lg font-semibold text-[#073642] leading-snug">
            {product.name}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#586e75]">
            {product.sku ? `Kode: ${product.sku}` : store.name}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Product image */}
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-[#dcd4be] bg-[#eee8d5]/60">
            {product.image_url ? (
              <img
                src={product.image_url}
                alt={product.name}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#586e75]">
                <Package className="h-10 w-10 opacity-45" />
                <span className="text-xs">Foto produk belum tersedia</span>
              </div>
            )}
          </div>

          {/* Price & stock */}
          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-3.5">
            <div className="flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-bold" style={{ color: primaryColor }}>
                {formatRupiah(effectivePrice)}
              </span>
              {effectivePrice < normalPrice && (
                <span className="text-sm line-through text-[#586e75]">
                  {formatRupiah(normalPrice)}
                </span>
              )}
            </div>
            <div>
              {!isOutOfStock ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#596b00]/12 px-2.5 py-1 text-xs font-medium text-[#596b00]">
                  <Check className="h-3.5 w-3.5" />
                  Tersedia ({availableStock})
                </span>
              ) : allowPreorder ? (
                <span className="inline-flex items-center rounded-md bg-[#856400]/15 px-2.5 py-1 text-xs font-medium text-[#856400]">
                  Tersedia Pre-Order
                </span>
              ) : (
                <span className="inline-flex items-center rounded-md bg-[#be2523]/12 px-2.5 py-1 text-xs font-medium text-[#be2523]">
                  Stok Habis
                </span>
              )}
            </div>
          </div>

          {/* Description */}
          {product.description && (
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                Deskripsi
              </p>
              <p className="text-sm text-[#073642] leading-relaxed whitespace-pre-line">
                {product.description}
              </p>
            </div>
          )}

          {/* Variants */}
          {product.variants.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                Pilih Varian
              </p>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((variant) => {
                  const isSelected = variant.id === selectedVariantId;
                  const variantPrice = getVariantEffectivePrice(product, variant);
                  const disabled = variant.stock <= 0 && !allowPreorder;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setSelectedVariantId(variant.id);
                        setQuantity(1);
                      }}
                      className={`min-h-10 rounded-md border px-3 py-1.5 text-left text-xs transition-colors ${
                        disabled
                          ? "cursor-not-allowed border-[#dcd4be] bg-[#eee8d5]/50 text-[#586e75]/60 line-through"
                          : isSelected
                            ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                            : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                      }`}
                    >
                      <span className="font-medium">{variant.name}</span>
                      <span className="ml-1.5 opacity-80 tabular-nums">
                        ({formatRupiah(variantPrice)})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity */}
          {canOrder && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-sm font-medium text-[#073642]">Jumlah Pesanan</span>
              <div className="inline-flex items-center rounded-md border border-[#dcd4be] bg-[#fdf6e3]">
                <button
                  type="button"
                  aria-label="Kurangi jumlah"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-10 w-10 items-center justify-center text-[#073642] hover:bg-[#eee8d5] rounded-l-md"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-10 text-center text-sm font-semibold tabular-nums text-[#073642]">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Tambah jumlah"
                  onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                  className="flex h-10 w-10 items-center justify-center text-[#073642] hover:bg-[#eee8d5] rounded-r-md"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-col sm:flex-row gap-2.5 bg-[#eee8d5]/60 border-t border-[#dcd4be]">
          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-4 text-sm font-medium text-[#073642] hover:bg-[#eee8d5]"
            >
              <MessageCircle className="h-4 w-4" />
              Tanya via WhatsApp
            </a>
          )}
          <Button
            type="button"
            disabled={!canOrder}
            onClick={handleAdd}
            className="min-h-11 flex-1 rounded-md text-[#fdf6e3] hover:opacity-95"
            style={{ backgroundColor: canOrder ? primaryColor : "#586e75" }}
          >
            <ShoppingBag className="h-4 w-4 mr-2" />
            {canOrder
              ? `Tambah ke Keranjang (${formatRupiah(effectivePrice * quantity)})`
              : "Stok Sedang Habis"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
