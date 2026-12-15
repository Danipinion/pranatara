"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Heart,
  Info,
  MapPin,
  MessageCircle,
  MessageSquare,
  Package,
  Plus,
  Receipt,
  Search,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Truck,
} from "lucide-react";
import type { PublicProductItem, PublicStoreProfile } from "@/lib/api";
import {
  type HighlightIconId,
  SECTION_META,
  type SectionId,
  type StorefrontCmsConfig,
  getContrastTextColor,
} from "./storefront-cms";
import {
  STORE_DAYS,
  buildWhatsAppUrl,
  formatRupiah,
  getBaseEffectivePrice,
  getDiscountPercent,
  getStoreOpenStatus,
  humanizeDeliveryOption,
  humanizePaymentMethod,
} from "./storefront-utils";

type SortKey = "popular" | "newest" | "price_asc" | "price_desc";

const SECTOR_LABELS: Record<string, string> = {
  kuliner: "Kuliner",
  ritel: "Ritel & Produk",
  jasa: "Jasa & Layanan",
};

function renderHighlightIcon(icon: HighlightIconId, color: string) {
  const props = { className: "h-5 w-5", style: { color } };
  switch (icon) {
    case "clock":
      return <Clock {...props} />;
    case "shield":
      return <Shield {...props} />;
    case "truck":
      return <Truck {...props} />;
    case "heart":
      return <Heart {...props} />;
    case "award":
      return <Award {...props} />;
    case "star":
      return <Star {...props} />;
    default:
      return <Sparkles {...props} />;
  }
}

export interface StorefrontRendererProps {
  store: PublicStoreProfile;
  products: PublicProductItem[];
  categories: string[];
  config: StorefrontCmsConfig;
  mode: "public" | "preview";
  previewViewport?: "desktop" | "tablet" | "mobile";
  selectedSection?: SectionId | null;
  onSelectSection?: (section: SectionId) => void;
  cartCount?: number;
  cartTotal?: number;
  savedOrdersCount?: number;
  onOpenCart?: () => void;
  onOpenOrderHistory?: () => void;
  onOpenChat?: () => void;
  onSelectProduct?: (product: PublicProductItem) => void;
  onQuickAdd?: (product: PublicProductItem) => void;
}

