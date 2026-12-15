"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  MessageCircle,
  MessageSquare,
  Package,
  RefreshCw,
  Send,
  ShieldCheck,
  Store,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

export interface ApprovalProposal {
  action_type: string;
  summary: string;
  reasoning?: string;
  payload?: Record<string, unknown>;
  confidence_note?: string;
  impact_summary?: string;
  risk_note?: string;
  data_basis?: string | Record<string, unknown>;
}

export type DecisionStatus = "pending" | "approved" | "rejected" | "expired";
export type ExecutionStatus = "not_started" | "executing" | "executed" | "failed";

export interface ApprovalCardProps {
  approvalId: number;
  status: DecisionStatus;
  proposal: ApprovalProposal;
  isSubmitting?: boolean;
  onApprove: (id: number) => void;
  onReject: (id: number, reason: string) => void;
  onDecline?: (id: number, reason?: string) => void;
  proposalVersion?: number;
  parentApprovalId?: number | null;
  executionStatus?: ExecutionStatus | string;
  executionResult?: Record<string, unknown> | null;
  rejectionReason?: string | null;
  expiresAt?: string | null;
  createdAt?: string | null;
  isRetrying?: boolean;
  onRetry?: (id: number) => void;
}

const DECISION_META: Record<DecisionStatus, { label: string; style: string }> = {
  pending: {
    label: "Menunggu",
    style: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
  },
  approved: {
    label: "Disetujui",
    style: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
  },
  rejected: {
    label: "Ditolak",
    style: "bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30",
  },
  expired: {
    label: "Kedaluwarsa",
    style: "bg-[#586e75]/15 text-[#586e75] border-[#586e75]/30",
  },
};

const EXECUTION_META: Record<string, { label: string; style: string }> = {
  not_started: {
    label: "Belum Dijalankan",
    style: "bg-[#eee8d5] text-[#586e75] border-[#dcd4be]",
  },
  executing: {
    label: "Sedang Dijalankan",
    style: "bg-[#1b6e68]/15 text-[#1b6e68] border-[#1b6e68]/30",
  },
  executed: {
    label: "Berhasil Dijalankan",
    style: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
  },
  failed: {
    label: "Eksekusi Gagal",
    style: "bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30",
  },
};

const ACTION_LABEL: Record<string, string> = {
  promo_post: "Promosi & Diskon",
  publish_store: "Publikasi Toko Web",
  restock_po: "Rekomendasi Restok",
  stock_restock: "Rekomendasi Restok",
  po_draft: "Draf Pesanan Supplier (PO)",
  sales_insight: "Analisis Tren Penjualan",
};

interface ChannelBadgeMeta {
  code: "telegram" | "whatsapp_draft" | "instagram_draft";
  shortLabel: string;
  fullLabel: string;
  style: string;
  isShareDraft: boolean;
}

function resolveChannelMeta(
  rawChannel: string | null,
  rawTargetChannel: string | null,
  actionType: string
): ChannelBadgeMeta | null {
  const combined = `${rawChannel ?? ""} ${rawTargetChannel ?? ""}`.toLowerCase();
  if (combined.includes("whatsapp")) {
    return {
      code: "whatsapp_draft",
      shortLabel: "WhatsApp",
      fullLabel: rawTargetChannel || "Draf WhatsApp",
      style: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      isShareDraft: true,
    };
  }
  if (combined.includes("instagram")) {
    return {
      code: "instagram_draft",
      shortLabel: "Instagram",
      fullLabel: rawTargetChannel || "Draf Instagram",
      style: "bg-[#b54012]/15 text-[#b54012] border-[#b54012]/30",
      isShareDraft: true,
    };
  }
  if (combined.includes("telegram") || actionType === "promo_post") {
    return {
      code: "telegram",
      shortLabel: "Telegram",
      fullLabel: rawTargetChannel || "Channel Telegram",
      style: "bg-[#1b6e68]/15 text-[#1b6e68] border-[#1b6e68]/30",
      isShareDraft: false,
    };
  }
  return null;
}

function formatDataBasis(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const rec = value as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof rec.period_days === "number") {
    parts.push(`Periode ${rec.period_days} hari terakhir`);
  }
  if (typeof rec.orders_count === "number") {
    parts.push(
      rec.orders_count > 0
        ? `${rec.orders_count} transaksi tercatat`
        : "Belum ada transaksi tercatat"
    );
  }
  if (typeof rec.active_products_count === "number") {
    parts.push(`${rec.active_products_count} produk aktif`);
  } else if (typeof rec.total_active_products === "number") {
    parts.push(`${rec.total_active_products} produk aktif`);
  }
  if (typeof rec.timestamp === "string") {
    const formatted = formatDateTimeId(rec.timestamp);
    if (formatted) parts.push(`Data per ${formatted} WIB`);
  }
  return parts.length > 0 ? parts.join(" | ") : null;
}

function formatRupiah(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return `Rp${Math.round(value).toLocaleString("id-ID")}`;
}

