export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

const ACCESS_TOKEN_KEY = "pranatara_access_token";
const REFRESH_TOKEN_KEY = "pranatara_refresh_token";

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in_minutes: number;
  session_id: number;
}

export interface OTPChallengeResponse {
  requires_otp: boolean;
  challenge_id: string;
  masked_email: string;
  purpose: "register" | "login";
  expires_in_minutes: number;
  message: string;
}

export interface OTPChallengeStatusResponse {
  valid: boolean;
  challenge_id: string;
  masked_email: string;
  purpose: "register" | "login";
  expires_at: string;
}

export interface UserProfile {
  id: number;
  email: string;
  username: string;
  role: "merchant" | "customer";
  phone_number: string | null;
  has_store: boolean;
  created_at: string;
}

export interface StoreProfile {
  id: number;
  user_id: number;
  name: string;
  slug: string;
  sector: string;
  description: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  scale: string;
  target_audience: string | null;
  promo_tone: string;
  whatsapp_number: string | null;
  theme_config: Record<string, unknown>;
  is_published: boolean;
  created_at: string;
}

export interface ProductItem {
  id: number;
  store_id: number;
  name: string;
  description: string | null;
  price: number;
  promo_price: number | null;
  stock: number;
  min_stock: number;
  sales_count: number;
  image_url: string | null;
  created_at: string;
}

export interface AgentApprovalItem {
  id: number;
  store_id: number;
  thread_id: string;
  action_type: string;
  payload: {
    action_type?: string;
    summary?: string;
    reasoning?: string;
    payload?: Record<string, unknown>;
  };
  status: "pending" | "approved" | "rejected";
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface SessionItem {
  id: number;
  device_info: string;
  ip_address: string;
  login_at: string;
  last_active_at: string;
  is_current: boolean;
}

export function saveTokens(tokens: Pick<TokenResponse, "access_token" | "refresh_token">) {
  if (typeof window === "undefined") return;
  localStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token);
  localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token);
}

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function clearTokens() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  withAuth = false
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (withAuth) {
    const token = getAccessToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Permintaan gagal (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data.detail) && data.detail[0]?.msg) {
        message = data.detail[0].msg;
      }
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}