export function StorefrontRenderer({
  store,
  products,
  categories,
  config,
  mode,
  previewViewport = "desktop",
  selectedSection = null,
  onSelectSection,
  cartCount = 0,
  cartTotal = 0,
  savedOrdersCount = 0,
  onOpenCart,
  onOpenOrderHistory,
  onOpenChat,
  onSelectProduct,
  onQuickAdd,
}: StorefrontRendererProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [promoOnly, setPromoOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>("popular");
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  // Client-only wall-clock state to keep SSR prerender completely deterministic
  const [openStatus, setOpenStatus] = useState<ReturnType<typeof getStoreOpenStatus> | null>(
    null
  );
  const [currentYear, setCurrentYear] = useState<number>(2026);

  useEffect(() => {
    setOpenStatus(getStoreOpenStatus(store.operating_schedule));
    setCurrentYear(new Date().getFullYear());
  }, [store.operating_schedule]);

  const isPreview = mode === "preview";
  const isMobilePreview = isPreview && previewViewport === "mobile";
  const isTabletPreview = isPreview && previewViewport === "tablet";

  const primaryColor = config.primary_color;
  const accentColor = config.accent_color;
  const primaryText = getContrastTextColor(primaryColor);
  const accentText = getContrastTextColor(accentColor);
  const annBg = config.announcement.bg_color || accentColor;
  const annText = getContrastTextColor(annBg);

  const radiusCard =
    config.corner_radius === "sharp"
      ? "rounded-none"
      : config.corner_radius === "rounded"
        ? "rounded-2xl"
        : "rounded-xl";
  const radiusControl =
    config.corner_radius === "sharp"
      ? "rounded-none"
      : config.corner_radius === "rounded"
        ? "rounded-xl"
        : "rounded-md";
  const radiusBadge =
    config.corner_radius === "sharp"
      ? "rounded-none"
      : config.corner_radius === "rounded"
        ? "rounded-full"
        : "rounded-md";

  const cardSurfaceStyle: React.CSSProperties = {
    backgroundColor: config.surface_color,
    borderColor: config.card_style === "flat" ? "transparent" : config.border_color,
    boxShadow:
      config.card_style === "elevated"
        ? "0 6px 20px -6px rgba(15, 23, 42, 0.12)"
        : "none",
  };

  const fontStyle: React.CSSProperties = {
    fontFamily:
      config.font_family === "serif_classic"
        ? 'Georgia, "Times New Roman", serif'
        : config.font_family === "mono_studio"
          ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
          : "var(--font-poppins), Poppins, system-ui, sans-serif",
  };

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

  const sectionWrapperProps = (sectionId: SectionId) => {
    if (!isPreview) return {};
    const isSelected = selectedSection === sectionId;
    return {
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        onSelectSection?.(sectionId);
      },
      className: `relative group/cms cursor-pointer transition-all ${
        isSelected
          ? "outline outline-2 -outline-offset-2 outline-[#b54012]"
          : "hover:outline hover:outline-2 hover:-outline-offset-2 hover:outline-[#1b6e68]/60"
      }`,
    };
  };

  const renderSectionBadge = (sectionId: SectionId) => {
    if (!isPreview) return null;
    const isSelected = selectedSection === sectionId;
    return (
      <span
        className={`pointer-events-none absolute right-3 top-2 z-20 rounded px-2 py-0.5 text-[10px] font-semibold tracking-wide transition-opacity ${
          isSelected
            ? "bg-[#b54012] text-[#fdf6e3] opacity-100"
            : "bg-[#073642]/85 text-[#fdf6e3] opacity-0 group-hover/cms:opacity-100"
        }`}
      >
        {SECTION_META[sectionId].label}
      </span>
    );
  };

  const containerPad = isMobilePreview ? "px-4" : "px-4 sm:px-6";

  const renderAnnouncement = () => {
    if (!config.sections_enabled.announcement || !config.announcement.text.trim()) return null;
    const wrap = sectionWrapperProps("announcement");
    return (
      <div
        key="announcement"
        onClick={wrap.onClick}
        className={wrap.className}
        style={{ backgroundColor: annBg, color: annText }}
      >
        {renderSectionBadge("announcement")}
        <div className={`mx-auto max-w-6xl ${containerPad} py-2 text-center text-xs font-medium`}>
          {config.announcement.text}
        </div>
      </div>
    );
  };

  const renderHeader = () => (
    <header
      className={`${isPreview ? "relative" : "sticky top-0"} z-30 border-b backdrop-blur-sm`}
      style={{
        backgroundColor: config.surface_color,
        borderColor: config.border_color,
        color: config.text_color,
      }}
    >
      <div className={`mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 ${containerPad}`}>
        <div className="flex items-center gap-3 min-w-0">
          {store.logo_url ? (
            <img
              src={store.logo_url}
              alt={`Logo ${store.name}`}
              className={`h-10 w-10 shrink-0 ${radiusControl} border object-cover`}
              style={{ borderColor: config.border_color }}
            />
          ) : (
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center ${radiusControl} text-sm font-bold`}
              style={{ backgroundColor: primaryColor, color: primaryText }}
            >
              {store.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm sm:text-base font-semibold truncate">
                {store.name}
              </span>
              {openStatus?.hasSchedule && !isMobilePreview && (
                <span
                  className="hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: openStatus.isOpen ? "rgba(89,107,0,0.16)" : "rgba(190,37,35,0.14)",
                    color: openStatus.isOpen ? "#596b00" : "#be2523",
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: openStatus.isOpen ? "#596b00" : "#be2523" }}
                  />
                  {openStatus.isOpen ? "Buka" : "Tutup"}
                </span>
              )}
            </div>
            <p className="text-[11px] truncate" style={{ color: config.muted_color }}>
              {SECTOR_LABELS[store.sector] || store.sector}
              {locationLabel ? ` | ${locationLabel}` : ""}
            </p>
          </div>
        </div>

        {!isMobilePreview && (
          <nav
            className="hidden md:flex items-center gap-5 text-sm font-medium"
            style={{ color: config.muted_color }}
          >
            {config.sections_enabled.catalog && (
              <a
                href={isPreview ? undefined : "#katalog"}
                onClick={(e) => {
                  if (isPreview) {
                    e.preventDefault();
                    onSelectSection?.("catalog");
                  }
                }}
                className="hover:opacity-80 transition-opacity cursor-pointer"
              >
                {config.catalog_title}
              </a>
            )}
            {config.sections_enabled.faq && (
              <a
                href={isPreview ? undefined : "#faq"}
                onClick={(e) => {
                  if (isPreview) {
                    e.preventDefault();
                    onSelectSection?.("faq");
                  }
                }}
                className="hover:opacity-80 transition-opacity cursor-pointer"
              >
                FAQ
              </a>
            )}
            {config.sections_enabled.store_info && (
              <a
                href={isPreview ? undefined : "#info-toko"}
                onClick={(e) => {
                  if (isPreview) {
                    e.preventDefault();
                    onSelectSection?.("store_info");
                  }
                }}
                className="hover:opacity-80 transition-opacity cursor-pointer"
              >
                Info Toko
              </a>
            )}
          </nav>
        )}

        <div className="flex items-center gap-2">
          {!isPreview && (
            <button
              type="button"
              onClick={() => onOpenOrderHistory?.()}
              className={`inline-flex min-h-10 items-center gap-1.5 ${radiusControl} border px-3 text-xs font-medium transition-opacity hover:opacity-85`}
              style={{
                borderColor: config.border_color,
                backgroundColor: config.background_color,
                color: config.text_color,
              }}
            >
              <Receipt className="h-4 w-4" />
              <span className="hidden sm:inline">Pesanan Saya</span>
              {savedOrdersCount > 0 && (
                <span
                  className="inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums"
                  style={{ backgroundColor: accentColor, color: accentText }}
                >
                  {savedOrdersCount}
                </span>
              )}
            </button>
          )}
          {!isMobilePreview && store.ai_enabled !== false && (
            <button
              type="button"
              onClick={() => (!isPreview ? onOpenChat?.() : undefined)}
              className={`hidden sm:inline-flex min-h-10 items-center gap-1.5 ${radiusControl} border px-3 text-xs font-medium transition-opacity hover:opacity-85`}
              style={{
                borderColor: config.border_color,
                backgroundColor: config.background_color,
                color: config.text_color,
              }}
            >
              <MessageSquare className="h-4 w-4" />
              Tanya Toko
            </button>
          )}
          <button
            type="button"
            onClick={() => (!isPreview ? onOpenCart?.() : undefined)}
            className={`inline-flex min-h-10 items-center gap-1.5 ${radiusControl} px-3.5 text-xs sm:text-sm font-medium transition-opacity hover:opacity-95`}
            style={{ backgroundColor: primaryColor, color: primaryText }}
          >
            <ShoppingBag className="h-4 w-4" />
            {!isMobilePreview && <span>Keranjang</span>}
            {cartCount > 0 && (
              <span
                className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
                style={{ backgroundColor: primaryText, color: primaryColor }}
              >
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );

  const renderHero = () => {
    if (!config.sections_enabled.hero) return null;
    const wrap = sectionWrapperProps("hero");
    const isMinimal = config.hero_layout === "minimal";
    const isCentered = config.hero_layout === "centered";
    const isSplit = config.hero_layout === "split";

    const heroBg = isMinimal ? config.surface_color : primaryColor;
    const heroInk = isMinimal ? config.text_color : primaryText;
    const heroMuted = isMinimal ? config.muted_color : primaryText;

    const ctaPrimaryBg = isMinimal ? primaryColor : primaryText;
    const ctaPrimaryInk = isMinimal ? primaryText : primaryColor;

    return (
      <section
        key="hero"
        onClick={wrap.onClick}
        className={`border-b ${wrap.className || ""}`}
        style={{
          backgroundColor: heroBg,
          color: heroInk,
          borderColor: config.border_color,
        }}
      >
        {renderSectionBadge("hero")}
        <div className={`mx-auto max-w-6xl ${containerPad} ${isMobilePreview ? "py-8" : "py-10 sm:py-14"}`}>
          <div
            className={
              isSplit && !isMobilePreview
                ? "grid grid-cols-1 lg:grid-cols-12 items-center gap-8"
                : isCentered
                  ? "mx-auto max-w-2xl text-center space-y-5"
                  : `flex flex-col ${isMobilePreview ? "" : "lg:flex-row lg:items-end"} justify-between gap-8`
            }
          >
            <div className={isSplit && !isMobilePreview ? "lg:col-span-7 space-y-4" : isCentered ? "space-y-4" : "max-w-2xl space-y-4"}>
              <div
                className={`flex flex-wrap items-center gap-2 ${
                  isCentered ? "justify-center" : ""
                }`}
              >
                <span
                  className={`inline-flex items-center ${radiusBadge} px-2.5 py-1 text-xs font-medium`}
                  style={{
                    backgroundColor: isMinimal ? `${accentColor}1a` : "rgba(255,255,255,0.16)",
                    color: isMinimal ? accentColor : heroInk,
                  }}
                >
                  {config.hero_badge.trim() || SECTOR_LABELS[store.sector] || store.sector}
                </span>
                {openStatus?.hasSchedule && (
                  <span
                    className={`inline-flex items-center gap-1.5 ${radiusBadge} px-2.5 py-1 text-xs font-medium`}
                    style={{
                      backgroundColor: isMinimal ? `${primaryColor}14` : "rgba(255,255,255,0.16)",
                      color: heroInk,
                    }}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {openStatus.isOpen
                      ? `Buka hari ini (${openStatus.todayHoursText})`
                      : `${openStatus.todayLabel}: ${openStatus.todayHoursText}`}
                  </span>
                )}
              </div>

              <h1
                className={`${
                  isMobilePreview ? "text-2xl" : "text-2xl sm:text-4xl"
                } font-bold tracking-tight leading-tight`}
              >
                {config.hero_title}
              </h1>

              <p
                className={`${
                  isMobilePreview ? "text-sm" : "text-sm sm:text-base"
                } leading-relaxed ${isCentered ? "mx-auto max-w-xl" : "max-w-xl"}`}
                style={{ color: heroMuted, opacity: isMinimal ? 1 : 0.9 }}
              >
                {config.hero_subtitle}
              </p>

              <div
                className={`flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs sm:text-sm ${
                  isCentered ? "justify-center" : ""
                }`}
                style={{ color: heroMuted, opacity: isMinimal ? 1 : 0.9 }}
              >
                {locationLabel && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 shrink-0" />
                    {locationLabel}
                  </span>
                )}
                {store.operating_hours && (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-4 w-4 shrink-0" />
                    {store.operating_hours}
                  </span>
                )}
              </div>

              {(isSplit || isCentered) && (
                <div
                  className={`flex flex-wrap items-center gap-3 pt-2 ${
                    isCentered ? "justify-center" : ""
                  }`}
                >
                  <a
                    href={isPreview ? undefined : "#katalog"}
                    onClick={(e) => isPreview && e.preventDefault()}
                    className={`inline-flex min-h-11 items-center justify-center ${radiusControl} px-5 text-sm font-semibold transition-opacity hover:opacity-90`}
                    style={{ backgroundColor: ctaPrimaryBg, color: ctaPrimaryInk }}
                  >
                    {config.hero_cta_text}
                  </a>
                  {config.show_wa_cta && generalWaUrl && (
                    <a
                      href={isPreview ? undefined : generalWaUrl}
                      onClick={(e) => isPreview && e.preventDefault()}
                      target={isPreview ? undefined : "_blank"}
                      rel={isPreview ? undefined : "noopener noreferrer"}
                      className={`inline-flex min-h-11 items-center justify-center gap-2 ${radiusControl} border px-5 text-sm font-semibold transition-opacity hover:opacity-90`}
                      style={{
                        borderColor: isMinimal ? config.border_color : "rgba(255,255,255,0.4)",
                        backgroundColor: isMinimal ? config.background_color : "rgba(255,255,255,0.1)",
                        color: heroInk,
                      }}
                    >
                      <MessageCircle className="h-4 w-4" />
                      Hubungi WhatsApp
                    </a>
                  )}
                </div>
              )}
            </div>

            {isSplit && !isMobilePreview ? (
              <div className="lg:col-span-5">
                {config.hero_image_url ? (
                  <div
                    className={`overflow-hidden ${radiusCard} border aspect-[4/3]`}
                    style={{ borderColor: "rgba(255,255,255,0.22)" }}
                  >
                    <img
                      src={config.hero_image_url}
                      alt={store.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ) : (
                  <div
                    className={`flex aspect-[4/3] flex-col items-center justify-center gap-2 ${radiusCard} border p-6 text-center`}
                    style={{
                      borderColor: isMinimal ? config.border_color : "rgba(255,255,255,0.25)",
                      backgroundColor: isMinimal ? config.background_color : "rgba(255,255,255,0.08)",
                    }}
                  >
                    <Package className="h-10 w-10 opacity-60" />
                    <p className="text-xs opacity-80">
                      Unggah gambar sampul di editor Hero untuk tampil di sisi ini
                    </p>
                  </div>
                )}
              </div>
            ) : !isCentered ? (
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <a
                  href={isPreview ? undefined : "#katalog"}
                  onClick={(e) => isPreview && e.preventDefault()}
                  className={`inline-flex min-h-11 items-center justify-center ${radiusControl} px-5 text-sm font-semibold transition-opacity hover:opacity-90`}
                  style={{ backgroundColor: ctaPrimaryBg, color: ctaPrimaryInk }}
                >
                  {config.hero_cta_text}
                </a>
                {config.show_wa_cta && generalWaUrl && (
                  <a
                    href={isPreview ? undefined : generalWaUrl}
                    onClick={(e) => isPreview && e.preventDefault()}
                    target={isPreview ? undefined : "_blank"}
                    rel={isPreview ? undefined : "noopener noreferrer"}
                    className={`inline-flex min-h-11 items-center justify-center gap-2 ${radiusControl} border px-5 text-sm font-semibold transition-opacity hover:opacity-90`}
                    style={{
                      borderColor: isMinimal ? config.border_color : "rgba(255,255,255,0.4)",
                      backgroundColor: isMinimal ? config.background_color : "rgba(255,255,255,0.1)",
                      color: heroInk,
                    }}
                  >
                    <MessageCircle className="h-4 w-4" />
                    Hubungi WhatsApp
                  </a>
                )}
              </div>
            ) : null}
          </div>

          {!isSplit && config.hero_image_url && (
            <div
              className={`mt-7 overflow-hidden ${radiusCard} border max-h-[340px]`}
              style={{ borderColor: isMinimal ? config.border_color : "rgba(255,255,255,0.2)" }}
            >
              <img
                src={config.hero_image_url}
                alt={`Sampul ${store.name}`}
                className="h-full w-full max-h-[340px] object-cover"
              />
            </div>
          )}
        </div>
      </section>
    );
  };

  const renderHighlights = () => {
    if (!config.sections_enabled.highlights || config.highlights.length === 0) return null;
    const wrap = sectionWrapperProps("highlights");
    const gridCols = isMobilePreview
      ? "grid-cols-1"
      : isTabletPreview
        ? "grid-cols-2"
        : config.highlights.length >= 4
          ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
          : "grid-cols-1 sm:grid-cols-3";

    return (
      <section key="highlights" onClick={wrap.onClick} className={wrap.className}>
        {renderSectionBadge("highlights")}
        <div className={`mx-auto max-w-6xl ${containerPad} pt-8`}>
          <div className={`grid ${gridCols} gap-4`}>
            {config.highlights.map((item, idx) => (
              <div
                key={`${item.title}-${idx}`}
                className={`${radiusCard} border p-5 space-y-2.5`}
                style={cardSurfaceStyle}
              >
                <div
                  className={`inline-flex h-10 w-10 items-center justify-center ${radiusControl}`}
                  style={{ backgroundColor: `${accentColor}1a` }}
                >
                  {renderHighlightIcon(item.icon, accentColor)}
                </div>
                <h3 className="text-sm font-semibold">{item.title}</h3>
                <p className="text-xs leading-relaxed" style={{ color: config.muted_color }}>
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  };

  const renderCatalog = () => {
    if (!config.sections_enabled.catalog) return null;
    const wrap = sectionWrapperProps("catalog");

    const catalogGridClass =
      config.catalog_layout === "grid"
        ? isMobilePreview
          ? "grid-cols-1"
          : isTabletPreview
            ? "grid-cols-2"
            : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        : isMobilePreview
          ? "grid-cols-1"
          : "grid-cols-1 md:grid-cols-2";

    return (
      <section
        key="catalog"
        id="katalog"
        onClick={wrap.onClick}
        className={`scroll-mt-20 ${wrap.className || ""}`}
      >
        {renderSectionBadge("catalog")}
        <div className={`mx-auto max-w-6xl ${containerPad} pt-8 sm:pt-10 space-y-6`}>
          <div
            className={`flex flex-col ${
              isMobilePreview ? "" : "md:flex-row md:items-end"
            } justify-between gap-4`}
          >
            <div className="space-y-1">
              <h2 className={`${isMobilePreview ? "text-xl" : "text-xl sm:text-2xl"} font-bold`}>
                {config.catalog_title}
              </h2>
              <p className="text-sm" style={{ color: config.muted_color }}>
                {config.catalog_subtitle.trim() ||
                  `Menampilkan ${filteredProducts.length} dari ${products.length} item aktif di ${store.name}.`}
              </p>
            </div>

            {config.show_search && (
              <div
                className={`flex flex-col ${
                  isMobilePreview ? "" : "sm:flex-row"
                } gap-2.5 w-full ${isMobilePreview ? "" : "md:w-auto"}`}
                onClick={(e) => isPreview && e.stopPropagation()}
              >
                <div className={`relative flex-1 ${isMobilePreview ? "" : "sm:w-60"}`}>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: config.muted_color }}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari produk atau layanan..."
                    className={`h-11 w-full ${radiusControl} border pl-9 pr-3 text-sm outline-none`}
                    style={{
                      backgroundColor: config.surface_color,
                      borderColor: config.border_color,
                      color: config.text_color,
                    }}
                  />
                </div>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  aria-label="Urutkan katalog"
                  className={`h-11 ${radiusControl} border px-3 text-sm outline-none`}
                  style={{
                    backgroundColor: config.surface_color,
                    borderColor: config.border_color,
                    color: config.text_color,
                  }}
                >
                  <option value="popular">Terpopuler</option>
                  <option value="newest">Terbaru</option>
                  <option value="price_asc">Harga Terendah</option>
                  <option value="price_desc">Harga Tertinggi</option>
                </select>
              </div>
            )}
          </div>

          {config.show_categories && (categories.length > 0 || hasAnyPromo) && (
            <div
              className="flex flex-wrap items-center gap-2"
              onClick={(e) => isPreview && e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setActiveCategory("all")}
                className={`min-h-9 ${radiusControl} border px-3.5 text-xs font-medium transition-opacity`}
                style={
                  activeCategory === "all"
                    ? { backgroundColor: primaryColor, color: primaryText, borderColor: "transparent" }
                    : {
                        backgroundColor: config.surface_color,
                        color: config.text_color,
                        borderColor: config.border_color,
                      }
                }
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
                    className={`min-h-9 ${radiusControl} border px-3.5 text-xs font-medium transition-opacity`}
                    style={
                      active
                        ? { backgroundColor: primaryColor, color: primaryText, borderColor: "transparent" }
                        : {
                            backgroundColor: config.surface_color,
                            color: config.text_color,
                            borderColor: config.border_color,
                          }
                    }
                  >
                    {cat}
                  </button>
                );
              })}
              {hasAnyPromo && (
                <button
                  type="button"
                  onClick={() => setPromoOnly((prev) => !prev)}
                  className={`min-h-9 ${radiusControl} border px-3.5 text-xs font-medium inline-flex items-center gap-1.5`}
                  style={
                    promoOnly
                      ? { backgroundColor: accentColor, color: accentText, borderColor: accentColor }
                      : {
                          backgroundColor: config.surface_color,
                          color: accentColor,
                          borderColor: `${accentColor}66`,
                        }
                  }
                >
                  <Tag className="h-3.5 w-3.5" />
                  Sedang Promo
                </button>
              )}
            </div>
          )}

          {filteredProducts.length === 0 ? (
            <div
              className={`${radiusCard} border border-dashed px-6 py-12 text-center space-y-2`}
              style={cardSurfaceStyle}
            >
              <Package className="h-9 w-9 mx-auto opacity-50" style={{ color: config.muted_color }} />
              <p className="text-base font-semibold">
                {products.length === 0
                  ? "Belum ada produk aktif di katalog"
                  : "Tidak ada item yang cocok dengan pencarian"}
              </p>
              <p className="text-xs" style={{ color: config.muted_color }}>
                {products.length === 0
                  ? "Tambahkan produk di menu Produk & Stok agar tampil di toko web Anda."
                  : "Coba ubah kata kunci atau pilih kategori lain."}
              </p>
            </div>
          ) : config.catalog_layout === "menu" ? (
            <div className={`grid ${catalogGridClass} gap-4`}>
              {filteredProducts.map((product) => {
                const effectivePrice = getBaseEffectivePrice(product);
                const discountPct = getDiscountPercent(product.price, product.promo_price);
                const outOfStock = product.stock <= 0 && product.variants.length === 0;
                const canOrder = !outOfStock || allowPreorder;

                return (
                  <article
                    key={product.id}
                    className={`flex gap-4 ${radiusCard} border p-4 transition-opacity`}
                    style={cardSurfaceStyle}
                  >
                    <button
                      type="button"
                      onClick={() => (!isPreview ? onSelectProduct?.(product) : undefined)}
                      className={`relative h-24 w-24 sm:h-28 sm:w-28 shrink-0 overflow-hidden ${radiusControl} border text-left`}
                      style={{
                        borderColor: config.border_color,
                        backgroundColor: config.background_color,
                      }}
                    >
                      {product.image_url ? (
                        <img
                          src={product.image_url}
                          alt={product.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center opacity-50">
                          <Package className="h-7 w-7" />
                        </div>
                      )}
                      {discountPct !== null && (
                        <span
                          className={`absolute left-1.5 top-1.5 ${radiusBadge} px-1.5 py-0.5 text-[10px] font-bold`}
                          style={{ backgroundColor: accentColor, color: accentText }}
                        >
                          -{discountPct}%
                        </span>
                      )}
                    </button>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => (!isPreview ? onSelectProduct?.(product) : undefined)}
                            className="text-left text-sm sm:text-base font-semibold hover:underline line-clamp-1"
                          >
                            {product.name}
                          </button>
                          {product.category && (
                            <span
                              className={`shrink-0 ${radiusBadge} px-2 py-0.5 text-[10px] font-medium`}
                              style={{
                                backgroundColor: config.background_color,
                                color: config.muted_color,
                              }}
                            >
                              {product.category}
                            </span>
                          )}
                        </div>
                        {product.description && (
                          <p
                            className="text-xs line-clamp-2 leading-relaxed"
                            style={{ color: config.muted_color }}
                          >
                            {product.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="space-y-0.5">
                          <div className="flex items-baseline gap-1.5 tabular-nums">
                            <span
                              className="text-sm sm:text-base font-bold"
                              style={{ color: accentColor }}
                            >
                              {formatRupiah(effectivePrice)}
                            </span>
                            {discountPct !== null && (
                              <span
                                className="text-xs line-through"
                                style={{ color: config.muted_color }}
                              >
                                {formatRupiah(product.price)}
                              </span>
                            )}
                          </div>
                          {config.show_stock && (
                            <p className="text-[11px]" style={{ color: config.muted_color }}>
                              {product.variants.length > 0
                                ? `${product.variants.length} pilihan varian`
                                : outOfStock
                                  ? allowPreorder
                                    ? "Tersedia Pre-Order"
                                    : "Stok habis"
                                  : `Tersedia (${product.stock})`}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={!canOrder}
                          onClick={() => (!isPreview ? onQuickAdd?.(product) : undefined)}
                          className={`inline-flex min-h-10 items-center ${radiusControl} px-3.5 text-xs font-semibold transition-opacity hover:opacity-95 disabled:opacity-50`}
                          style={{
                            backgroundColor: canOrder ? primaryColor : config.muted_color,
                            color: primaryText,
                          }}
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" />
                          {product.variants.length > 0 ? "Pilih" : canOrder ? "Tambah" : "Habis"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : config.catalog_layout === "list" ? (
            <div className={`grid ${catalogGridClass} gap-4`}>
              {filteredProducts.map((product) => {
                const effectivePrice = getBaseEffectivePrice(product);
                const discountPct = getDiscountPercent(product.price, product.promo_price);
                const serviceWaUrl = buildWhatsAppUrl(
                  store.whatsapp_number,
                  `Halo ${store.name}, saya ingin bertanya mengenai ${product.name} (${formatRupiah(effectivePrice)}).`
                );

                return (
                  <article
                    key={product.id}
                    className={`flex flex-col justify-between gap-4 ${radiusCard} border p-5`}
                    style={cardSurfaceStyle}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          {product.category && (
                            <span
                              className={`inline-block ${radiusBadge} border px-2 py-0.5 text-[11px] font-medium`}
                              style={{
                                borderColor: config.border_color,
                                backgroundColor: config.background_color,
                                color: config.muted_color,
                              }}
                            >
                              {product.category}
                            </span>
                          )}
                          <h3 className="text-base font-semibold">{product.name}</h3>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <p className="text-base font-bold" style={{ color: accentColor }}>
                            {formatRupiah(effectivePrice)}
                          </p>
                          {discountPct !== null && (
                            <p className="text-xs line-through" style={{ color: config.muted_color }}>
                              {formatRupiah(product.price)}
                            </p>
                          )}
                        </div>
                      </div>
                      {product.description && (
                        <p
                          className="text-xs sm:text-sm leading-relaxed"
                          style={{ color: config.muted_color }}
                        >
                          {product.description}
                        </p>
                      )}
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-2.5 pt-3 border-t"
                      style={{ borderColor: config.border_color }}
                    >
                      <button
                        type="button"
                        onClick={() => (!isPreview ? onQuickAdd?.(product) : undefined)}
                        className={`min-h-10 flex-1 ${radiusControl} px-4 text-xs font-semibold`}
                        style={{ backgroundColor: primaryColor, color: primaryText }}
                      >
                        Pesan Sekarang
                      </button>
                      {serviceWaUrl && (
                        <a
                          href={isPreview ? undefined : serviceWaUrl}
                          onClick={(e) => isPreview && e.preventDefault()}
                          target={isPreview ? undefined : "_blank"}
                          rel={isPreview ? undefined : "noopener noreferrer"}
                          className={`inline-flex min-h-10 items-center justify-center gap-1.5 ${radiusControl} border px-3.5 text-xs font-medium`}
                          style={{
                            borderColor: config.border_color,
                            backgroundColor: config.background_color,
                            color: config.text_color,
                          }}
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
            <div className={`grid ${catalogGridClass} gap-5`}>
              {filteredProducts.map((product) => {
                const effectivePrice = getBaseEffectivePrice(product);
                const discountPct = getDiscountPercent(product.price, product.promo_price);
                const outOfStock = product.stock <= 0 && product.variants.length === 0;
                const canOrder = !outOfStock || allowPreorder;

                return (
                  <article
                    key={product.id}
                    className={`flex flex-col overflow-hidden ${radiusCard} border`}
                    style={cardSurfaceStyle}
                  >
                    <button
                      type="button"
                      onClick={() => (!isPreview ? onSelectProduct?.(product) : undefined)}
                      className="relative aspect-[4/3] w-full overflow-hidden border-b text-left"
                      style={{
                        borderColor: config.border_color,
                        backgroundColor: config.background_color,
                      }}
                    >
                      {product.image_url ? (
                        <img
                          src={product.image_url}
                          alt={product.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 opacity-55">
                          <Package className="h-8 w-8" />
                          <span className="text-[11px]">Belum ada foto</span>
                        </div>
                      )}
                      {discountPct !== null && (
                        <span
                          className={`absolute left-3 top-3 ${radiusBadge} px-2 py-0.5 text-[11px] font-bold`}
                          style={{ backgroundColor: accentColor, color: accentText }}
                        >
                          Hemat {discountPct}%
                        </span>
                      )}
                      {product.category && (
                        <span
                          className={`absolute bottom-2.5 left-3 ${radiusBadge} border px-2 py-0.5 text-[11px] font-medium`}
                          style={{
                            backgroundColor: config.surface_color,
                            borderColor: config.border_color,
                            color: config.text_color,
                          }}
                        >
                          {product.category}
                        </span>
                      )}
                    </button>

                    <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() => (!isPreview ? onSelectProduct?.(product) : undefined)}
                          className="text-left text-base font-semibold hover:underline line-clamp-2"
                        >
                          {product.name}
                        </button>
                        {product.description && (
                          <p
                            className="text-xs line-clamp-2 leading-relaxed"
                            style={{ color: config.muted_color }}
                          >
                            {product.description}
                          </p>
                        )}
                      </div>

                      <div className="space-y-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-1.5 tabular-nums">
                            <span className="text-base font-bold" style={{ color: accentColor }}>
                              {formatRupiah(effectivePrice)}
                            </span>
                            {discountPct !== null && (
                              <span
                                className="text-xs line-through"
                                style={{ color: config.muted_color }}
                              >
                                {formatRupiah(product.price)}
                              </span>
                            )}
                          </div>
                          {config.show_stock && (
                            <span className="text-[11px] font-medium" style={{ color: config.muted_color }}>
                              {product.variants.length > 0
                                ? `${product.variants.length} varian`
                                : outOfStock
                                  ? allowPreorder
                                    ? "Pre-Order"
                                    : "Habis"
                                  : `Stok ${product.stock}`}
                            </span>
                          )}
                        </div>

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => (!isPreview ? onSelectProduct?.(product) : undefined)}
                            className={`min-h-10 ${radiusControl} border px-3 text-xs font-medium`}
                            style={{
                              borderColor: config.border_color,
                              backgroundColor: config.background_color,
                              color: config.text_color,
                            }}
                          >
                            Detail
                          </button>
                          <button
                            type="button"
                            disabled={!canOrder}
                            onClick={() => (!isPreview ? onQuickAdd?.(product) : undefined)}
                            className={`inline-flex min-h-10 flex-1 items-center justify-center ${radiusControl} px-3 text-xs font-semibold disabled:opacity-50`}
                            style={{
                              backgroundColor: canOrder ? primaryColor : config.muted_color,
                              color: primaryText,
                            }}
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" />
                            {product.variants.length > 0
                              ? "Pilih Varian"
                              : canOrder
                                ? "Keranjang"
                                : "Habis"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  };

  const renderPromoBanner = () => {
    if (!config.sections_enabled.promo_banner) return null;
    const wrap = sectionWrapperProps("promo_banner");
    return (
      <section key="promo_banner" onClick={wrap.onClick} className={wrap.className}>
        {renderSectionBadge("promo_banner")}
        <div className={`mx-auto max-w-6xl ${containerPad} pt-10`}>
          <div
            className={`${radiusCard} border p-6 sm:p-8 flex flex-col ${
              isMobilePreview ? "" : "md:flex-row md:items-center"
            } justify-between gap-6`}
            style={{
              backgroundColor: accentColor,
              color: accentText,
              borderColor: accentColor,
            }}
          >
            <div className="space-y-2 max-w-2xl">
              {config.promo_banner.badge && (
                <span
                  className={`inline-block ${radiusBadge} px-2.5 py-0.5 text-[11px] font-semibold`}
                  style={{ backgroundColor: "rgba(255,255,255,0.18)" }}
                >
                  {config.promo_banner.badge}
                </span>
              )}
              <h2 className="text-xl sm:text-2xl font-bold leading-snug">
                {config.promo_banner.title}
              </h2>
              <p className="text-sm opacity-90 leading-relaxed">
                {config.promo_banner.description}
              </p>
            </div>
            <a
              href={isPreview ? undefined : generalWaUrl || "#katalog"}
              onClick={(e) => isPreview && e.preventDefault()}
              target={!isPreview && generalWaUrl ? "_blank" : undefined}
              rel={!isPreview && generalWaUrl ? "noopener noreferrer" : undefined}
              className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 ${radiusControl} px-5 text-sm font-semibold`}
              style={{ backgroundColor: accentText, color: accentColor }}
            >
              <MessageCircle className="h-4 w-4" />
              {config.promo_banner.cta_text || "Hubungi Kami"}
            </a>
          </div>
        </div>
      </section>
    );
  };

  const renderTestimonials = () => {
    if (!config.sections_enabled.testimonials || config.testimonials.length === 0) return null;
    const wrap = sectionWrapperProps("testimonials");
    const gridCols = isMobilePreview ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2";
    return (
      <section key="testimonials" onClick={wrap.onClick} className={wrap.className}>
        {renderSectionBadge("testimonials")}
        <div className={`mx-auto max-w-6xl ${containerPad} pt-10 space-y-5`}>
          <div className="space-y-1">
            <h2 className="text-xl font-bold">Ulasan Pelanggan</h2>
            <p className="text-sm" style={{ color: config.muted_color }}>
              Cerita dari pelanggan yang sudah berbelanja di {store.name}.
            </p>
          </div>
          <div className={`grid ${gridCols} gap-4`}>
            {config.testimonials.map((t, idx) => (
              <div
                key={`${t.name}-${idx}`}
                className={`${radiusCard} border p-5 space-y-3`}
                style={cardSurfaceStyle}
              >
                <div className="flex items-center gap-1">
                  {Array.from({ length: 5 }).map((_, starIdx) => (
                    <Star
                      key={starIdx}
                      className="h-4 w-4"
                      style={{
                        color: starIdx < t.rating ? accentColor : config.border_color,
                        fill: starIdx < t.rating ? accentColor : "transparent",
                      }}
                    />
                  ))}
                </div>
                <p className="text-sm leading-relaxed">&ldquo;{t.quote}&rdquo;</p>
                <div className="text-xs">
                  <p className="font-semibold">{t.name}</p>
                  <p style={{ color: config.muted_color }}>{t.role}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  };

  const renderFaq = () => {
    if (!config.sections_enabled.faq || config.faqs.length === 0) return null;
    const wrap = sectionWrapperProps("faq");
    return (
      <section
        key="faq"
        id="faq"
        onClick={wrap.onClick}
        className={`scroll-mt-20 ${wrap.className || ""}`}
      >
        {renderSectionBadge("faq")}
        <div className={`mx-auto max-w-6xl ${containerPad} pt-10 space-y-4`}>
          <div className="space-y-1">
            <h2 className="text-xl font-bold">Pertanyaan Umum</h2>
            <p className="text-sm" style={{ color: config.muted_color }}>
              Informasi cepat sebelum Anda memesan di {store.name}.
            </p>
          </div>
          <div
            className={`${radiusCard} border divide-y overflow-hidden`}
            style={{ ...cardSurfaceStyle, borderColor: config.border_color }}
          >
            {config.faqs.map((faq, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={`${faq.question}-${idx}`} style={{ borderColor: config.border_color }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      if (isPreview) e.stopPropagation();
                      setOpenFaqIdx(isOpen ? null : idx);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left text-sm font-semibold"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                      style={{ color: config.muted_color }}
                    />
                  </button>
                  {isOpen && (
                    <div
                      className="px-5 pb-4 text-xs sm:text-sm leading-relaxed"
                      style={{ color: config.muted_color }}
                    >
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    );
  };

  const renderStoreInfo = () => {
    if (!config.sections_enabled.store_info) return null;
    const wrap = sectionWrapperProps("store_info");
    return (
      <section
        key="store_info"
        id="info-toko"
        onClick={wrap.onClick}
        className={`scroll-mt-20 ${wrap.className || ""}`}
      >
        {renderSectionBadge("store_info")}
        <div className={`mx-auto max-w-6xl ${containerPad} pt-10`}>
          <div
            className={`grid grid-cols-1 ${
              isMobilePreview ? "" : "lg:grid-cols-12"
            } gap-6`}
          >
            <div
              className={`${isMobilePreview ? "" : "lg:col-span-6"} ${radiusCard} border p-6 space-y-5`}
              style={cardSurfaceStyle}
            >
              <div
                className="flex items-center gap-2.5 border-b pb-3.5"
                style={{ borderColor: config.border_color }}
              >
                <Info className="h-5 w-5" style={{ color: accentColor }} />
                <h2 className="text-base font-semibold">
                  Tentang &amp; Lokasi {store.name}
                </h2>
              </div>

              {store.description && (
                <p className="text-sm leading-relaxed whitespace-pre-line">{store.description}</p>
              )}

              <div className="space-y-3 text-sm">
                {fullAddress && (
                  <div className="flex items-start gap-2.5">
                    <MapPin
                      className="h-4 w-4 mt-0.5 shrink-0"
                      style={{ color: config.muted_color }}
                    />
                    <div className="space-y-1">
                      <p>{fullAddress}</p>
                      {mapsUrl && (
                        <a
                          href={isPreview ? undefined : mapsUrl}
                          onClick={(e) => isPreview && e.preventDefault()}
                          target={isPreview ? undefined : "_blank"}
                          rel={isPreview ? undefined : "noopener noreferrer"}
                          className="inline-block text-xs font-medium underline"
                          style={{ color: accentColor }}
                        >
                          Buka di Google Maps
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {store.whatsapp_number && (
                  <div className="flex items-center gap-2.5">
                    <MessageCircle
                      className="h-4 w-4 shrink-0"
                      style={{ color: config.muted_color }}
                    />
                    <span>WhatsApp: {store.whatsapp_number}</span>
                  </div>
                )}
              </div>

              {generalWaUrl && (
                <div className="pt-1">
                  <a
                    href={isPreview ? undefined : generalWaUrl}
                    onClick={(e) => isPreview && e.preventDefault()}
                    target={isPreview ? undefined : "_blank"}
                    rel={isPreview ? undefined : "noopener noreferrer"}
                    className={`inline-flex min-h-11 items-center justify-center gap-2 ${radiusControl} px-5 text-sm font-medium`}
                    style={{ backgroundColor: primaryColor, color: primaryText }}
                  >
                    <MessageCircle className="h-4 w-4" />
                    Chat Pemilik via WhatsApp
                  </a>
                </div>
              )}
            </div>

            <div
              className={`${isMobilePreview ? "" : "lg:col-span-6"} ${radiusCard} border p-6 space-y-5`}
              style={cardSurfaceStyle}
            >
              <div
                className="flex items-center gap-2.5 border-b pb-3.5"
                style={{ borderColor: config.border_color }}
              >
                <Clock className="h-5 w-5" style={{ color: accentColor }} />
                <h2 className="text-base font-semibold">Jam Buka &amp; Informasi Layanan</h2>
              </div>

              {store.operating_schedule && Object.keys(store.operating_schedule).length > 0 ? (
                <div
                  className={`${radiusControl} border divide-y overflow-hidden`}
                  style={{
                    borderColor: config.border_color,
                    backgroundColor: config.background_color,
                  }}
                >
                  {STORE_DAYS.map((day) => {
                    const entry = store.operating_schedule?.[day.key];
                    const isToday = openStatus?.todayKey === day.key;
                    return (
                      <div
                        key={day.key}
                        className="flex items-center justify-between px-3.5 py-2 text-xs"
                        style={{
                          borderColor: config.border_color,
                          fontWeight: isToday ? 600 : 400,
                          color: isToday ? config.text_color : config.muted_color,
                          backgroundColor: isToday ? `${primaryColor}12` : "transparent",
                        }}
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
              ) : store.operating_hours ? (
                <p className="text-sm">{store.operating_hours}</p>
              ) : (
                <p className="text-xs" style={{ color: config.muted_color }}>
                  Hubungi WhatsApp toko untuk informasi jam operasional terbaru.
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {paymentLabels.length > 0 && (
                  <div className="space-y-2">
                    <p
                      className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5"
                      style={{ color: config.muted_color }}
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      Pembayaran
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {paymentLabels.map((label) => (
                        <span
                          key={label}
                          className={`inline-flex items-center ${radiusBadge} border px-2.5 py-1 text-[11px] font-medium`}
                          style={{
                            borderColor: config.border_color,
                            backgroundColor: config.background_color,
                          }}
                        >
                          <CheckCircle2 className="h-3 w-3 mr-1" style={{ color: accentColor }} />
                          {label}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {deliveryLabels.length > 0 && (
                  <div className="space-y-2">
                    <p
                      className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5"
                      style={{ color: config.muted_color }}
                    >
                      <Truck className="h-3.5 w-3.5" />
                      Pengiriman
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {deliveryLabels.map((label) => (
                        <span
                          key={label}
                          className={`inline-flex items-center ${radiusBadge} border px-2.5 py-1 text-[11px] font-medium`}
                          style={{
                            borderColor: config.border_color,
                            backgroundColor: config.background_color,
                          }}
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {store.ai_return_policy && (
                <div
                  className={`${radiusControl} border p-3.5 space-y-1`}
                  style={{
                    borderColor: config.border_color,
                    backgroundColor: config.background_color,
                  }}
                >
                  <p className="text-xs font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" style={{ color: accentColor }} />
                    Kebijakan Retur / Garansi
                  </p>
                  <p className="text-xs leading-relaxed" style={{ color: config.muted_color }}>
                    {store.ai_return_policy}
                  </p>
                </div>
              )}

              {store.ai_extra_notes && (
                <p className="text-xs leading-relaxed" style={{ color: config.muted_color }}>
                  Catatan toko: {store.ai_extra_notes}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  };

  const sectionRenderers: Record<SectionId, () => React.ReactNode> = {
    announcement: renderAnnouncement,
    hero: renderHero,
    highlights: renderHighlights,
    catalog: renderCatalog,
    promo_banner: renderPromoBanner,
    testimonials: renderTestimonials,
    faq: renderFaq,
    store_info: renderStoreInfo,
  };

  const hasAnnouncementFirst =
    config.section_order[0] === "announcement" && config.sections_enabled.announcement;

  return (
    <div
      className="min-h-full flex flex-col"
      style={{
        ...fontStyle,
        backgroundColor: config.background_color,
        color: config.text_color,
      }}
    >
      {hasAnnouncementFirst && renderAnnouncement()}
      {renderHeader()}

      <main className="flex-1 pb-12">
        {config.section_order.map((sectionId) => {
          if (sectionId === "announcement" && hasAnnouncementFirst) return null;
          return sectionRenderers[sectionId]();
        })}
      </main>

      {!isPreview && cartCount > 0 && (
        <div
          className="sticky bottom-0 z-30 border-t px-4 py-3 sm:hidden"
          style={{
            backgroundColor: config.surface_color,
            borderColor: config.border_color,
          }}
        >
          <button
            type="button"
            onClick={() => onOpenCart?.()}
            className={`min-h-11 w-full ${radiusControl} text-sm font-semibold flex items-center justify-between px-4`}
            style={{ backgroundColor: primaryColor, color: primaryText }}
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              {cartCount} item di keranjang
            </span>
            <span className="tabular-nums">{formatRupiah(cartTotal)}</span>
          </button>
        </div>
      )}

      <footer
        className="border-t mt-auto"
        style={{
          backgroundColor: config.surface_color,
          borderColor: config.border_color,
          color: config.muted_color,
        }}
      >
        <div
          className={`mx-auto flex max-w-6xl flex-col ${
            isMobilePreview ? "" : "sm:flex-row"
          } items-center justify-between gap-3 ${containerPad} py-6 text-xs`}
        >
          <div className="space-y-1 text-center sm:text-left">
            <p>
              &copy; {currentYear}{" "}
              <strong style={{ color: config.text_color }}>{store.name}</strong>
              {locationLabel ? ` | ${locationLabel}` : ""}
            </p>
            {config.footer_note && <p>{config.footer_note}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {config.instagram_url && (
              <a
                href={isPreview ? undefined : config.instagram_url}
                onClick={(e) => isPreview && e.preventDefault()}
                target={isPreview ? undefined : "_blank"}
                rel={isPreview ? undefined : "noopener noreferrer"}
                className="underline hover:opacity-80"
              >
                Instagram
              </a>
            )}
            {config.tiktok_url && (
              <a
                href={isPreview ? undefined : config.tiktok_url}
                onClick={(e) => isPreview && e.preventDefault()}
                target={isPreview ? undefined : "_blank"}
                rel={isPreview ? undefined : "noopener noreferrer"}
                className="underline hover:opacity-80"
              >
                TikTok
              </a>
            )}
            <Link
              href={isPreview ? "#" : "/"}
              onClick={(e) => isPreview && e.preventDefault()}
              className="hover:opacity-80"
            >
              Dibuat dengan{" "}
              <span className="font-semibold" style={{ color: config.text_color }}>
                Pranatara
              </span>
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
