import type { PublicOrderItemSummary, PublicQrisPaymentInfo } from "@/lib/api";

export interface StoredBuyerOrder {
  order_id: number;
  order_number: string;
  status: string;
  gross_total: number;
  payment_method: string | null;
  customer_name: string | null;
  items: PublicOrderItemSummary[];
  qris: PublicQrisPaymentInfo | null;
  whatsapp_url: string | null;
  paid_at: string | null;
  created_at: string;
}

const MAX_STORED_ORDERS = 25;

function storageKey(slug: string): string {
  return `pranatara_buyer_orders_${slug.trim().toLowerCase()}`;
}

export function loadBuyerOrders(slug: string): StoredBuyerOrder[] {
  if (typeof window === "undefined" || !slug) return [];
  try {
    const raw = window.localStorage.getItem(storageKey(slug));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredBuyerOrder =>
        Boolean(item && typeof item === "object" && typeof item.order_number === "string")
    );
  } catch {
    return [];
  }
}

export function saveBuyerOrder(slug: string, order: StoredBuyerOrder): StoredBuyerOrder[] {
  if (typeof window === "undefined" || !slug) return [order];
  const existing = loadBuyerOrders(slug);
  const filtered = existing.filter((item) => item.order_number !== order.order_number);
  const next = [order, ...filtered].slice(0, MAX_STORED_ORDERS);
  try {
    window.localStorage.setItem(storageKey(slug), JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function mergeBuyerOrderStatuses(
  slug: string,
  updates: StoredBuyerOrder[]
): StoredBuyerOrder[] {
  if (typeof window === "undefined" || !slug || updates.length === 0) {
    return loadBuyerOrders(slug);
  }
  const updateMap = new Map(updates.map((u) => [u.order_number, u]));
  const current = loadBuyerOrders(slug);
  const next = current.map((item) => {
    const fresh = updateMap.get(item.order_number);
    if (!fresh) return item;
    return {
      ...item,
      status: fresh.status,
      paid_at: fresh.paid_at,
      qris: fresh.qris ?? item.qris,
      whatsapp_url: fresh.whatsapp_url ?? item.whatsapp_url,
    };
  });
  try {
    window.localStorage.setItem(storageKey(slug), JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function removeBuyerOrder(slug: string, orderNumber: string): StoredBuyerOrder[] {
  if (typeof window === "undefined" || !slug) return [];
  const next = loadBuyerOrders(slug).filter((item) => item.order_number !== orderNumber);
  try {
    window.localStorage.setItem(storageKey(slug), JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}
