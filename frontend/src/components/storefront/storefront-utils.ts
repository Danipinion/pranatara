import type {
  OperatingScheduleMap,
  PublicProductItem,
  PublicProductVariant,
} from "@/lib/api";

export type TemplateId = "ritel" | "kuliner" | "jasa";

export interface CartLineItem {
  key: string;
  productId: number;
  variantId: number | null;
  productName: string;
  variantName: string | null;
  unitPrice: number;
  originalPrice: number;
  imageUrl: string | null;
  maxStock: number;
  allowPreorder: boolean;
  quantity: number;
}

export const STORE_DAYS = [
  { key: "senin", label: "Senin", jsDay: 1 },
  { key: "selasa", label: "Selasa", jsDay: 2 },
  { key: "rabu", label: "Rabu", jsDay: 3 },
  { key: "kamis", label: "Kamis", jsDay: 4 },
  { key: "jumat", label: "Jumat", jsDay: 5 },
  { key: "sabtu", label: "Sabtu", jsDay: 6 },
  { key: "minggu", label: "Minggu", jsDay: 0 },
] as const;

const PAYMENT_LABEL_MAP: Record<string, string> = {
  tunai: "Tunai / COD",
  cod: "Tunai / COD",
  qris: "QRIS",
  transfer_bank: "Transfer Bank",
  transfer: "Transfer Bank",
  e_wallet: "E-Wallet",
  ewallet: "E-Wallet",
};

const DELIVERY_LABEL_MAP: Record<string, string> = {
  ambil_di_toko: "Ambil di Toko",
  pickup: "Ambil di Toko",
  kurir_lokal: "Antar Kurir Lokal",
  ojek_online: "Ojek Online",
  ekspedisi: "Ekspedisi Reguler",
};

export function formatRupiah(amount: number): string {
  return `Rp${Math.max(0, Math.round(amount)).toLocaleString("id-ID")}`;
}

export function getCartItemKey(productId: number, variantId: number | null): string {
  return `${productId}:${variantId ?? "base"}`;
}

export function getBaseEffectivePrice(product: PublicProductItem): number {
  if (product.promo_price !== null && product.promo_price < product.price) {
    return product.promo_price;
  }
  return product.price;
}

export function getVariantEffectivePrice(
  product: PublicProductItem,
  variant: PublicProductVariant | null
): number {
  const base = getBaseEffectivePrice(product);
  if (!variant) return base;
  return Math.max(0, base + (variant.price_delta || 0));
}

export function getDiscountPercent(price: number, promoPrice: number | null): number | null {
  if (promoPrice === null || price <= 0 || promoPrice >= price) return null;
  return Math.max(1, Math.round(((price - promoPrice) / price) * 100));
}

export function humanizePaymentMethod(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return PAYMENT_LABEL_MAP[key] || raw.trim();
}

export function humanizeDeliveryOption(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return DELIVERY_LABEL_MAP[key] || raw.trim();
}

export function buildWhatsAppUrl(phone: string | null | undefined, message?: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D+/g, "");
  if (!digits) return null;
  if (digits.startsWith("0")) {
    digits = `62${digits.slice(1)}`;
  } else if (!digits.startsWith("62") && digits.length >= 9) {
    digits = `62${digits}`;
  }
  if (!message) return `https://wa.me/${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function readThemeString(
  themeConfig: Record<string, unknown> | undefined,
  key: string,
  fallback = ""
): string {
  const value = themeConfig?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function resolveTemplateId(
  themeConfig: Record<string, unknown> | undefined,
  sector: string
): TemplateId {
  const raw = readThemeString(themeConfig, "template_type", sector).toLowerCase();
  if (raw === "kuliner" || raw === "jasa" || raw === "ritel") {
    return raw;
  }
  return "ritel";
}

export function resolvePrimaryColor(
  themeConfig: Record<string, unknown> | undefined,
  sector: string
): string {
  const raw = readThemeString(themeConfig, "primary_color", "");
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  if (sector === "kuliner") return "#b54012";
  if (sector === "jasa") return "#596b00";
  return "#1b6e68";
}

export function getStoreOpenStatus(schedule: OperatingScheduleMap | undefined): {
  hasSchedule: boolean;
  isOpen: boolean;
  todayKey: string;
  todayLabel: string;
  todayHoursText: string;
} {
  const now = new Date();
  const wibFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = wibFormatter.formatToParts(now);
  const weekdayPart = parts.find((p) => p.type === "weekday")?.value || "Mon";
  const hourPart = Number(parts.find((p) => p.type === "hour")?.value || "0");
  const minutePart = Number(parts.find((p) => p.type === "minute")?.value || "0");

  const weekdayToKey: Record<string, (typeof STORE_DAYS)[number]["key"]> = {
    Mon: "senin",
    Tue: "selasa",
    Wed: "rabu",
    Thu: "kamis",
    Fri: "jumat",
    Sat: "sabtu",
    Sun: "minggu",
  };
  const todayKey = weekdayToKey[weekdayPart] || "senin";
  const todayMeta = STORE_DAYS.find((d) => d.key === todayKey) || STORE_DAYS[0];

  if (!schedule || typeof schedule !== "object" || Object.keys(schedule).length === 0) {
    return {
      hasSchedule: false,
      isOpen: true,
      todayKey,
      todayLabel: todayMeta.label,
      todayHoursText: "",
    };
  }

  const todayEntry = schedule[todayKey];
  if (!todayEntry || !todayEntry.enabled) {
    return {
      hasSchedule: true,
      isOpen: false,
      todayKey,
      todayLabel: todayMeta.label,
      todayHoursText: "Tutup hari ini",
    };
  }

  const parseMin = (hhmm: string): number => {
    const [h, m] = hhmm.split(":").map((n) => Number(n));
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  const currentMinutes = hourPart * 60 + minutePart;
  const openMinutes = parseMin(todayEntry.open || "08:00");
  const closeMinutes = parseMin(todayEntry.close || "20:00");
  const isOpen =
    closeMinutes >= openMinutes
      ? currentMinutes >= openMinutes && currentMinutes <= closeMinutes
      : currentMinutes >= openMinutes || currentMinutes <= closeMinutes;

  return {
    hasSchedule: true,
    isOpen,
    todayKey,
    todayLabel: todayMeta.label,
    todayHoursText: `${todayEntry.open} - ${todayEntry.close} WIB`,
  };
}
