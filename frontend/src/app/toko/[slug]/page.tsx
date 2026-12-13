"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Info,
  MapPin,
  MessageCircle,
  MessageSquare,
  Package,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store as StoreIcon,
  Tag,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import { ProductDetailDialog } from "@/components/storefront/ProductDetailDialog";
import { StoreAssistantWidget } from "@/components/storefront/StoreAssistantWidget";
import { StoreCartDialog } from "@/components/storefront/StoreCartDialog";
import {
  STORE_DAYS,
  type CartLineItem,
  buildWhatsAppUrl,
  formatRupiah,
  getBaseEffectivePrice,
  getCartItemKey,
  getDiscountPercent,
  getStoreOpenStatus,
  getVariantEffectivePrice,
  humanizeDeliveryOption,
  humanizePaymentMethod,
  readThemeString,
  resolvePrimaryColor,
  resolveTemplateId,
} from "@/components/storefront/storefront-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  ApiError,
  apiFetch,
  type PublicProductItem,
  type PublicProductVariant,
  type PublicStorefrontData,
} from "@/lib/api";

type SortKey = "popular" | "newest" | "price_asc" | "price_desc";

const SECTOR_LABELS: Record<string, string> = {
  kuliner: "Kuliner",
  ritel: "Ritel & Produk",
  jasa: "Jasa & Layanan",
};

const SORT_LABELS: Record<SortKey, string> = {
  popular: "Terpopuler",
  newest: "Terbaru",
  price_asc: "Harga Terendah",
  price_desc: "Harga Tertinggi",
};

