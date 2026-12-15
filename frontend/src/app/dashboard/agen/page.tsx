"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  MessageCircle,
  PackageSearch,
  RefreshCw,
  Send,
  Sparkles,
  Store,
  Tag,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
import { AiSetupBanner } from "@/components/shared/AiSetupBanner";
import { ApprovalCard } from "@/components/shared/ApprovalCard";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  apiFetch,
  type AgentApprovalItem,
  type AgentRunResponse,
  type PromoChannel,
} from "@/lib/api";

const MAX_GOAL_LENGTH = 400;

const PROMO_CHANNEL_OPTIONS: {
  value: PromoChannel;
  label: string;
  goalSuffix: string;
  Icon: typeof Send;
}[] = [
  {
    value: "telegram",
    label: "Telegram",
    goalSuffix: "untuk dikirim ke Telegram",
    Icon: Send,
  },
  {
    value: "whatsapp_draft",
    label: "Draf WhatsApp",
    goalSuffix: "sebagai draf pesan siap bagikan ke WhatsApp",
    Icon: MessageCircle,
  },
  {
    value: "instagram_draft",
    label: "Draf Instagram",
    goalSuffix: "sebagai draf caption dan ide visual untuk Instagram",
    Icon: Camera,
  },
];

const QUICK_ACTIONS = [
  {
    id: "restock",
    actionHint: "restock_po",
    label: "Analisis stok & rekomendasi restok",
    goal: "Analisis stok kritis dan stok menipis lalu buat rekomendasi restok produk",
    Icon: PackageSearch,
  },
  {
    id: "promo",
    actionHint: "promo_post",
    label: "Cari produk sepi & siapkan draf promo",
    goal: "Cari produk yang lambat laku dan siapkan draf promo diskon",
    Icon: Tag,
  },
  {
    id: "sales_insight",
    actionHint: "sales_insight",
    label: "Analisis tren penjualan & insight",
    goal: "Analisis tren penjualan 30 hari terakhir, produk terlaris, produk lambat laku, dan rekomendasi langkah operasional",
    Icon: TrendingUp,
  },
  {
    id: "storefront",
    actionHint: "publish_store",
    label: "Siapkan konfigurasi toko untuk ditinjau",
    goal: "Siapkan konfigurasi tampilan toko web untuk ditinjau sebelum dipublikasikan",
    Icon: Store,
  },
  {
    id: "po",
    actionHint: "po_draft",
    label: "Buat draf PO tanpa mengirim",
    goal: "Buat draf pesanan supplier (PO) untuk produk stok menipis tanpa mengirim ke supplier",
    Icon: ClipboardList,
  },
] as const;

const RUN_STEPS = [
  { key: "reading_data", label: "Membaca data toko, stok, dan riwayat transaksi" },
  { key: "planning", label: "Menganalisis prioritas operasional" },
  { key: "drafting", label: "Menyusun usulan konkret dan dampak" },
  { key: "waiting_approval", label: "Menyiapkan kartu persetujuan Anda" },
] as const;

const ACTION_FILTER_OPTIONS = [
  { value: "all", label: "Semua Jenis Aksi" },
  { value: "sales_insight", label: "Analisis Tren Penjualan" },
  { value: "promo_post", label: "Promosi & Diskon" },
  { value: "publish_store", label: "Publikasi Toko Web" },
  { value: "restock_po", label: "Rekomendasi Restok" },
  { value: "po_draft", label: "Draf PO Supplier" },
] as const;

interface DecideResponse {
  approval_id?: number;
  status?: string;
  execution_status?: string;
  execution_result?: Record<string, unknown> | null;
}