function formatDateTimeId(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function ApprovalCard({
  approvalId,
  status,
  proposal,
  isSubmitting = false,
  onApprove,
  onReject,
  onDecline,
  proposalVersion,
  parentApprovalId,
  executionStatus,
  executionResult,
  rejectionReason,
  expiresAt,
  createdAt,
  isRetrying = false,
  onRetry,
}: ApprovalCardProps) {
  const [actionMode, setActionMode] = useState<"none" | "revise" | "decline">("none");
  const [reason, setReason] = useState("");
  const [copiedShare, setCopiedShare] = useState(false);

  const handleConfirmRevise = () => {
    if (!reason.trim()) return;
    onReject(approvalId, reason.trim());
    setActionMode("none");
    setReason("");
  };

  const handleConfirmDecline = () => {
    const trimmed = reason.trim();
    if (onDecline) {
      onDecline(approvalId, trimmed || undefined);
    } else {
      onReject(approvalId, trimmed || "Ditolak oleh pemilik usaha.");
    }
    setActionMode("none");
    setReason("");
  };

  const handleCopyShareText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // Ignore clipboard permission errors on restricted contexts
    }
  };

  const payload = asRecord(proposal.payload) ?? {};
  const actionLabel =
    ACTION_LABEL[proposal.action_type] ||
    proposal.action_type.replace(/_/g, " ");

  const decisionMeta = DECISION_META[status] ?? DECISION_META.pending;
  const execMeta = executionStatus ? EXECUTION_META[executionStatus] : null;

  // Extract concrete details across action types
  const productName = asString(payload.product_name) ?? asString(payload.name);
  const originalPrice =
    asNumber(payload.original_price) ??
    asNumber(payload.price_before) ??
    asNumber(payload.normal_price) ??
    asNumber(payload.price);
  const promoPrice =
    asNumber(payload.promo_price) ?? asNumber(payload.price_after);
  const discountPct =
    asNumber(payload.discount_pct) ??
    (originalPrice && promoPrice && originalPrice > 0
      ? Math.round(((originalPrice - promoPrice) / originalPrice) * 100)
      : null);
  const rawChannel = asString(payload.channel);
  const targetChannel =
    asString(payload.target_channel) ??
    rawChannel ??
    (proposal.action_type === "promo_post" ? "Channel Telegram" : null);
  const execRecord = asRecord(executionResult);
  const channelMeta = resolveChannelMeta(
    rawChannel ?? asString(execRecord?.channel),
    asString(payload.target_channel) ?? asString(execRecord?.channel_label),
    proposal.action_type
  );
  const scheduledAtFormatted = formatDateTimeId(asString(payload.scheduled_at));
  const caption = asString(payload.caption) ?? asString(payload.message);

  // Sales insight historical findings
  const isSalesInsight = proposal.action_type === "sales_insight";
  const insightHistory = asRecord(payload.sales_history_30d) ?? payload;
  const insightPeriodDays =
    asNumber(insightHistory.period_days) ?? asNumber(payload.period_days) ?? 30;
  const insightOrdersCount =
    asNumber(insightHistory.orders_count) ?? asNumber(payload.orders_count);
  const insightGrossRevenue =
    asNumber(insightHistory.gross_revenue) ?? asNumber(payload.gross_revenue);
  const insightAvgOrderValue =
    asNumber(insightHistory.avg_order_value) ?? asNumber(payload.avg_order_value);
  const insightChannelSplit = asRecord(payload.channel_split);
  const insightOnlineOrders =
    asNumber(insightChannelSplit?.online_orders) ??
    asNumber(insightHistory.online_orders) ??
    asNumber(payload.online_orders);
  const insightOfflineOrders =
    asNumber(insightChannelSplit?.offline_orders) ??
    asNumber(insightHistory.offline_orders) ??
    asNumber(payload.offline_orders);
  const insightTopProducts = (
    (Array.isArray(insightHistory.top_products) && insightHistory.top_products) ||
    (Array.isArray(payload.top_products) && payload.top_products) ||
    []
  )
    .map((item) => asRecord(item))
    .filter((item): item is Record<string, unknown> => item !== null);
  const insightSlowMovers = (
    (Array.isArray(insightHistory.slow_moving_products) &&
      insightHistory.slow_moving_products) ||
    (Array.isArray(payload.slow_moving_products) && payload.slow_moving_products) ||
    (Array.isArray(payload.slow_movers) && payload.slow_movers) ||
    []
  )
    .map((item) => {
      if (typeof item === "string") return { name: item } as Record<string, unknown>;
      return asRecord(item);
    })
    .filter((item): item is Record<string, unknown> => item !== null);
  const insightRecommendedAction = asString(payload.recommended_action);
  const insightRecommendedActions = Array.isArray(payload.recommended_actions)
    ? payload.recommended_actions.filter(
        (x): x is string => typeof x === "string" && x.trim().length > 0
      )
    : [];
  const insightHasTransactions =
    typeof insightHistory.has_transactions === "boolean"
      ? insightHistory.has_transactions
      : typeof payload.has_transactions === "boolean"
        ? payload.has_transactions
        : (insightOrdersCount ?? 0) > 0;
  const hasSalesInsightDetails =
    isSalesInsight ||
    insightTopProducts.length > 0 ||
    insightSlowMovers.length > 0 ||
    insightGrossRevenue !== null;

  // Storefront theme details
  const themeConfig =
    asRecord(payload.theme_config) ?? asRecord(payload.draft_theme_config);
  const storeChanges = Array.isArray(payload.changes)
    ? payload.changes
    : null;
  const missingFields = Array.isArray(payload.missing_fields)
    ? payload.missing_fields.filter((x): x is string => typeof x === "string")
    : [];

  // PO / Restock items
  const rawItems =
    (Array.isArray(payload.items) && payload.items) ||
    (Array.isArray(payload.po_items) && payload.po_items) ||
    (Array.isArray(payload.recommendations) && payload.recommendations) ||
    null;
  const poItems = rawItems
    ? rawItems
        .map((item) => asRecord(item))
        .filter((item): item is Record<string, unknown> => item !== null)
    : [];

  const impactNote =
    asString(proposal.impact_summary) ??
    asString(proposal.risk_note) ??
    asString(payload.impact_summary) ??
    asString(payload.risk_note);
  const confidenceNote =
    asString(proposal.confidence_note) ?? asString(payload.confidence_note);
  const dataBasis =
    formatDataBasis(proposal.data_basis) ??
    formatDataBasis(payload.data_basis) ??
    asString(payload.data_range);

  const criticVerification = asRecord(payload.critic_verification);
  const criticStatus = asString(criticVerification?.status);
  const criticSummary = asString(criticVerification?.summary);
  const criticNotes = Array.isArray(criticVerification?.notes)
    ? criticVerification.notes.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
  const maxRevisionsReached = (proposalVersion ?? 1) >= 4;

  const hasPriceChange = promoPrice !== null || originalPrice !== null;
  const hasThemeDetails = Boolean(themeConfig || (storeChanges && storeChanges.length > 0));
  const hasConcreteDetails =
    hasPriceChange ||
    Boolean(caption) ||
    Boolean(targetChannel) ||
    Boolean(scheduledAtFormatted) ||
    hasThemeDetails ||
    hasSalesInsightDetails ||
    poItems.length > 0 ||
    missingFields.length > 0;

  // Execution proof extraction
  const telegramMsgId =
    execRecord &&
    (execRecord.message_id ??
      execRecord.telegram_message_id ??
      asRecord(execRecord.telegram)?.message_id);
  const poNumber = execRecord && asString(execRecord.po_number);
  const insightRef = execRecord && asString(execRecord.insight_ref);
  const publishedSlug =
    execRecord &&
    (asString(execRecord.slug) ?? asString(execRecord.store_slug));
  const publishedUrl =
    execRecord &&
    (asString(execRecord.public_url) ??
      asString(execRecord.url) ??
      (publishedSlug ? `/toko/${publishedSlug}` : null));
  const execError =
    execRecord &&
    (asString(execRecord.error) ??
      asString(execRecord.message) ??
      asString(execRecord.detail));
  const execNote =
    execRecord &&
    (asString(execRecord.note) ?? asString(execRecord.summary));
  const shareText =
    (execRecord &&
      (asString(execRecord.share_text) ??
        asString(execRecord.whatsapp_copy) ??
        asString(execRecord.instagram_caption))) ||
    (channelMeta?.isShareDraft &&
    (executionStatus === "executed" || status === "approved")
      ? caption
      : null);
  const waMeUrl = execRecord ? asString(execRecord.wa_me_url) : null;
  const safeWaMeUrl =
    waMeUrl && waMeUrl.startsWith("https://wa.me/") ? waMeUrl : null;
  const visualBrief = execRecord ? asString(execRecord.visual_brief) : null;
  const rawHashtags = execRecord?.hashtags;
  const hashtagsList = Array.isArray(rawHashtags)
    ? rawHashtags.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0)
    : typeof rawHashtags === "string" && rawHashtags.trim().length > 0
      ? rawHashtags.trim().split(/\s+/)
      : [];
  const promoScheduleStatus = execRecord
    ? asString(execRecord.promo_schedule_status)
    : null;

  const formattedExpiry = formatDateTimeId(expiresAt);
  const formattedCreated = formatDateTimeId(createdAt);

  return (
    <Card className="rounded-lg border-[#dcd4be] bg-[#fefbf3] shadow-sm">
      <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
              {actionLabel}
            </span>
            {channelMeta && proposal.action_type === "promo_post" && (
              <Badge
                variant="outline"
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium inline-flex items-center gap-1 ${channelMeta.style}`}
              >
                {channelMeta.code === "whatsapp_draft" ? (
                  <MessageCircle className="h-3 w-3" />
                ) : channelMeta.code === "instagram_draft" ? (
                  <Camera className="h-3 w-3" />
                ) : (
                  <Send className="h-3 w-3" />
                )}
                {channelMeta.shortLabel}
              </Badge>
            )}
            {parentApprovalId ? (
              <Badge
                variant="outline"
                className="rounded-md px-2 py-0.5 text-[11px] bg-[#1b6e68]/10 text-[#1b6e68] border-[#1b6e68]/30 inline-flex items-center gap-1"
              >
                <GitBranch className="h-3 w-3" />
                Revisi #{proposalVersion ?? 2} dari usulan #{parentApprovalId}
              </Badge>
            ) : proposalVersion && proposalVersion > 1 ? (
              <Badge
                variant="outline"
                className="rounded-md px-2 py-0.5 text-[11px] bg-[#1b6e68]/10 text-[#1b6e68] border-[#1b6e68]/30"
              >
                Versi #{proposalVersion}
              </Badge>
            ) : null}
          </div>

          <CardTitle className="text-base font-semibold text-[#073642] leading-snug">
            {proposal.summary}
          </CardTitle>

          {(formattedCreated || (status === "pending" && formattedExpiry)) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#586e75]">
              {formattedCreated && <span>Dibuat: {formattedCreated} WIB</span>}
              {status === "pending" && formattedExpiry && (
                <span className="inline-flex items-center gap-1 text-[#856400]">
                  <Clock className="h-3 w-3" />
                  Berlaku hingga {formattedExpiry} WIB
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Badge
            variant="outline"
            className={`rounded-md px-2.5 py-1 text-xs font-medium ${decisionMeta.style}`}
          >
            Keputusan: {decisionMeta.label}
          </Badge>
          {execMeta && (
            <Badge
              variant="outline"
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${execMeta.style}`}
            >
              Eksekusi: {execMeta.label}
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="px-5 sm:px-6 pb-4 space-y-4">
        {proposal.reasoning && (
          <p className="text-sm text-[#586e75] leading-relaxed">
            {proposal.reasoning}
          </p>
        )}

        {hasConcreteDetails && (
          <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-4 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#073642]">
              {isSalesInsight
                ? "Temuan Historis & Rekomendasi Agen"
                : "Rincian Perubahan yang Diusulkan"}
            </p>

            {/* Sales Insight Historical Findings */}
            {hasSalesInsightDetails && (
              <div className="space-y-3">
                {!insightHasTransactions ? (
                  <div className="rounded-md border border-[#856400]/30 bg-[#856400]/10 p-3.5 text-xs text-[#073642] space-y-1.5">
                    <p className="font-semibold text-[#856400]">
                      Belum ada transaksi tercatat dalam {insightPeriodDays} hari terakhir
                    </p>
                    <p className="text-[#586e75] leading-relaxed">
                      Agen tidak membuat angka penjualan fiktif. Catat transaksi kasir atau pesanan online pertama agar analisis tren penjualan berikutnya memakai riwayat nyata toko Anda.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {insightGrossRevenue !== null && (
                        <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 space-y-0.5">
                          <p className="text-[11px] text-[#586e75]">
                            Omzet Kotor ({insightPeriodDays} Hari)
                          </p>
                          <p className="text-sm font-semibold text-[#073642] tabular-nums">
                            {formatRupiah(insightGrossRevenue)}
                          </p>
                          <p className="text-[10px] text-[#586e75]">
                            Bukan laba bersih
                          </p>
                        </div>
                      )}
                      {insightOrdersCount !== null && (
                        <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 space-y-0.5">
                          <p className="text-[11px] text-[#586e75]">
                            Jumlah Transaksi
                          </p>
                          <p className="text-sm font-semibold text-[#073642] tabular-nums">
                            {insightOrdersCount} pesanan
                          </p>
                          {(insightOnlineOrders !== null ||
                            insightOfflineOrders !== null) && (
                            <p className="text-[10px] text-[#586e75] tabular-nums">
                              Online {insightOnlineOrders ?? 0} | Offline{" "}
                              {insightOfflineOrders ?? 0}
                            </p>
                          )}
                        </div>
                      )}
                      {insightAvgOrderValue !== null && (
                        <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 space-y-0.5 col-span-2 sm:col-span-1">
                          <p className="text-[11px] text-[#586e75]">
                            Rata-rata Transaksi
                          </p>
                          <p className="text-sm font-semibold text-[#073642] tabular-nums">
                            {formatRupiah(insightAvgOrderValue)}
                          </p>
                        </div>
                      )}
                    </div>

                    {insightTopProducts.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-[#596b00] inline-flex items-center gap-1.5">
                          <TrendingUp className="h-3.5 w-3.5" />
                          Produk Terlaris ({insightPeriodDays} Hari)
                        </p>
                        <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] divide-y divide-[#dcd4be]">
                          {insightTopProducts.map((item, idx) => {
                            const name =
                              asString(item.name) ??
                              asString(item.product_name) ??
                              `Produk #${idx + 1}`;
                            const qty =
                              asNumber(item.quantity_sold) ?? asNumber(item.qty);
                            const rev =
                              asNumber(item.gross_revenue) ?? asNumber(item.revenue);
                            return (
                              <div
                                key={idx}
                                className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <span className="font-medium text-[#073642]">
                                  {name}
                                </span>
                                <span className="text-[#586e75] tabular-nums">
                                  {qty !== null ? `${qty} terjual` : ""}
                                  {qty !== null && rev !== null ? " | " : ""}
                                  {rev !== null
                                    ? `Omzet Kotor ${formatRupiah(rev)}`
                                    : ""}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {insightSlowMovers.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#856400] inline-flex items-center gap-1.5">
                      <TrendingDown className="h-3.5 w-3.5" />
                      Produk Lambat Laku / Perlu Dorongan
                    </p>
                    <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] divide-y divide-[#dcd4be]">
                      {insightSlowMovers.map((item, idx) => {
                        const name =
                          asString(item.name) ??
                          asString(item.product_name) ??
                          `Produk #${idx + 1}`;
                        const sold =
                          asNumber(item.quantity_sold_30d) ??
                          asNumber(item.quantity_sold) ??
                          asNumber(item.sales_count);
                        const stock = asNumber(item.stock);
                        return (
                          <div
                            key={idx}
                            className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-medium text-[#073642]">
                              {name}
                            </span>
                            <span className="text-[#586e75] tabular-nums">
                              {sold !== null ? `${sold} terjual` : ""}
                              {sold !== null && stock !== null ? " | " : ""}
                              {stock !== null ? `Stok ${stock} pcs` : ""}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(insightRecommendedAction || insightRecommendedActions.length > 0) && (
                  <div className="rounded-md border border-[#1b6e68]/30 bg-[#1b6e68]/10 p-3 text-xs text-[#073642] space-y-1.5">
                    <p className="font-semibold text-[#1b6e68]">
                      Rekomendasi Tindak Lanjut
                    </p>
                    {insightRecommendedAction && <p>{insightRecommendedAction}</p>}
                    {insightRecommendedActions.length > 0 && (
                      <ul className="list-disc pl-5 space-y-1">
                        {insightRecommendedActions.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Promo / Price Change */}
            {hasPriceChange && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3.5 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="text-xs text-[#586e75]">
                    {productName ? `Produk: ${productName}` : "Perubahan Harga Promo"}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5 font-semibold text-[#073642] tabular-nums">
                    {originalPrice !== null && (
                      <span className="line-through text-[#586e75] font-normal">
                        {formatRupiah(originalPrice)}
                      </span>
                    )}
                    {originalPrice !== null && promoPrice !== null && (
                      <ArrowRight className="h-3.5 w-3.5 text-[#b54012]" />
                    )}
                    {promoPrice !== null && (
                      <span className="text-[#b54012]">{formatRupiah(promoPrice)}</span>
                    )}
                    {discountPct !== null && discountPct > 0 && (
                      <Badge
                        variant="outline"
                        className="rounded-md bg-[#b54012]/10 text-[#b54012] border-[#b54012]/30 text-[11px]"
                      >
                        Hemat {discountPct}%
                      </Badge>
                    )}
                  </div>
                </div>
                {channelMeta ? (
                  <div
                    className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md border ${channelMeta.style}`}
                  >
                    {channelMeta.code === "whatsapp_draft" ? (
                      <MessageCircle className="h-3.5 w-3.5" />
                    ) : channelMeta.code === "instagram_draft" ? (
                      <Camera className="h-3.5 w-3.5" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    {channelMeta.fullLabel}
                  </div>
                ) : (
                  targetChannel && (
                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1b6e68] bg-[#1b6e68]/10 px-2.5 py-1 rounded-md">
                      <Send className="h-3.5 w-3.5" />
                      {targetChannel}
                    </div>
                  )
                )}
              </div>
            )}

            {/* Target channel & scheduled time when no price change */}
            {!hasPriceChange && (channelMeta || targetChannel) && (
              <div className="flex flex-wrap items-center gap-2">
                {channelMeta ? (
                  <div
                    className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md border ${channelMeta.style}`}
                  >
                    {channelMeta.code === "whatsapp_draft" ? (
                      <MessageCircle className="h-3.5 w-3.5" />
                    ) : channelMeta.code === "instagram_draft" ? (
                      <Camera className="h-3.5 w-3.5" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Target Kanal: {channelMeta.fullLabel}
                  </div>
                ) : (
                  targetChannel && (
                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1b6e68] bg-[#1b6e68]/10 px-2.5 py-1 rounded-md">
                      <Send className="h-3.5 w-3.5" />
                      Target Kanal: {targetChannel}
                    </div>
                  )
                )}
              </div>
            )}

            {scheduledAtFormatted && (
              <p className="text-xs text-[#586e75] inline-flex items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5 text-[#b54012]" />
                Jadwal tayang: <span className="font-medium text-[#073642]">{scheduledAtFormatted} WIB</span>
              </p>
            )}

            {/* Caption preview */}
            {caption && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#586e75] inline-flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Pratinjau Teks Promosi
                </p>
                <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 text-sm text-[#073642] whitespace-pre-line leading-relaxed">
                  {caption}
                </div>
              </div>
            )}

            {/* Storefront theme changes */}
            {hasThemeDetails && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#586e75] inline-flex items-center gap-1.5">
                  <Store className="h-3.5 w-3.5" />
                  Konfigurasi Toko Web
                </p>
                {themeConfig && (
                  <div className="grid gap-2 sm:grid-cols-2 rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 text-xs">
                    {asString(themeConfig.template_type) && (
                      <div>
                        <span className="text-[#586e75]">Template: </span>
                        <span className="font-medium text-[#073642] capitalize">
                          {asString(themeConfig.template_type)}
                        </span>
                      </div>
                    )}
                    {asString(themeConfig.primary_color) && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[#586e75]">Warna Utama:</span>
                        <span
                          className="inline-block h-3.5 w-3.5 rounded border border-[#dcd4be]"
                          style={{ backgroundColor: asString(themeConfig.primary_color) ?? undefined }}
                        />
                        <span className="font-mono text-[#073642]">
                          {asString(themeConfig.primary_color)}
                        </span>
                      </div>
                    )}
                    {asString(themeConfig.hero_title) && (
                      <div className="sm:col-span-2">
                        <span className="text-[#586e75]">Judul Utama: </span>
                        <span className="font-medium text-[#073642]">
                          {asString(themeConfig.hero_title)}
                        </span>
                      </div>
                    )}
                    {asString(themeConfig.hero_subtitle) && (
                      <div className="sm:col-span-2">
                        <span className="text-[#586e75]">Subjudul: </span>
                        <span className="text-[#073642]">
                          {asString(themeConfig.hero_subtitle)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {storeChanges && storeChanges.length > 0 && (
                  <ul className="space-y-1 rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 text-xs text-[#073642] list-disc pl-6">
                    {storeChanges.map((change, idx) => {
                      if (typeof change === "string") {
                        return <li key={idx}>{change}</li>;
                      }
                      const rec = asRecord(change);
                      if (!rec) return null;
                      const field = asString(rec.field) ?? "Pengaturan";
                      const before = rec.before !== undefined ? String(rec.before ?? "-") : null;
                      const after = rec.after !== undefined ? String(rec.after ?? "-") : null;
                      return (
                        <li key={idx}>
                          <span className="font-medium">{field}:</span>{" "}
                          {before !== null && after !== null ? `${before} -> ${after}` : asString(rec.label) ?? ""}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* Missing fields warning */}
            {missingFields.length > 0 && (
              <div className="rounded-md border border-[#856400]/30 bg-[#856400]/10 p-3 text-xs text-[#073642] space-y-1">
                <p className="font-semibold text-[#856400] inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Data yang sebaiknya dilengkapi sebelum publikasi
                </p>
                <p>{missingFields.join(", ")}</p>
              </div>
            )}

            {/* PO / Restock draft items */}
            {poItems.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#586e75] inline-flex items-center gap-1.5">
                    <Package className="h-3.5 w-3.5" />
                    Daftar Item Restok / Draf PO ({poItems.length} item)
                  </p>
                  <span className="text-[11px] font-medium text-[#1b6e68]">
                    Draf internal, tidak dikirim otomatis ke supplier
                  </span>
                </div>
                <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] divide-y divide-[#dcd4be]">
                  {poItems.map((item, idx) => {
                    const itemName =
                      asString(item.product_name) ??
                      asString(item.name) ??
                      `Produk #${idx + 1}`;
                    const currentStock = asNumber(item.current_stock) ?? asNumber(item.stock);
                    const minStock = asNumber(item.min_stock);
                    const qty =
                      asNumber(item.recommended_qty) ??
                      asNumber(item.suggested_qty) ??
                      asNumber(item.quantity) ??
                      asNumber(item.qty);
                    const estCost =
                      asNumber(item.estimated_cost) ?? asNumber(item.subtotal);
                    return (
                      <div
                        key={idx}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[#073642]">{itemName}</p>
                          {(currentStock !== null || minStock !== null) && (
                            <p className="text-[#586e75]">
                              Stok saat ini: {currentStock ?? "-"}
                              {minStock !== null ? ` (batas min: ${minStock})` : ""}
                            </p>
                          )}
                        </div>
                        <div className="text-right tabular-nums">
                          {qty !== null && (
                            <p className="font-semibold text-[#073642]">
                              Saran pesan: +{qty} pcs
                            </p>
                          )}
                          {estCost !== null && (
                            <p className="text-[#586e75]">
                              Estimasi: {formatRupiah(estCost)}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Impact / Risk / Data basis notes */}
        {(impactNote || confidenceNote || dataBasis) && (
          <div className="rounded-md border border-[#dcd4be] bg-[#eee8d5]/60 px-3.5 py-2.5 space-y-1 text-xs text-[#073642]">
            {impactNote && (
              <p>
                <span className="font-semibold">Dampak & Risiko: </span>
                {impactNote}
              </p>
            )}
            {dataBasis && (
              <p className="text-[#586e75]">
                <span className="font-medium text-[#073642]">Dasar Data: </span>
                {dataBasis}
              </p>
            )}
            {confidenceNote && (
              <p className="text-[#586e75]">
                <span className="font-medium text-[#073642]">Catatan Agen: </span>
                {confidenceNote}
              </p>
            )}
          </div>
        )}

        {/* Critic Verification Strip */}
        {criticVerification && (
          <div
            className={`rounded-md border px-3.5 py-2.5 text-xs space-y-1 ${
              criticStatus === "repaired"
                ? "border-[#b58900]/40 bg-[#b58900]/10 text-[#073642]"
                : criticStatus === "warning"
                  ? "border-[#be2523]/30 bg-[#be2523]/10 text-[#073642]"
                  : "border-[#5d7715]/30 bg-[#5d7715]/10 text-[#073642]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {criticStatus === "warning" ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#be2523]" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-[#5d7715]" />
                )}
                Verifikasi Sistem
              </span>
              <span className="font-medium">
                {criticStatus === "repaired"
                  ? "Diperbaiki Otomatis"
                  : criticStatus === "warning"
                    ? "Peringatan Verifikasi"
                    : "Lolos Verifikasi"}
              </span>
            </div>
            {criticSummary && <p className="text-[#586e75]">{criticSummary}</p>}
            {criticNotes.length > 0 && (
              <ul className="list-disc pl-4 text-[#586e75] space-y-0.5">
                {criticNotes.slice(0, 3).map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Rejection Reason */}
        {status === "rejected" && rejectionReason && (
          <div className="rounded-md border border-[#be2523]/30 bg-[#be2523]/10 p-3 text-xs text-[#073642] space-y-1">
            <p className="font-semibold text-[#be2523]">Alasan Penolakan Anda</p>
            <p>{rejectionReason}</p>
          </div>
        )}

        {/* Execution Result Proof or Failure */}
        {executionStatus === "executed" && (
          <div className="rounded-md border border-[#596b00]/30 bg-[#596b00]/10 p-3.5 text-xs text-[#073642] space-y-1.5">
            <p className="font-semibold text-[#596b00] inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" />
              Bukti Eksekusi Tercatat
            </p>
            {telegramMsgId !== undefined && telegramMsgId !== null && (
              <p>
                Pesan Telegram terkirim (ID Pesan:{" "}
                <span className="font-mono font-semibold">{String(telegramMsgId)}</span>)
              </p>
            )}
            {publishedUrl && (
              <div className="flex items-center gap-2 flex-wrap">
                <span>Toko publik aktif:</span>
                <Link
                  href={publishedUrl}
                  target="_blank"
                  className="inline-flex items-center gap-1 font-semibold text-[#1b6e68] underline underline-offset-2"
                >
                  {publishedUrl}
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            )}
            {poNumber && (
              <p>
                Draf PO tersimpan dengan nomor:{" "}
                <span className="font-mono font-semibold">{poNumber}</span>
              </p>
            )}
            {insightRef && (
              <p>
                Referensi evaluasi tersimpan:{" "}
                <span className="font-mono font-semibold">{insightRef}</span>
              </p>
            )}
            {promoScheduleStatus && (
              <p>
                Status jadwal promosi diperbarui menjadi{" "}
                <span className="font-semibold">
                  {promoScheduleStatus === "published" ? "Tayang" : "Disetujui"}
                </span>
                .
              </p>
            )}
            {execNote && <p>{execNote}</p>}

            {/* Ready-to-copy share text for WhatsApp / Instagram drafts */}
            {shareText && (
              <div className="mt-2 rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#073642]">
                    Teks Siap Bagikan ({channelMeta?.shortLabel ?? "Promosi"})
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopyShareText(shareText)}
                      className="min-h-11 px-3.5 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] text-xs"
                    >
                      {copiedShare ? (
                        <>
                          <Check className="h-3.5 w-3.5 mr-1.5 text-[#596b00]" />
                          Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 mr-1.5" />
                          Salin Teks
                        </>
                      )}
                    </Button>
                    {safeWaMeUrl && (
                      <a
                        href={safeWaMeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-11 px-3.5 rounded-md bg-[#596b00] text-[#fdf6e3] hover:bg-[#596b00]/90 text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Buka di WhatsApp</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                <div className="rounded border border-[#dcd4be] bg-[#fdf6e3] p-2.5 text-xs text-[#073642] whitespace-pre-line leading-relaxed">
                  {shareText}
                </div>
                {visualBrief && (
                  <p className="text-xs text-[#586e75]">
                    <span className="font-semibold text-[#073642]">Arahan Visual: </span>
                    {visualBrief}
                  </p>
                )}
                {hashtagsList.length > 0 &&
                  !shareText.includes(hashtagsList[0]) && (
                    <p className="text-xs text-[#1b6e68] font-medium">
                      {hashtagsList.join(" ")}
                    </p>
                  )}
              </div>
            )}

            {!telegramMsgId &&
              !publishedUrl &&
              !poNumber &&
              !insightRef &&
              !shareText &&
              !execNote && (
                <p>Tindakan yang disetujui telah selesai dijalankan oleh sistem.</p>
              )}
          </div>
        )}

        {executionStatus === "failed" && (
          <div className="rounded-md border border-[#be2523]/30 bg-[#be2523]/10 p-3.5 text-xs text-[#073642] space-y-2.5">
            <div className="space-y-1">
              <p className="font-semibold text-[#be2523] inline-flex items-center gap-1.5">
                <XCircle className="h-4 w-4" />
                Eksekusi Gagal
              </p>
              <p>
                {execError ||
                  "Terjadi kendala saat menjalankan aksi ke layanan eksternal. Anda dapat mencoba menjalankan ulang dengan aman."}
              </p>
            </div>
            {status === "approved" && onRetry && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isRetrying}
                onClick={() => onRetry(approvalId)}
                className="min-h-11 px-4 rounded-md border-[#be2523]/40 bg-[#fdf6e3] text-[#be2523] hover:bg-[#be2523]/10"
              >
                {isRetrying ? (
                  <>
                    <Spinner size="sm" className="mr-2" />
                    Mencoba ulang...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2" />
                    Coba Jalankan Ulang
                  </>
                )}
              </Button>
            )}
          </div>
        )}
      </CardContent>

      {status === "pending" && (
        <CardFooter className="flex flex-col items-stretch gap-3 px-5 sm:px-6 pb-5 pt-2">
          {actionMode === "none" ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <Button
                className="min-h-11 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
                disabled={isSubmitting}
                onClick={() => onApprove(approvalId)}
              >
                {isSubmitting ? (
                  <>
                    <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                    Memproses...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4 mr-2" />
                    Setuju
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                disabled={isSubmitting || maxRevisionsReached}
                title={
                  maxRevisionsReached
                    ? "Batas maksimal 3 kali revisi tercapai. Tolak tanpa revisi jika ingin mulai ulang."
                    : undefined
                }
                onClick={() => {
                  setReason("");
                  setActionMode("revise");
                }}
              >
                <RefreshCw className="h-4 w-4 mr-2" />
                {maxRevisionsReached ? "Revisi Maks (3x)" : "Revisi"}
              </Button>
              <Button
                variant="outline"
                className="min-h-11 rounded-md border-[#be2523]/40 bg-[#fdf6e3] text-[#be2523] hover:bg-[#be2523]/10"
                disabled={isSubmitting}
                onClick={() => {
                  setReason("");
                  setActionMode("decline");
                }}
              >
                <X className="h-4 w-4 mr-2" />
                Tolak
              </Button>
            </div>
          ) : actionMode === "revise" ? (
            <div className="space-y-3">
              <p className="text-xs text-[#586e75]">
                Jelaskan penyesuaian yang diinginkan agar agen membuat versi revisi baru.
              </p>
              <Textarea
                placeholder="Catatan revisi..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
              />
              <div className="flex flex-wrap gap-2.5">
                <Button
                  className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
                  disabled={isSubmitting || !reason.trim()}
                  onClick={handleConfirmRevise}
                >
                  {isSubmitting ? (
                    <>
                      <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                      Mengirim...
                    </>
                  ) : (
                    "Kirim Catatan Revisi"
                  )}
                </Button>
                <Button
                  variant="ghost"
                  className="min-h-11 px-4 rounded-md"
                  disabled={isSubmitting}
                  onClick={() => {
                    setActionMode("none");
                    setReason("");
                  }}
                >
                  Batal
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[#586e75]">
                Usulan ini akan ditolak dan ditutup tanpa membuat revisi baru.
              </p>
              <Textarea
                placeholder="Alasan penolakan (opsional)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
              />
              <div className="flex flex-wrap gap-2.5">
                <Button
                  className="min-h-11 px-5 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90"
                  disabled={isSubmitting}
                  onClick={handleConfirmDecline}
                >
                  {isSubmitting ? (
                    <>
                      <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                      Menolak...
                    </>
                  ) : (
                    "Ya, Tolak Usulan"
                  )}
                </Button>
                <Button
                  variant="ghost"
                  className="min-h-11 px-4 rounded-md"
                  disabled={isSubmitting}
                  onClick={() => {
                    setActionMode("none");
                    setReason("");
                  }}
                >
                  Batal
                </Button>
              </div>
            </div>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