export default function PublicStorefrontPage() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === "string" ? params.slug : "";

  const [data, setData] = useState<PublicStorefrontData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Catalog filters
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [promoOnly, setPromoOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>("popular");

  // Interactive UI state
  const [selectedProduct, setSelectedProduct] = useState<PublicProductItem | null>(null);
  const [cartItems, setCartItems] = useState<CartLineItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);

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

  // Restore cart from localStorage per store slug
  useEffect(() => {
    if (!slug) return;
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

  const templateId = useMemo(
    () => (store ? resolveTemplateId(store.theme_config, store.sector) : "ritel"),
    [store]
  );
  const primaryColor = useMemo(
    () => (store ? resolvePrimaryColor(store.theme_config, store.sector) : "#073642"),
    [store]
  );
  const openStatus = useMemo(
    () => getStoreOpenStatus(store?.operating_schedule),
    [store?.operating_schedule]
  );

  const hasAnyPromo = useMemo(
    () => products.some((p) => p.promo_price !== null && p.promo_price < p.price),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategory !== "all" && (p.category || "").trim() !== activeCategory) {
        return false;
      }
      if (promoOnly && !(p.promo_price !== null && p.promo_price < p.price)) {
        return false;
      }
      if (q) {
        const hay = `${p.name} ${p.category || ""} ${p.description || ""} ${p.sku || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === "price_asc") {
      sorted.sort((a, b) => getBaseEffectivePrice(a) - getBaseEffectivePrice(b));
    } else if (sortBy === "price_desc") {
      sorted.sort((a, b) => getBaseEffectivePrice(b) - getBaseEffectivePrice(a));
    } else if (sortBy === "newest") {
      sorted.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    } else {
      sorted.sort((a, b) => {
        if (b.sales_count !== a.sales_count) return b.sales_count - a.sales_count;
        return b.id - a.id;
      });
    }
    return sorted;
  }, [products, activeCategory, promoOnly, searchQuery, sortBy]);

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

  if (notFound || !store) {
    return (
      <div className="min-h-screen bg-[#fdf6e3] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-xl border border-[#dcd4be] bg-[#fefbf3] p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-[#dcd4be] bg-[#eee8d5] text-[#073642]">
            <StoreIcon className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold text-[#073642]">
              Toko Tidak Ditemukan
            </h1>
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

  const heroTitle = readThemeString(
    store.theme_config,
    "hero_title",
    `Selamat Datang di ${store.name}`
  );
  const heroSubtitle = readThemeString(
    store.theme_config,
    "hero_subtitle",
    readThemeString(
      store.theme_config,
      "tagline",
      store.description || "Produk dan layanan pilihan terbaik dari usaha kami."
    )
  );
  const operatingHoursSummary =
    store.operating_hours || readThemeString(store.theme_config, "operating_hours", "");
  const locationLabel = [store.city, store.province].filter(Boolean).join(", ");
  const fullAddress = [store.address, store.city, store.province].filter(Boolean).join(", ");
  const mapsUrl = fullAddress
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`
    : null;
  const generalWaUrl = buildWhatsAppUrl(
    store.whatsapp_number,
    `Halo ${store.name}, saya mengunjungi halaman toko web Anda dan ingin bertanya lebih lanjut.`
  );

  const paymentLabels = (store.ai_payment_methods || []).map(humanizePaymentMethod);
  const deliveryLabels = (store.ai_delivery_options || []).map(humanizeDeliveryOption);
  const allowPreorder = store.ai_oos_behavior === "allow_preorder";

  const catalogHeading =
    templateId === "kuliner"
      ? "Daftar Menu"
      : templateId === "jasa"
        ? "Daftar Layanan"
        : "Katalog Produk";
  const searchPlaceholder =
    templateId === "kuliner"
      ? "Cari menu..."
      : templateId === "jasa"
        ? "Cari layanan..."
        : "Cari produk...";

  return (
    <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#dcd4be] bg-[#fefbf3]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            {store.logo_url ? (
              <img
                src={store.logo_url}
                alt={`Logo ${store.name}`}
                className="h-10 w-10 shrink-0 rounded-lg border border-[#dcd4be] object-cover bg-[#fdf6e3]"
              />
            ) : (
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-[#fdf6e3]"
                style={{ backgroundColor: primaryColor }}
              >
                {store.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-base font-semibold text-[#073642] truncate">
                  {store.name}
                </span>
                {openStatus.hasSchedule && (
                  <span
                    className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      openStatus.isOpen
                        ? "bg-[#596b00]/15 text-[#596b00]"
                        : "bg-[#be2523]/12 text-[#be2523]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        openStatus.isOpen ? "bg-[#596b00]" : "bg-[#be2523]"
                      }`}
                    />
                    {openStatus.isOpen ? "Buka" : "Tutup"}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#586e75] truncate">
                {SECTOR_LABELS[store.sector] || store.sector}
                {locationLabel ? ` | ${locationLabel}` : ""}
              </p>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-[#586e75]">
            <a href="#katalog" className="hover:text-[#073642] transition-colors">
              {catalogHeading}
            </a>
            <a href="#info-toko" className="hover:text-[#073642] transition-colors">
              Info Toko
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setChatOpen(true)}
              className="hidden sm:inline-flex min-h-10 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] px-3 text-xs"
            >
              <MessageSquare className="h-4 w-4 mr-1.5" />
              Tanya Toko
            </Button>

            <Button
              type="button"
              onClick={() => setCartOpen(true)}
              className="min-h-10 rounded-md px-3.5 text-xs sm:text-sm font-medium text-[#fdf6e3] hover:opacity-95"
              style={{ backgroundColor: primaryColor }}
            >
              <ShoppingBag className="h-4 w-4 mr-1.5" />
              <span>Keranjang</span>
              {cartCount > 0 && (
                <span className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-[#fdf6e3] px-1.5 py-0.5 text-[11px] font-bold text-[#073642] tabular-nums">
                  {cartCount}
                </span>
              )}
            </Button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section
        className="border-b border-[#dcd4be] text-[#fdf6e3]"
        style={{ backgroundColor: primaryColor }}
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 sm:py-14">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
            <div className="max-w-2xl space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-md bg-[#fdf6e3]/15 px-2.5 py-1 text-xs font-medium text-[#fdf6e3]">
                  {SECTOR_LABELS[store.sector] || store.sector}
                </span>
                {openStatus.hasSchedule && (
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-[#fdf6e3]/15 px-2.5 py-1 text-xs font-medium text-[#fdf6e3]">
                    <Clock className="h-3.5 w-3.5" />
                    {openStatus.isOpen
                      ? `Buka hari ini (${openStatus.todayHoursText})`
                      : `${openStatus.todayLabel}: ${openStatus.todayHoursText}`}
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-4xl font-bold tracking-tight leading-tight">
                {heroTitle}
              </h1>

              <p className="text-sm sm:text-base text-[#fdf6e3]/90 leading-relaxed max-w-xl">
                {heroSubtitle}
              </p>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs sm:text-sm text-[#fdf6e3]/90">
                {locationLabel && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 shrink-0" />
                    {locationLabel}
                  </span>
                )}
                {operatingHoursSummary && (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-4 w-4 shrink-0" />
                    {operatingHoursSummary}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <a
                href="#katalog"
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-[#fdf6e3] px-5 text-sm font-semibold text-[#073642] hover:bg-[#eee8d5] transition-colors"
              >
                Lihat {catalogHeading}
              </a>
              {generalWaUrl && (
                <a
                  href={generalWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[#fdf6e3]/45 bg-[#fdf6e3]/10 px-5 text-sm font-semibold text-[#fdf6e3] hover:bg-[#fdf6e3]/20 transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  Hubungi WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-8 sm:py-10 space-y-12">
        {/* Catalog / Menu / Services */}
        <section id="katalog" className="space-y-6 scroll-mt-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-xl sm:text-2xl font-bold text-[#073642]">
                {catalogHeading}
              </h2>
              <p className="text-sm text-[#586e75]">
                Menampilkan {filteredProducts.length} dari {products.length} item aktif di {store.name}.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#586e75]" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="h-11 pl-9 rounded-md bg-[#fefbf3] border-[#dcd4be]"
                />
              </div>

              <Select
                value={sortBy}
                onValueChange={(val) => {
                  if (val) setSortBy(val as SortKey);
                }}
              >
                <SelectTrigger className="h-11 w-full sm:w-44 rounded-md bg-[#fefbf3] border-[#dcd4be]">
                  <SelectValue>{SORT_LABELS[sortBy]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="popular">Terpopuler</SelectItem>
                  <SelectItem value="newest">Terbaru</SelectItem>
                  <SelectItem value="price_asc">Harga Terendah</SelectItem>
                  <SelectItem value="price_desc">Harga Tertinggi</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Category & Promo Pills */}
          {(categories.length > 0 || hasAnyPromo) && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveCategory("all")}
                className={`min-h-9 rounded-md border px-3.5 text-xs font-medium transition-colors ${
                  activeCategory === "all"
                    ? "border-transparent text-[#fdf6e3]"
                    : "border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
                }`}
                style={activeCategory === "all" ? { backgroundColor: primaryColor } : undefined}
              >
                Semua ({products.length})
              </button>
              {categories.map((cat) => {
                const active = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`min-h-9 rounded-md border px-3.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-transparent text-[#fdf6e3]"
                        : "border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
                    }`}
                    style={active ? { backgroundColor: primaryColor } : undefined}
                  >
                    {cat}
                  </button>
                );
              })}
              {hasAnyPromo && (
                <button
                  type="button"
                  onClick={() => setPromoOnly((prev) => !prev)}
                  className={`min-h-9 rounded-md border px-3.5 text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    promoOnly
                      ? "border-[#b54012] bg-[#b54012] text-[#fdf6e3]"
                      : "border-[#b54012]/40 bg-[#fefbf3] text-[#b54012] hover:bg-[#b54012]/10"
                  }`}
                >
                  <Tag className="h-3.5 w-3.5" />
                  Sedang Promo
                </button>
              )}
            </div>
          )}

          {/* Product List */}
          {filteredProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dcd4be] bg-[#fefbf3] px-6 py-12 text-center space-y-3">
              <Package className="h-9 w-9 mx-auto text-[#586e75]/60" />
              <div className="space-y-1">
                <p className="text-base font-semibold text-[#073642]">
                  {products.length === 0
                    ? "Belum ada produk yang ditampilkan"
                    : "Tidak ada item yang cocok dengan pencarian"}
                </p>
                <p className="text-xs text-[#586e75]">
                  {products.length === 0
                    ? "Pemilik usaha sedang menyiapkan katalog. Anda bisa menghubungi WhatsApp toko untuk informasi ketersediaan."
                    : "Coba ubah kata kunci atau pilih kategori lain."}
                </p>
              </div>
              {(searchQuery || activeCategory !== "all" || promoOnly) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSearchQuery("");
                    setActiveCategory("all");
                    setPromoOnly(false);
                  }}
                  className="min-h-10 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
                >
                  Tampilkan Semua
                </Button>
              )}
            </div>
          ) : templateId === "kuliner" ? (
            /* Kuliner Menu Card Layout */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredProducts.map((product) => {
                const effectivePrice = getBaseEffectivePrice(product);
                const discountPct = getDiscountPercent(product.price, product.promo_price);
                const outOfStock = product.stock <= 0 && product.variants.length === 0;
                const canOrder = !outOfStock || allowPreorder;

                return (
                  <article
                    key={product.id}
                    className="group flex gap-4 rounded-xl border border-[#dcd4be] bg-[#fefbf3] p-4 transition-colors hover:border-[#073642]/35"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedProduct(product)}
                      className="relative h-24 w-24 sm:h-28 sm:w-28 shrink-0 overflow-hidden rounded-lg border border-[#dcd4be] bg-[#eee8d5]/60 text-left"
                    >
                      {product.image_url ? (
                        <img
                          src={product.image_url}
                          alt={product.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#586e75]/50">
                          <Package className="h-7 w-7" />
                        </div>
                      )}
                      {discountPct !== null && (
                        <span className="absolute left-1.5 top-1.5 rounded bg-[#b54012] px-1.5 py-0.5 text-[10px] font-bold text-[#fdf6e3]">
                          -{discountPct}%
                        </span>
                      )}
                    </button>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedProduct(product)}
                            className="text-left text-sm sm:text-base font-semibold text-[#073642] hover:underline line-clamp-1"
                          >
                            {product.name}
                          </button>
                          {product.category && (
                            <span className="shrink-0 rounded bg-[#eee8d5] px-2 py-0.5 text-[10px] font-medium text-[#586e75]">
                              {product.category}
                            </span>
                          )}
                        </div>
                        {product.description && (
                          <p className="text-xs text-[#586e75] line-clamp-2 leading-relaxed">
                            {product.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="space-y-0.5">
                          <div className="flex items-baseline gap-1.5 tabular-nums">
                            <span
                              className="text-sm sm:text-base font-bold"
                              style={{ color: primaryColor }}
                            >
                              {formatRupiah(effectivePrice)}
                            </span>
                            {discountPct !== null && (
                              <span className="text-xs line-through text-[#586e75]">
                                {formatRupiah(product.price)}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#586e75]">
                            {product.variants.length > 0
                              ? `${product.variants.length} pilihan varian`
                              : outOfStock
                                ? allowPreorder
                                  ? "Tersedia Pre-Order"
                                  : "Stok habis"
                                : `Tersedia (${product.stock})`}
                          </p>
                        </div>

                        <Button
                          type="button"
                          disabled={!canOrder}
                          onClick={() => handleQuickAdd(product)}
                          className="min-h-10 rounded-md px-3.5 text-xs font-semibold text-[#fdf6e3] hover:opacity-95"
                          style={{ backgroundColor: canOrder ? primaryColor : "#586e75" }}
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" />
                          {product.variants.length > 0 ? "Pilih" : canOrder ? "Tambah" : "Habis"}
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : templateId === "jasa" ? (
            /* Jasa Service Card Layout */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredProducts.map((product) => {
                const effectivePrice = getBaseEffectivePrice(product);
                const discountPct = getDiscountPercent(product.price, product.promo_price);
                const serviceWaUrl = buildWhatsAppUrl(
                  store.whatsapp_number,
                  `Halo ${store.name}, saya ingin konsultasi mengenai layanan ${product.name} (${formatRupiah(effectivePrice)}).`
                );

                return (
                  <article
                    key={product.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-[#dcd4be] bg-[#fefbf3] p-5"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          {product.category && (
                            <Badge
                              variant="outline"
                              className="rounded-md bg-[#eee8d5] text-[#073642] border-[#dcd4be] text-[11px]"
                            >
                              {product.category}
                            </Badge>
                          )}
                          <h3 className="text-base font-semibold text-[#073642]">
                            {product.name}
                          </h3>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <p className="text-base font-bold" style={{ color: primaryColor }}>
                            {formatRupiah(effectivePrice)}
                          </p>
                          {discountPct !== null && (
                            <p className="text-xs line-through text-[#586e75]">
                              {formatRupiah(product.price)}
                            </p>
                          )}
                        </div>
                      </div>

                      {product.description && (
                        <p className="text-xs sm:text-sm text-[#586e75] leading-relaxed">
                          {product.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[#dcd4be]">
                      <Button
                        type="button"
                        onClick={() => handleQuickAdd(product)}
                        className="min-h-10 flex-1 rounded-md text-xs font-semibold text-[#fdf6e3]"
                        style={{ backgroundColor: primaryColor }}
                      >
                        Pesan Layanan
                      </Button>
                      {serviceWaUrl && (
                        <a
                          href={serviceWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3.5 text-xs font-medium text-[#073642] hover:bg-[#eee8d5]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Konsultasi WA
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            /* Ritel Product Grid Layout */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredProducts.map((product) => {
                const effectivePrice = getBaseEffectivePrice(product);
                const discountPct = getDiscountPercent(product.price, product.promo_price);
                const outOfStock = product.stock <= 0 && product.variants.length === 0;
                const canOrder = !outOfStock || allowPreorder;

                return (
                  <article
                    key={product.id}
                    className="flex flex-col overflow-hidden rounded-xl border border-[#dcd4be] bg-[#fefbf3] transition-colors hover:border-[#073642]/35"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedProduct(product)}
                      className="relative aspect-[4/3] w-full overflow-hidden border-b border-[#dcd4be] bg-[#eee8d5]/60 text-left"
                    >
                      {product.image_url ? (
                        <img
                          src={product.image_url}
                          alt={product.name}
                          className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[#586e75]/55">
                          <Package className="h-8 w-8" />
                          <span className="text-[11px]">Belum ada foto</span>
                        </div>
                      )}
                      {discountPct !== null && (
                        <span className="absolute left-3 top-3 rounded-md bg-[#b54012] px-2 py-0.5 text-[11px] font-bold text-[#fdf6e3]">
                          Hemat {discountPct}%
                        </span>
                      )}
                      {product.category && (
                        <span className="absolute bottom-2.5 left-3 rounded-md bg-[#fefbf3]/92 border border-[#dcd4be] px-2 py-0.5 text-[11px] font-medium text-[#073642]">
                          {product.category}
                        </span>
                      )}
                    </button>

                    <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedProduct(product)}
                          className="text-left text-base font-semibold text-[#073642] hover:underline line-clamp-2"
                        >
                          {product.name}
                        </button>
                        {product.description && (
                          <p className="text-xs text-[#586e75] line-clamp-2 leading-relaxed">
                            {product.description}
                          </p>
                        )}
                      </div>

                      <div className="space-y-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-1.5 tabular-nums">
                            <span
                              className="text-base font-bold"
                              style={{ color: primaryColor }}
                            >
                              {formatRupiah(effectivePrice)}
                            </span>
                            {discountPct !== null && (
                              <span className="text-xs line-through text-[#586e75]">
                                {formatRupiah(product.price)}
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-medium ${
                              outOfStock
                                ? allowPreorder
                                  ? "text-[#856400]"
                                  : "text-[#be2523]"
                                : "text-[#596b00]"
                            }`}
                          >
                            {product.variants.length > 0
                              ? `${product.variants.length} varian`
                              : outOfStock
                                ? allowPreorder
                                  ? "Pre-Order"
                                  : "Habis"
                                : `Stok ${product.stock}`}
                          </span>
                        </div>

                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setSelectedProduct(product)}
                            className="min-h-10 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] px-3 text-xs"
                          >
                            Detail
                          </Button>
                          <Button
                            type="button"
                            disabled={!canOrder}
                            onClick={() => handleQuickAdd(product)}
                            className="min-h-10 flex-1 rounded-md text-xs font-semibold text-[#fdf6e3] hover:opacity-95"
                            style={{ backgroundColor: canOrder ? primaryColor : "#586e75" }}
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" />
                            {product.variants.length > 0
                              ? "Pilih Varian"
                              : canOrder
                                ? "Keranjang"
                                : "Habis"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Store Info, Schedule & Policies */}
        <section id="info-toko" className="grid grid-cols-1 lg:grid-cols-12 gap-6 scroll-mt-20">
          {/* Left: About & Location */}
          <div className="lg:col-span-6 rounded-xl border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-5">
            <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3.5">
              <Info className="h-5 w-5" style={{ color: primaryColor }} />
              <h2 className="text-base font-semibold text-[#073642]">
                Tentang &amp; Lokasi {store.name}
              </h2>
            </div>

            {store.description && (
              <p className="text-sm text-[#073642] leading-relaxed whitespace-pre-line">
                {store.description}
              </p>
            )}

            <div className="space-y-3 text-sm">
              {fullAddress && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="h-4 w-4 mt-0.5 shrink-0 text-[#586e75]" />
                  <div className="space-y-1">
                    <p className="text-[#073642]">{fullAddress}</p>
                    {mapsUrl && (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block text-xs font-medium underline"
                        style={{ color: primaryColor }}
                      >
                        Buka di Google Maps
                      </a>
                    )}
                  </div>
                </div>
              )}

              {store.whatsapp_number && (
                <div className="flex items-center gap-2.5">
                  <MessageCircle className="h-4 w-4 shrink-0 text-[#586e75]" />
                  <span className="text-[#073642]">WhatsApp: {store.whatsapp_number}</span>
                </div>
              )}
            </div>

            {generalWaUrl && (
              <div className="pt-2">
                <a
                  href={generalWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-5 text-sm font-medium text-[#fdf6e3] hover:opacity-95"
                  style={{ backgroundColor: primaryColor }}
                >
                  <MessageCircle className="h-4 w-4" />
                  Chat Pemilik via WhatsApp
                </a>
              </div>
            )}
          </div>

          {/* Right: Hours, Payments, Delivery & Policy */}
          <div className="lg:col-span-6 rounded-xl border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-5">
            <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3.5">
              <Clock className="h-5 w-5" style={{ color: primaryColor }} />
              <h2 className="text-base font-semibold text-[#073642]">
                Jam Buka &amp; Informasi Layanan
              </h2>
            </div>

            {/* Weekly Schedule or Text Hours */}
            {openStatus.hasSchedule ? (
              <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] divide-y divide-[#dcd4be]">
                {STORE_DAYS.map((day) => {
                  const entry = store.operating_schedule?.[day.key];
                  const isToday = day.key === openStatus.todayKey;
                  return (
                    <div
                      key={day.key}
                      className={`flex items-center justify-between px-3.5 py-2 text-xs ${
                        isToday ? "bg-[#eee8d5]/80 font-semibold text-[#073642]" : "text-[#586e75]"
                      }`}
                    >
                      <span>
                        {day.label}
                        {isToday ? " (Hari ini)" : ""}
                      </span>
                      <span className="tabular-nums">
                        {entry?.enabled ? `${entry.open} - ${entry.close} WIB` : "Tutup"}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : operatingHoursSummary ? (
              <p className="text-sm text-[#073642]">{operatingHoursSummary}</p>
            ) : (
              <p className="text-xs text-[#586e75]">
                Hubungi WhatsApp toko untuk informasi jam operasional terbaru.
              </p>
            )}

            {/* Payments & Delivery */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {paymentLabels.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75] flex items-center gap-1.5">
                    <CreditCard className="h-3.5 w-3.5" />
                    Pembayaran
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {paymentLabels.map((label) => (
                      <Badge
                        key={label}
                        variant="outline"
                        className="rounded-md bg-[#fdf6e3] text-[#073642] border-[#dcd4be] text-[11px]"
                      >
                        <CheckCircle2 className="h-3 w-3 mr-1 text-[#596b00]" />
                        {label}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {deliveryLabels.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75] flex items-center gap-1.5">
                    <Truck className="h-3.5 w-3.5" />
                    Pengiriman
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {deliveryLabels.map((label) => (
                      <Badge
                        key={label}
                        variant="outline"
                        className="rounded-md bg-[#fdf6e3] text-[#073642] border-[#dcd4be] text-[11px]"
                      >
                        {label}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {store.ai_return_policy && (
              <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-3.5 space-y-1">
                <p className="text-xs font-semibold text-[#073642] flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[#1b6e68]" />
                  Kebijakan Retur / Garansi
                </p>
                <p className="text-xs text-[#586e75] leading-relaxed">
                  {store.ai_return_policy}
                </p>
              </div>
            )}

            {store.ai_extra_notes && (
              <p className="text-xs text-[#586e75] leading-relaxed">
                Catatan toko: {store.ai_extra_notes}
              </p>
            )}
          </div>
        </section>
      </main>

      {/* Mobile Floating Cart Bar when cart has items */}
      {cartCount > 0 && !cartOpen && (
        <div className="sticky bottom-0 z-30 border-t border-[#dcd4be] bg-[#fefbf3] px-4 py-3 sm:hidden">
          <Button
            type="button"
            onClick={() => setCartOpen(true)}
            className="min-h-11 w-full rounded-md text-sm font-semibold text-[#fdf6e3] flex items-center justify-between px-4"
            style={{ backgroundColor: primaryColor }}
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              {cartCount} item di keranjang
            </span>
            <span className="tabular-nums">{formatRupiah(cartTotal)}</span>
          </Button>
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-[#dcd4be] bg-[#eee8d5]/60 mt-8">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-3 px-4 sm:px-6 py-6 text-xs text-[#586e75]">
          <p>
            &copy; {new Date().getFullYear()} <strong className="text-[#073642]">{store.name}</strong>
            {locationLabel ? ` | ${locationLabel}` : ""}
          </p>
          <Link href="/" className="hover:text-[#073642] transition-colors">
            Halaman toko ini dibuat dengan <span className="font-semibold text-[#073642]">Pranatara</span>
          </Link>
        </div>
      </footer>

      {/* Product Detail Dialog */}
      <ProductDetailDialog
        product={selectedProduct}
        store={store}
        primaryColor={primaryColor}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
      />

      {/* Cart & Checkout Dialog */}
      <StoreCartDialog
        open={cartOpen}
        onOpenChange={setCartOpen}
        store={store}
        primaryColor={primaryColor}
        items={cartItems}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={() => setCartItems([])}
        onOrderCreated={loadStorefront}
      />

      {/* Floating AI Store Assistant */}
      <StoreAssistantWidget
        open={chatOpen}
        onOpenChange={setChatOpen}
        store={store}
        products={products}
        primaryColor={primaryColor}
        onSelectProduct={(prod) => {
          setChatOpen(false);
          setSelectedProduct(prod);
        }}
      />
    </div>
  );
}
