export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

const ACCESS_TOKEN_KEY = "pranatara_access_token";
const REFRESH_TOKEN_KEY = "pranatara_refresh_token";
export const AUTH_EXPIRED_EVENT = "pranatara:auth-expired";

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
  avatar_url?: string | null;
  has_store: boolean;
  is_verified?: boolean;
  has_password?: boolean;
  has_google?: boolean;
  require_login_otp?: boolean;
  session_timeout_minutes?: number;
  password_changed_at?: string | null;
  created_at: string;
}

export type StorefrontStatus = "draft" | "ready_for_review" | "published";

export interface NotificationPrefs {
  new_approval: boolean;
  critical_stock: boolean;
  publish_failed: boolean;
  new_order: boolean;
  ai_quota_exhausted?: boolean;
  qris_payment_paid?: boolean;
  promo_sent?: boolean;
  security_alert?: boolean;
}

export interface OperatingDaySchedule {
  enabled: boolean;
  open: string;
  close: string;
}

export type OperatingScheduleMap = Record<string, OperatingDaySchedule>;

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
  logo_url?: string | null;
  operating_hours?: string | null;
  operating_schedule?: OperatingScheduleMap;
  max_discount_pct?: number;
  default_min_stock?: number;
  ai_payment_methods?: string[];
  ai_delivery_options?: string[];
  ai_oos_behavior?: "suggest_alternative" | "allow_preorder" | "notify_only" | string;
  ai_return_policy?: string | null;
  ai_extra_notes?: string | null;
  storefront_status?: StorefrontStatus | string;
  notification_prefs?: NotificationPrefs;
  theme_config: Record<string, unknown>;
  draft_theme_config?: Record<string, unknown>;
  is_published: boolean;
  last_published_at?: string | null;
  created_at: string;
}

export interface ProductVariantItem {
  id: number;
  store_id?: number;
  product_id: number;
  name: string;
  sku: string | null;
  price_delta: number;
  stock: number;
  is_active: boolean;
  created_at: string;
}

export interface CategorySummaryItem {
  name: string;
  product_count: number;
  low_stock_count: number;
}

