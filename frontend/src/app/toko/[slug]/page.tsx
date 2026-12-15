"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Store as StoreIcon } from "lucide-react";
import { toast } from "sonner";
import { BuyerOrderHistoryDialog } from "@/components/storefront/BuyerOrderHistoryDialog";
import { ProductDetailDialog } from "@/components/storefront/ProductDetailDialog";
import { StoreAssistantWidget } from "@/components/storefront/StoreAssistantWidget";
import { StoreCartDialog } from "@/components/storefront/StoreCartDialog";
import { StorefrontRenderer } from "@/components/storefront/StorefrontRenderer";
import { type StoredBuyerOrder, loadBuyerOrders } from "@/components/storefront/buyer-orders";
import { normalizeCmsConfig } from "@/components/storefront/storefront-cms";
import {
  type CartLineItem,
  getCartItemKey,
  getVariantEffectivePrice,
} from "@/components/storefront/storefront-utils";
import { Spinner } from "@/components/ui/spinner";
import {
  ApiError,
  apiFetch,
  type PublicProductItem,
  type PublicProductVariant,
  type PublicStorefrontData,
} from "@/lib/api";

export default function PublicStorefrontPage() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";

  const [data, setData] = useState<PublicStorefrontData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedProduct, setSelectedProduct] = useState<PublicProductItem | null>(null);
  const [cartItems, setCartItems] = useState<CartLineItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [orderHistoryOpen, setOrderHistoryOpen] = useState(false);
  const [savedOrders, setSavedOrders] = useState<StoredBuyerOrder[]>([]);

  const loadStorefront = useCallback(async () => {
    if (!slug) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    setErrorMessage(null);
    try {
      const response = await apiFetch<PublicStorefrontData>(
        `/api/v1/stores/public/${encodeURIComponent(slug)}`,
        {},
        false
      );
      setData(response);
      setNotFound(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : "Halaman toko belum bisa dimuat saat ini."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadStorefront();
  }, [loadStorefront]);

  useEffect(() => {
    if (!slug) return;
    setSavedOrders(loadBuyerOrders(slug));
    try {
      const raw = window.localStorage.getItem(`pranatara_cart_${slug}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setCartItems(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    try {
      window.localStorage.setItem(`pranatara_cart_${slug}`, JSON.stringify(cartItems));
    } catch {
      // ignore storage errors
    }
  }, [slug, cartItems]);

  const store = data?.store ?? null;
  const products = data?.products ?? [];
  const categories = data?.categories ?? [];

  const cmsConfig = useMemo(
    () =>
      store
        ? normalizeCmsConfig(store.theme_config, {
            name: store.name,
            sector: store.sector,
            description: store.description,
          })
        : null,
    [store]
  );

  const handleAddToCart = useCallback(
    (product: PublicProductItem, variant: PublicProductVariant | null, quantity: number) => {
      if (!store) return;
      const allowPreorder = store.ai_oos_behavior === "allow_preorder";
      const maxStock = variant ? variant.stock : product.stock;
      if (maxStock <= 0 && !allowPreorder) {
        toast.error(`Stok ${product.name} sedang habis.`);
        return;
      }

      const key = getCartItemKey(product.id, variant ? variant.id : null);
      const unitPrice = getVariantEffectivePrice(product, variant);
      const originalPrice = Math.max(0, product.price + (variant ? variant.price_delta : 0));

      setCartItems((prev) => {
        const existing = prev.find((it) => it.key === key);
        if (existing) {
          const nextQty = allowPreorder
            ? Math.min(99, existing.quantity + quantity)
            : Math.min(maxStock, existing.quantity + quantity);
          return prev.map((it) => (it.key === key ? { ...it, quantity: nextQty } : it));
        }
        return [
          ...prev,
          {
            key,
            productId: product.id,
            variantId: variant ? variant.id : null,
            productName: product.name,
            variantName: variant ? variant.name : null,
            unitPrice,
            originalPrice,
            imageUrl: product.image_url,
            maxStock,
            allowPreorder,
            quantity: allowPreorder ? quantity : Math.min(maxStock, quantity),
          },
        ];
      });
      toast.success(
        `${product.name}${variant ? ` (${variant.name})` : ""} ditambahkan ke keranjang.`
      );
    },
    [store]
  );

  const handleQuickAdd = (product: PublicProductItem) => {
    if (product.variants.length > 0) {
      setSelectedProduct(product);
      return;
    }
    handleAddToCart(product, null, 1);
  };

  const handleUpdateCartQuantity = (key: string, nextQty: number) => {
    if (nextQty <= 0) {
      setCartItems((prev) => prev.filter((it) => it.key !== key));
      return;
    }
    setCartItems((prev) =>
      prev.map((it) => {
        if (it.key !== key) return it;
        const clamped = it.allowPreorder ? Math.min(99, nextQty) : Math.min(it.maxStock, nextQty);
        return { ...it, quantity: Math.max(1, clamped) };
      })
    );
  };

  const handleRemoveCartItem = (key: string) => {
    setCartItems((prev) => prev.filter((it) => it.key !== key));
  };

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cartItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fdf6e3] flex items-center justify-center px-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <Spinner size="lg" />
          <p className="text-sm text-[#586e75]">Memuat halaman toko...</p>
        </div>
      </div>
    );
  }

  if (notFound || !store || !cmsConfig) {
    return (
      <div className="min-h-screen bg-[#fdf6e3] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-xl border border-[#dcd4be] bg-[#fefbf3] p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-[#dcd4be] bg-[#eee8d5] text-[#073642]">
            <StoreIcon className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold text-[#073642]">Toko Tidak Ditemukan</h1>
            <p className="text-sm text-[#586e75] leading-relaxed">
              {errorMessage ||
                `Halaman toko "/toko/${slug}" belum tersedia atau belum dipublikasikan oleh pemilik usaha.`}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <Link
              href="/"
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-4 text-sm font-medium text-[#073642] hover:bg-[#eee8d5]"
            >
              <ArrowLeft className="h-4 w-4" />
              Ke Beranda
            </Link>
            <Link
              href="/dashboard/toko"
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-md bg-[#073642] px-4 text-sm font-medium text-[#fdf6e3] hover:bg-[#073642]/90"
            >
              Kelola Toko Saya
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <StorefrontRenderer
        store={store}
        products={products}
        categories={categories}
        config={cmsConfig}
        mode="public"
        cartCount={cartCount}
        cartTotal={cartTotal}
        savedOrdersCount={savedOrders.length}
        onOpenCart={() => setCartOpen(true)}
        onOpenOrderHistory={() => setOrderHistoryOpen(true)}
        onOpenChat={() => setChatOpen(true)}
        onSelectProduct={setSelectedProduct}
        onQuickAdd={handleQuickAdd}
      />

      <ProductDetailDialog
        product={selectedProduct}
        store={store}
        primaryColor={cmsConfig.primary_color}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <StoreCartDialog
        open={cartOpen}
        onOpenChange={setCartOpen}
        store={store}
        primaryColor={cmsConfig.primary_color}
        items={cartItems}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={() => setCartItems([])}
        onOrderCreated={loadStorefront}
        onOrderHistoryChange={setSavedOrders}
        onOpenOrderHistory={() => setOrderHistoryOpen(true)}
      />

      <BuyerOrderHistoryDialog
        open={orderHistoryOpen}
        onOpenChange={setOrderHistoryOpen}
        store={store}
        primaryColor={cmsConfig.primary_color}
        orders={savedOrders}
        onOrdersChange={setSavedOrders}
        onStoreOrdersSynced={loadStorefront}
      />

      {store.ai_enabled !== false && (
        <StoreAssistantWidget
          open={chatOpen}
          onOpenChange={setChatOpen}
          store={store}
          products={products}
          primaryColor={cmsConfig.primary_color}
          onSelectProduct={(prod) => {
            setChatOpen(false);
            setSelectedProduct(prod);
          }}
        />
      )}
    </div>
  );
}