function makeIdempotencyKey(prefix: string, approvalId: number, version: number): string {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${approvalId}-v${version}-${randomPart}`;
}

export default function AgenAIPage() {
  const { store, aiConfigured, platformQuotaExhausted, aiStatus, refreshWorkspace } = useDashboard();
  const [approvals, setApprovals] = useState<AgentApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [agentGoal, setAgentGoal] = useState("");
  const [promoChannel, setPromoChannel] = useState<PromoChannel>("telegram");
  const [runningAgent, setRunningAgent] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [decidingId, setDecidingId] = useState<number | null>(null);
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [approvalTab, setApprovalTab] = useState("pending");
  const [actionFilter, setActionFilter] = useState("all");

  const submittingRef = useRef(false);

  const loadApprovals = useCallback(async () => {
    if (!store) {
      setLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const data = await apiFetch<AgentApprovalItem[]>("/api/v1/agent/approvals", {}, true);
      setApprovals(data);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Gagal memuat daftar usulan agen."
      );
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  useEffect(() => {
    if (!runningAgent) {
      setActiveStepIndex(0);
      return;
    }
    const timer = window.setInterval(() => {
      setActiveStepIndex((prev) =>
        prev < RUN_STEPS.length - 1 ? prev + 1 : prev
      );
    }, 1100);
    return () => window.clearInterval(timer);
  }, [runningAgent]);

  const handleRunAgent = async (
    goalOverride?: string,
    actionHint?: string,
    channelOverride?: PromoChannel
  ) => {
    if (!aiConfigured || platformQuotaExhausted) {
      toast.error(
        platformQuotaExhausted
          ? "Kuota uji coba AI platform hari ini sudah habis (10/10). Pasang AI pribadi atau tunggu reset pukul 00:00 WIB."
          : "Atur penyedia kecerdasan AI terlebih dahulu di Pengaturan Usaha."
      );
      return;
    }
    if (submittingRef.current || runningAgent) return;
    const goal = (goalOverride ?? agentGoal).trim();
    if (goal.length < 3) {
      toast.error("Masukkan tujuan minimal 3 karakter agar agen dapat memahami permintaan Anda.");
      return;
    }
    if (goal.length > MAX_GOAL_LENGTH) {
      toast.error(`Panjang instruksi maksimal ${MAX_GOAL_LENGTH} karakter.`);
      return;
    }

    const goalLower = goal.toLowerCase();
    const isPromoGoal =
      actionHint === "promo_post" ||
      (!actionHint &&
        (goalLower.includes("promo") ||
          goalLower.includes("diskon") ||
          goalLower.includes("whatsapp") ||
          goalLower.includes("instagram") ||
          goalLower.includes("telegram")));
    const effectiveChannel =
      channelOverride ?? (isPromoGoal ? promoChannel : undefined);

    submittingRef.current = true;
    setRunningAgent(true);
    setActiveStepIndex(0);

    try {
      const result = await apiFetch<AgentRunResponse>(
        "/api/v1/agent/run",
        {
          method: "POST",
          body: JSON.stringify({
            goal,
            ...(actionHint ? { action_hint: actionHint } : {}),
            ...(effectiveChannel ? { channel: effectiveChannel } : {}),
          }),
        },
        true
      );
      setAgentGoal("");
      setApprovalTab("pending");
      setActionFilter("all");
      toast.success(
        result.approval_id
          ? `Usulan #${result.approval_id} siap ditinjau dan menunggu persetujuan Anda.`
          : "Agen selesai menganalisis dan mengajukan usulan baru."
      );
      await Promise.all([loadApprovals(), refreshWorkspace()]);
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menjalankan agen AI.");
    } finally {
      submittingRef.current = false;
      setRunningAgent(false);
    }
  };

  const handleDecision = async (
    item: AgentApprovalItem,
    decision: "approve" | "revise" | "reject",
    reason?: string
  ) => {
    if (decision === "revise" && (!aiConfigured || platformQuotaExhausted)) {
      toast.error(
        platformQuotaExhausted
          ? "Kuota uji coba AI platform hari ini sudah habis (10/10)."
          : "Atur penyedia kecerdasan AI terlebih dahulu di Pengaturan Usaha."
      );
      return;
    }
    if (decidingId !== null) return;
    const version = item.proposal_version ?? 1;
    const idempotencyKey = makeIdempotencyKey(`decide-${decision}`, item.id, version);

    setDecidingId(item.id);
    try {
      const resp = await apiFetch<DecideResponse>(
        `/api/v1/agent/approvals/${item.id}/decide`,
        {
          method: "POST",
          body: JSON.stringify({
            decision,
            request_revision: decision === "revise",
            reason: reason || null,
            proposal_version: version,
            proposal_hash: item.proposal_hash ?? null,
            idempotency_key: idempotencyKey,
          }),
        },
        true
      );

      if (decision === "approve") {
        if (resp.execution_status === "failed") {
          toast.error(
            "Usulan disetujui, tetapi eksekusi mengalami kendala. Anda dapat menekan Coba Jalankan Ulang pada kartu usulan."
          );
        } else {
          toast.success("Usulan disetujui dan telah dijalankan oleh agen.");
        }
        await refreshWorkspace();
      } else if (decision === "revise") {
        toast.info("Catatan revisi dicatat. Agen telah menyusun usulan baru untuk Anda tinjau.");
        setApprovalTab("pending");
        await refreshWorkspace();
      } else {
        toast.success("Usulan ditolak dan ditutup tanpa revisi.");
        await refreshWorkspace();
      }
      await Promise.all([loadApprovals(), refreshWorkspace()]);
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memproses keputusan.");
      await loadApprovals();
    } finally {
      setDecidingId(null);
    }
  };

  const handleRetryExecution = async (approvalId: number) => {
    if (retryingId !== null) return;
    setRetryingId(approvalId);
    try {
      const resp = await apiFetch<DecideResponse>(
        `/api/v1/agent/approvals/${approvalId}/retry`,
        { method: "POST" },
        true
      );
      if (resp.execution_status === "executed") {
        toast.success("Eksekusi ulang berhasil diselesaikan.");
        await refreshWorkspace();
      } else if (resp.execution_status === "failed") {
        toast.error("Eksekusi ulang masih gagal. Periksa pengaturan kanal atau coba lagi nanti.");
      } else {
        toast.info("Permintaan eksekusi ulang sedang diproses.");
      }
      await Promise.all([loadApprovals(), refreshWorkspace()]);
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menjalankan ulang aksi.");
    } finally {
      setRetryingId(null);
    }
  };

  if (!store) {
    return (
      <Alert
        variant="info"
        title="Khusus Pemilik UMKM"
        description="Fitur asisten agen AI hanya tersedia untuk akun pemilik usaha."
      />
    );
  }

  const pendingApprovals = approvals.filter((a) => a.status === "pending");
  const historyApprovals = approvals.filter((a) => a.status !== "pending");
  const revisionApprovals = approvals.filter(
    (a) => Boolean(a.parent_approval_id) || (a.proposal_version ?? 1) > 1
  );

  const tabItems =
    approvalTab === "pending"
      ? pendingApprovals
      : approvalTab === "revisions"
        ? revisionApprovals
        : historyApprovals;

  const visibleApprovals =
    actionFilter === "all"
      ? tabItems
      : tabItems.filter((item) => {
          if (actionFilter === "restock_po") {
            return item.action_type === "restock_po" || item.action_type === "stock_restock";
          }
          return item.action_type === actionFilter;
        });

  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#dcd4be] pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#073642]">
            Asisten Agen AI
          </h1>
          <p className="text-sm text-[#586e75]">
            Sampaikan tujuan usaha dengan bahasa sehari-hari. Agen membaca data toko, menyusun rencana, dan selalu menunggu persetujuan Anda sebelum menjalankan perubahan.
          </p>
        </div>
        {aiConfigured && aiStatus?.mode === "platform" && (
          <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3.5 py-2 text-xs text-[#073642] shrink-0 self-start sm:self-center tabular-nums">
            <span className="text-[#586e75]">Kuota Platform Hari Ini: </span>
            <span className={platformQuotaExhausted ? "font-semibold text-[#be2523]" : "font-semibold text-[#1b6e68]"}>
              {aiStatus.platform_quota_remaining ?? 10}/{aiStatus.platform_quota_limit ?? 10}
            </span>
          </div>
        )}
      </header>

      {!aiConfigured ? (
        <AiSetupBanner variant="unconfigured" />
      ) : platformQuotaExhausted ? (
        <AiSetupBanner variant="quota_exhausted" />
      ) : null}

      {/* Goal Input & Quick Actions */}
      <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="agent-goal-input"
              className="text-sm font-semibold text-[#073642]"
            >
              Apa yang ingin dibantu hari ini?
            </label>
            <span
              className={`text-xs tabular-nums ${
                agentGoal.length > MAX_GOAL_LENGTH - 40
                  ? "text-[#b54012] font-medium"
                  : "text-[#586e75]"
              }`}
            >
              {agentGoal.length}/{MAX_GOAL_LENGTH} karakter
            </span>
          </div>

          <Textarea
            id="agent-goal-input"
            value={agentGoal}
            maxLength={MAX_GOAL_LENGTH}
            disabled={runningAgent || !aiConfigured || platformQuotaExhausted}
            onChange={(e) => setAgentGoal(e.target.value)}
            placeholder={
              !aiConfigured
                ? "Atur penyedia kecerdasan AI terlebih dahulu untuk memakai Agen AI..."
                : platformQuotaExhausted
                  ? "Kuota uji coba AI platform hari ini sudah habis (10/10)..."
                  : "Tulis tujuan operasional untuk toko Anda..."
            }
            rows={3}
            className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3 text-sm disabled:opacity-60"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                handleRunAgent();
              }
            }}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#586e75]">
              Tidak ada aksi yang berjalan otomatis tanpa tombol Setujui dari Anda.
            </p>
            <Button
              type="button"
              disabled={!aiConfigured || platformQuotaExhausted || runningAgent || agentGoal.trim().length < 3}
              onClick={() => handleRunAgent()}
              className="min-h-11 px-6 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90 shrink-0"
            >
              {runningAgent ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Menjalankan Agen...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Kirim ke Agen
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Step-by-step live process status while running */}
        {runningAgent && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-[#1b6e68]/30 bg-[#1b6e68]/10 p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[#1b6e68]">
              <Sparkles className="h-4 w-4 animate-pulse" />
              Proses Agen Sedang Berjalan
            </div>
            <ol className="grid gap-2 sm:grid-cols-2">
              {RUN_STEPS.map((step, idx) => {
                const done = idx < activeStepIndex;
                const current = idx === activeStepIndex;
                return (
                  <li
                    key={step.key}
                    className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-xs border ${
                      current
                        ? "border-[#1b6e68]/40 bg-[#fefbf3] text-[#073642] font-medium"
                        : done
                          ? "border-[#596b00]/30 bg-[#596b00]/10 text-[#596b00]"
                          : "border-[#dcd4be] bg-[#fdf6e3]/60 text-[#586e75]"
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#596b00]" />
                    ) : current ? (
                      <Spinner size="sm" className="shrink-0" />
                    ) : (
                      <span className="h-4 w-4 rounded-full border border-[#dcd4be] inline-flex items-center justify-center text-[10px] shrink-0">
                        {idx + 1}
                      </span>
                    )}
                    <span>{step.label}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {/* Kanal Target Promosi & 5 Aksi Cepat */}
        <div className="space-y-4 pt-2 border-t border-[#dcd4be]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-[#073642]">
                Kanal Target untuk Tujuan Promosi
              </p>
              <p className="text-[11px] text-[#586e75]">
                Dipakai saat menjalankan aksi cepat promo atau instruksi promosi.
              </p>
            </div>
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Pilih kanal target promosi"
            >
              {PROMO_CHANNEL_OPTIONS.map(({ value, label, Icon }) => {
                const active = promoChannel === value;
                return (
                  <button
                    key={value}
                    type="button"
                    disabled={runningAgent || !aiConfigured || platformQuotaExhausted}
                    onClick={() => setPromoChannel(value)}
                    className={`min-h-11 px-3 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] ${
                      active
                        ? "bg-[#073642] text-[#fdf6e3] border-[#073642]"
                        : "bg-[#fefbf3] text-[#073642] border-[#dcd4be] hover:bg-[#eee8d5]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
              Aksi Cepat Siap Pakai
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {QUICK_ACTIONS.map(({ id, actionHint, label, goal, Icon }) => {
                const isPromoAction = actionHint === "promo_post";
                const activeChannelOpt = PROMO_CHANNEL_OPTIONS.find(
                  (opt) => opt.value === promoChannel
                );
                const resolvedGoal =
                  isPromoAction && activeChannelOpt
                    ? `${goal} ${activeChannelOpt.goalSuffix}`
                    : goal;

                return (
                  <button
                    key={id}
                    type="button"
                    disabled={runningAgent || !aiConfigured || platformQuotaExhausted}
                    onClick={() =>
                      handleRunAgent(
                        resolvedGoal,
                        actionHint,
                        isPromoAction ? promoChannel : undefined
                      )
                    }
                    className="min-h-11 px-4 py-2.5 rounded-lg border border-[#dcd4be] bg-[#fdf6e3] text-left text-xs sm:text-sm font-medium text-[#073642] hover:bg-[#eee8d5] disabled:opacity-50 transition-colors flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
                  >
                    <span className="h-8 w-8 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0 text-[#b54012]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="leading-snug flex-1 min-w-0">
                      <span className="block">{label}</span>
                      {isPromoAction && activeChannelOpt && (
                        <span className="block text-[11px] font-normal text-[#586e75]">
                          Kanal: {activeChannelOpt.label}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Approvals List with Tabs & Filter */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <Tabs
            activeId={approvalTab}
            onChange={setApprovalTab}
            items={[
              { id: "pending", label: "Menunggu Persetujuan", count: pendingApprovals.length },
              { id: "history", label: "Riwayat", count: historyApprovals.length },
              { id: "revisions", label: "Revisi", count: revisionApprovals.length },
            ]}
          />

          <div className="flex items-center gap-2 shrink-0">
            <Select
              value={actionFilter}
              onValueChange={(value) => setActionFilter(value || "all")}
            >
              <SelectTrigger className="w-48 h-11 rounded-md bg-[#fefbf3] border-[#dcd4be] text-xs sm:text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                {ACTION_FILTER_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              onClick={() => loadApprovals()}
              disabled={loading}
              aria-label="Muat ulang daftar usulan"
              className="min-h-11 px-3 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-4">
            {[1, 2].map((skeleton) => (
              <div
                key={skeleton}
                className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-3 animate-pulse"
              >
                <div className="h-4 w-32 rounded bg-[#eee8d5]" />
                <div className="h-5 w-3/4 rounded bg-[#eee8d5]" />
                <div className="h-16 w-full rounded bg-[#eee8d5]/70" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="space-y-3">
            <Alert variant="error" title="Gagal Memuat Usulan Agen" description={loadError} />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLoading(true);
                loadApprovals();
              }}
              className="min-h-11 px-5 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Coba Lagi
            </Button>
          </div>
        ) : visibleApprovals.length > 0 ? (
          <div className="space-y-4">
            {visibleApprovals.map((item) => (
              <ApprovalCard
                key={item.id}
                approvalId={item.id}
                status={item.status}
                proposalVersion={item.proposal_version}
                parentApprovalId={item.parent_approval_id}
                executionStatus={item.execution_status}
                executionResult={item.execution_result}
                rejectionReason={item.rejection_reason}
                expiresAt={item.expires_at}
                createdAt={item.created_at}
                isSubmitting={decidingId === item.id}
                isRetrying={retryingId === item.id}
                proposal={{
                  action_type: item.action_type,
                  summary:
                    item.payload?.summary ||
                    (typeof item.payload?.title === "string" && item.payload.title) ||
                    `Usulan aksi ${item.action_type.replace(/_/g, " ")}`,
                  reasoning:
                    item.payload?.reasoning ||
                    (typeof item.payload?.reason === "string" ? item.payload.reason : undefined),
                  confidence_note: item.payload?.confidence_note,
                  impact_summary: item.payload?.impact_summary,
                  risk_note: item.payload?.risk_note,
                  data_basis:
                    typeof item.payload?.data_basis === "string" ||
                    (item.payload?.data_basis &&
                      typeof item.payload.data_basis === "object")
                      ? (item.payload.data_basis as string | Record<string, unknown>)
                      : undefined,
                  payload: item.payload?.payload ?? (item.payload as Record<string, unknown>),
                }}
                onApprove={() => handleDecision(item, "approve")}
                onReject={(_, reason) => handleDecision(item, "revise", reason)}
                onDecline={(_, reason) => handleDecision(item, "reject", reason)}
                onRetry={(id) => handleRetryExecution(id)}
              />
            ))}
          </div>
        ) : actionFilter !== "all" && tabItems.length > 0 ? (
          <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-[#073642]">
              Tidak ada usulan yang cocok dengan filter jenis aksi
            </p>
            <p className="text-xs text-[#586e75]">
              Ubah filter ke Semua Jenis Aksi untuk melihat seluruh daftar pada tab ini.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => setActionFilter("all")}
              className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
            >
              Tampilkan Semua Jenis Aksi
            </Button>
          </div>
        ) : (
          <Alert
            variant="info"
            title={
              approvalTab === "pending"
                ? "Belum ada usulan menunggu persetujuan"
                : approvalTab === "revisions"
                  ? "Belum ada riwayat revisi usulan"
                  : "Belum ada riwayat keputusan agen"
            }
            description={
              approvalTab === "revisions"
                ? "Jika Anda menolak sebuah usulan beserta alasannya, revisi baru dari agen akan tampil di sini."
                : "Pilih salah satu aksi cepat di atas atau tulis instruksi agar agen mulai menyiapkan usulan untuk toko Anda."
            }
          />
        )}
      </section>
    </div>
  );
}