export interface ProductPaginatedResult {
  items: ProductItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface ProductItem {
  id: number;
  store_id: number;
  name: string;
  category: string | null;
  sku: string | null;
  description: string | null;
  price: number;
  promo_price: number | null;
  stock: number;
  min_stock: number;
  sales_count: number;
  image_url: string | null;
  is_active: boolean;
  variants?: ProductVariantItem[];
  created_at: string;
}

export type StockReasonType = "restock" | "offline_sale" | "online_sale" | "damaged" | "correction";

export interface StockMovementItem {
  id: number;
  store_id?: number;
  product_id: number;
  actor_user_id?: number | null;
  actor_name?: string | null;
  delta: number;
  stock_before: number;
  stock_after: number;
  reason_type: StockReasonType | string;
  note: string | null;
  created_at: string;
}

export interface StockAdjustmentResult {
  product: ProductItem;
  movement: StockMovementItem;
}

export interface ImportValidRow {
  row_number: number;
  name: string;
  category?: string | null;
  sku?: string | null;
  price: number;
  promo_price?: number | null;
  stock: number;
  min_stock: number;
  description?: string | null;
}

export interface ImportErrorRow {
  row_number: number;
  name?: string | null;
  sku?: string | null;
  errors: string[];
}

export interface ImportPreviewResult {
  total_rows: number;
  valid_count: number;
  error_count: number;
  valid_rows: ImportValidRow[];
  errors: ImportErrorRow[];
}

export interface ImportCommitResult {
  imported_count: number;
  skipped_count: number;
  created_ids?: number[];
  errors?: ImportErrorRow[];
  message?: string;
}

export interface AttentionItem {
  type: string;
  severity: "critical" | "warning" | "info" | string;
  title: string;
  reason: string;
  cta_href: string;
  cta_label?: string;
}

export interface AuditActivityItem {
  id: number;
  store_id?: number;
  actor_user_id?: number | null;
  actor_name?: string | null;
  event_type: string;
  entity_type?: string | null;
  entity_id?: string | number | null;
  summary: string;
  metadata_json?: Record<string, unknown> | null;
  created_at: string;
}

export interface DashboardIntegrationsStatus {
  telegram_connected: boolean;
  storage_ready: boolean;
  agent_ready: boolean;
}

export interface SalesTrendPoint {
  date: string;
  label: string;
  gross_revenue: number;
  orders_count: number;
}

export interface TopProductStat {
  product_id: number | null;
  name: string;
  quantity_sold: number;
  gross_revenue: number;
}

export interface SalesChannelBreakdown {
  online_revenue: number;
  online_orders: number;
  offline_revenue: number;
  offline_orders: number;
}

export interface SalesAnalyticsResponse {
  has_transactions: boolean;
  period_days: number;
  gross_revenue: number;
  orders_count: number;
  avg_order_value: number;
  previous_gross_revenue: number;
  revenue_change_pct: number | null;
  channel_breakdown: SalesChannelBreakdown;
  trend: SalesTrendPoint[];
  top_products: TopProductStat[];
  updated_at: string;
}

export type OrderChannel = "offline" | "online";
export type OrderStatus = "pending" | "paid" | "completed" | "cancelled";

export interface OrderItemSnapshot {
  id: number;
  order_id?: number;
  product_id: number | null;
  variant_id: number | null;
  product_name_snapshot: string;
  variant_name_snapshot: string | null;
  unit_price_snapshot: number;
  quantity: number;
  subtotal: number;
}

export interface OrderRecord {
  id: number;
  store_id: number;
  order_number: string;
  channel: OrderChannel | string;
  status: OrderStatus | string;
  customer_name: string | null;
  customer_phone?: string | null;
  note: string | null;
  gross_total: number;
  payment_method?: string | null;
  payment_provider?: string | null;
  external_payment_id?: string | null;
  paid_at?: string | null;
  created_by_user_id?: number | null;
  items: OrderItemSnapshot[];
  created_at: string;
  updated_at: string;
}

export type PromoChannel = "telegram" | "whatsapp_draft" | "instagram_draft";
export type PromoScheduleStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "published"
  | "cancelled";

export interface PromoScheduleItem {
  id: number;
  store_id: number;
  product_id: number | null;
  product_name?: string | null;
  product_price?: number | null;
  computed_promo_price?: number | null;
  approval_id: number | null;
  title: string;
  channel: PromoChannel | string;
  discount_pct: number;
  caption: string | null;
  scheduled_at: string;
  status: PromoScheduleStatus | string;
  created_at: string;
  updated_at: string;
}

export interface DashboardSummary {
  total_active_products: number;
  products_without_image: number;
  critical_stock_count: number;
  low_stock_count: number;
  safe_stock_count: number;
  pending_approvals_count: number;
  store_status: StorefrontStatus | string;
  store_slug: string;
  last_published_at: string | null;
  has_transactions: boolean;
  orders_count_7d?: number;
  gross_revenue_7d?: number;
  avg_order_value_7d?: number;
  sales_trend_7d?: SalesTrendPoint[];
  integrations_status: DashboardIntegrationsStatus;
  attention_items: AttentionItem[];
  recent_activities: AuditActivityItem[];
  updated_at: string;
}

export interface StorefrontVersionItem {
  id: number;
  store_id?: number;
  version_number: number;
  theme_config: Record<string, unknown>;
  published_by_user_id?: number | null;
  created_at: string;
}

export interface StorefrontState {
  store_status: StorefrontStatus | string;
  is_published: boolean;
  slug: string;
  name?: string;
  sector?: string;
  description?: string | null;
  operating_hours?: string | null;
  whatsapp_number?: string | null;
  live_theme_config: Record<string, unknown>;
  draft_theme_config: Record<string, unknown>;
  last_published_at: string | null;
  missing_fields: string[];
  versions: StorefrontVersionItem[];
}

export interface SlugCheckResult {
  available: boolean;
  slug: string;
}

export type ApprovalDecisionStatus = "pending" | "approved" | "rejected" | "expired";
export type ApprovalExecutionStatus = "not_started" | "executing" | "executed" | "failed";

export interface AgentApprovalPayload {
  action_type?: string;
  summary?: string;
  reasoning?: string;
  confidence_note?: string;
  impact_summary?: string;
  risk_note?: string;
  payload?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AgentApprovalItem {
  id: number;
  store_id: number;
  thread_id: string;
  parent_approval_id?: number | null;
  proposal_version?: number;
  proposal_hash?: string | null;
  action_type: string;
  payload: AgentApprovalPayload;
  status: ApprovalDecisionStatus;
  execution_status?: ApprovalExecutionStatus;
  execution_result?: Record<string, unknown> | null;
  rejection_reason: string | null;
  expires_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentApprovalDetail extends AgentApprovalItem {
  revisions?: AgentApprovalItem[];
  parent?: AgentApprovalItem | null;
  ancestors?: AgentApprovalItem[];
  children?: AgentApprovalItem[];
  revision_chain?: AgentApprovalItem[];
}

export interface AgentRunResponse {
  run_id?: string;
  approval_id?: number | null;
  approval_ids?: number[];
  proposals_count?: number;
  thread_id: string;
  status: string;
  process_status?: string;
  proposal_version?: number;
  proposal_hash?: string | null;
  expires_at?: string | null;
  proposal?: AgentApprovalPayload | null;
  proposals?: AgentApprovalPayload[];
  tool_calls_used?: number;
  guardrail_status?: string;
  critic_status?: string;
  message?: string;
}

export interface AgentEvalCaseResult {
  id: string;
  title: string;
  passed: boolean;
  detail: string;
}

export interface AgentEvalSuiteResponse {
  total_cases: number;
  passed_cases: number;
  score_pct: number;
  ran_at: string;
  results: AgentEvalCaseResult[];
}

export interface AgentTraceSummaryItem {
  id: number;
  workflow: string;
  latency_ms: number;
  tokens_est: number;
  tool_calls_count: number;
  retry_count: number;
  guardrail_status: string;
  critic_status?: string | null;
  success: boolean;
  created_at: string;
}

export interface AgentObservabilityResponse {
  window_days: number;
  total_runs_30d: number;
  approved_count_30d: number;
  rejected_count_30d: number;
  approval_rate_pct: number | null;
  avg_latency_ms: number;
  total_tokens_est_30d: number;
  total_tool_calls_30d: number;
  guardrail_interventions_30d: number;
  critic_repairs_30d: number;
  memory: Record<string, unknown>;
  recent_traces: AgentTraceSummaryItem[];
}

export interface TelegramIntegrationState {
  connected: boolean;
  channel_label: string | null;
  channel_id: string | null;
  last_verified_at: string | null;
  source?: string | null;
}

export interface PersonalQrisSummary {
  configured: boolean;
  merchant_name: string | null;
  merchant_city: string | null;
  nmid: string | null;
  acquirer: string | null;
  original_type: string | null;
}

export interface PersonalQrisPreviewResult {
  valid: boolean;
  merchant_name: string;
  merchant_city: string | null;
  nmid: string | null;
  acquirer: string | null;
  original_type: string;
  sample_dynamic_qr?: string | null;
}

export interface DoitQrisIntegrationState {
  connected: boolean;
  enabled_for_store: boolean;
  mode: "platform" | "personal";
  environment: string | null;
  detail: string;
  personal_qris: PersonalQrisSummary;
}

export type AiProviderId = "gemini" | "claude" | "openai";

export interface AiModelOption {
  id: string;
  label: string;
}

export interface AiProviderSpec {
  id: AiProviderId;
  label: string;
  key_url: string;
  default_model: string;
  models: AiModelOption[];
}

export interface AiAgentIntegrationState {
  mode: "platform" | "custom";
  platform_available: boolean;
  platform_model: string;
  platform_quota_limit?: number;
  platform_quota_used?: number;
  platform_quota_remaining?: number;
  platform_quota_reset_at?: string | null;
  provider: AiProviderId | null;
  provider_label: string | null;
  model: string | null;
  masked_key: string | null;
  last_verified_at: string | null;
  available_providers: AiProviderSpec[];
}

export interface IntegrationsState {
  telegram: TelegramIntegrationState;
  qris: DoitQrisIntegrationState;
  ai: AiAgentIntegrationState;
}

export interface SessionItem {
  id: number;
  device_info: string;
  ip_address: string;
  login_at: string;
  last_active_at: string;
  is_current: boolean;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    code?: string,
    fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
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

export function notifyAuthExpired(reason?: string) {
  clearTokens();
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(AUTH_EXPIRED_EVENT, {
      detail: { reason: reason || "Sesi Anda telah berakhir. Silakan masuk kembali." },
    })
  );
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshSessionOnce(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        clearTokens();
        return false;
      }
      const data = (await res.json()) as TokenResponse;
      saveTokens(data);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  withAuth = false
): Promise<T> {
  const isRefreshOrLogout =
    path === "/api/v1/auth/refresh" || path === "/api/v1/auth/logout";

  if (withAuth && !isRefreshOrLogout && !getAccessToken()) {
    const refreshed = getRefreshToken() ? await refreshSessionOnce() : false;
    if (!refreshed) {
      const expiredMsg = "Sesi Anda telah berakhir. Silakan masuk kembali.";
      notifyAuthExpired(expiredMsg);
      throw new ApiError(expiredMsg, 401);
    }
  }

  const buildHeaders = (): Headers => {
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
    return headers;
  };

  let res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: buildHeaders(),
  });

  if (
    res.status === 401 &&
    withAuth &&
    !isRefreshOrLogout &&
    getRefreshToken()
  ) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) {
      res = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers: buildHeaders(),
      });
    }
  }

  if (!res.ok) {
    let message = `Permintaan gagal (${res.status})`;
    let code: string | undefined;
    let fieldErrors: Record<string, string> | undefined;

    if (res.status === 401) {
      message = "Sesi Anda telah berakhir. Silakan masuk kembali.";
    } else if (res.status === 403) {
      message = "Anda tidak memiliki izin untuk mengakses tindakan ini.";
    } else if (res.status === 429) {
      message = "Terlalu banyak permintaan. Coba lagi beberapa saat lagi.";
    }

    try {
      const data = await res.json();
      if (typeof data.detail === "string") {
        message = data.detail;
      } else if (typeof data.message === "string") {
        message = data.message;
      } else if (Array.isArray(data.detail) && data.detail[0]?.msg) {
        message = data.detail[0].msg;
      }
      if (typeof data.code === "string") {
        code = data.code;
      }
      if (data.field_errors && typeof data.field_errors === "object") {
        fieldErrors = data.field_errors as Record<string, string>;
      }
    } catch {
      // keep default message
    }

    const isUnauthenticated =
      res.status === 401 ||
      (res.status === 403 && message.trim().toLowerCase() === "not authenticated");

    if (withAuth && !isRefreshOrLogout && isUnauthenticated) {
      const friendlyMsg =
        message.trim().toLowerCase() === "not authenticated"
          ? "Sesi Anda telah berakhir. Silakan masuk kembali."
          : message;
      notifyAuthExpired(friendlyMsg);
      throw new ApiError(friendlyMsg, 401, code, fieldErrors);
    }

    throw new ApiError(message, res.status, code, fieldErrors);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

export interface PublicProductVariant {
  id: number;
  name: string;
  sku: string | null;
  price_delta: number;
  stock: number;
}

export interface PublicProductItem {
  id: number;
  name: string;
  category: string | null;
  sku: string | null;
  description: string | null;
  price: number;
  promo_price: number | null;
  stock: number;
  sales_count: number;
  image_url: string | null;
  variants: PublicProductVariant[];
  created_at: string;
}

export interface PublicStoreProfile {
  id: number;
  name: string;
  slug: string;
  sector: string;
  description: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  promo_tone: string;
  whatsapp_number: string | null;
  logo_url: string | null;
  operating_hours: string | null;
  operating_schedule: OperatingScheduleMap;
  ai_payment_methods: string[];
  ai_delivery_options: string[];
  ai_oos_behavior: "suggest_alternative" | "allow_preorder" | "notify_only" | string;
  ai_return_policy: string | null;
  ai_extra_notes: string | null;
  theme_config: Record<string, unknown>;
  last_published_at: string | null;
  ai_enabled?: boolean;
}

export interface PublicStorefrontData {
  store: PublicStoreProfile;
  products: PublicProductItem[];
  categories: string[];
}

export interface PublicOrderItemPayload {
  product_id: number;
  variant_id?: number | null;
  quantity: number;
}

export interface PublicOrderCreatePayload {
  customer_name: string;
  customer_phone?: string | null;
  payment_method?: string | null;
  delivery_option?: string | null;
  delivery_address?: string | null;
  note?: string | null;
  items: PublicOrderItemPayload[];
}

export interface PublicOrderItemSummary {
  product_id: number | null;
  variant_id: number | null;
  product_name: string;
  variant_name: string | null;
  unit_price: number;
  quantity: number;
  subtotal: number;
}

export interface PublicQrisPaymentInfo {
  payment_id: string;
  status: string;
  qr_content: string | null;
  hosted_url: string | null;
  expires_at: string | null;
  fee_amount: number;
  total_amount: number;
  environment: string;
  store_routing: string;
  mode?: "platform" | "personal_manual" | string;
  merchant_name?: string | null;
}

export interface PublicOrderCreateResult {
  order_id: number;
  order_number: string;
  status: string;
  gross_total: number;
  payment_method?: string | null;
  items: PublicOrderItemSummary[];
  qris?: PublicQrisPaymentInfo | null;
  whatsapp_url: string | null;
  created_at: string;
}

export interface PublicOrderStatusResult {
  order_id: number;
  order_number: string;
  status: string;
  gross_total: number;
  payment_method?: string | null;
  customer_name?: string | null;
  items: PublicOrderItemSummary[];
  qris?: PublicQrisPaymentInfo | null;
  whatsapp_url: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface PublicOrdersBatchStatusResult {
  orders: PublicOrderStatusResult[];
}

export interface PublicStoreChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface PublicStoreChatResult {
  reply: string;
  suggested_product_ids: number[];
  source: "ai" | "store_data";
}

export interface StorefrontAIAssistResult {
  updated_config: Record<string, unknown>;
  summary: string;
  changed_sections: string[];
  source: "ai" | "smart_preset";
}

export interface StorefrontBannerUploadResult {
  hero_image_url: string | null;
  draft_theme_config: Record<string, unknown>;
}
