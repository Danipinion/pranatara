"use client";

import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
import { ApprovalCard } from "@/components/shared/ApprovalCard";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tabs } from "@/components/ui/tabs";
import { apiFetch, type AgentApprovalItem } from "@/lib/api";

export default function AgenAIPage() {
  const { store, refreshWorkspace } = useDashboard();
  const [approvals, setApprovals] = useState<AgentApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [agentGoal, setAgentGoal] = useState("");
  const [runningAgent, setRunningAgent] = useState(false);
  const [decidingId, setDecidingId] = useState<number | null>(null);
  const [approvalTab, setApprovalTab] = useState("pending");

  const loadApprovals = useCallback(async () => {
    if (!store) {
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<AgentApprovalItem[]>("/api/v1/agent/approvals", {}, true);
      setApprovals(data);
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  const handleRunAgent = async (goalOverride?: string) => {
    const goal = (goalOverride ?? agentGoal).trim();
    if (goal.length < 3) {
      toast.error("Masukkan instruksi minimal 3 karakter.");
      return;
    }
    setRunningAgent(true);
    try {
      await apiFetch(
        "/api/v1/agent/run",
        {
          method: "POST",
          body: JSON.stringify({ goal }),
        },
        true
      );
      setAgentGoal("");
      setApprovalTab("pending");
      toast.success("Agen selesai menganalisis dan mengajukan usulan persetujuan.");
      await loadApprovals();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menjalankan agen AI.");
    } finally {
      setRunningAgent(false);
    }
  };

  const handleDecision = async (approvalId: number, decision: "approve" | "reject", reason?: string) => {
    setDecidingId(approvalId);
    try {
      await apiFetch(
        `/api/v1/agent/approvals/${approvalId}/decide`,
        {
          method: "POST",
          body: JSON.stringify({ decision, reason: reason || null }),
        },
        true
      );
      if (decision === "approve") {
        toast.success("Usulan disetujui dan langsung dieksekusi oleh agen.");
        await refreshWorkspace();
      } else {
        toast.info("Alasan penolakan dikirim. Agen telah menyiapkan revisi baru.");
      }
      await loadApprovals();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memproses keputusan.");
    } finally {
      setDecidingId(null);
    }
  };

  if (!store) {
    return (
      <Alert
        variant="info"
        title="Khusus Pemilik UMKM"
        description="Fitur asisten agen AI hanya tersedia untuk akun merchant."
      />
    );
  }

  const pendingApprovals = approvals.filter((a) => a.status === "pending");
  const historyApprovals = approvals.filter((a) => a.status !== "pending");
  const visibleApprovals = approvalTab === "pending" ? pendingApprovals : historyApprovals;

  return (
    <div className="space-y-8">
      <header className="space-y-1 border-b border-[#dcd4be] pb-6">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Asisten Agen AI</h1>
        <p className="text-sm text-[#586e75]">
          Beri tujuan operasional. Agen memecah tugas, memanggil data toko, lalu menunggu persetujuan Anda sebelum eksekusi.
        </p>
      </header>

      <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <Input
            value={agentGoal}
            onChange={(e) => setAgentGoal(e.target.value)}
            placeholder="Instruksi untuk agen..."
            className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be] flex-1"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleRunAgent();
              }
            }}
          />
          <Button
            type="button"
            disabled={runningAgent}
            onClick={() => handleRunAgent()}
            className="min-h-11 px-6 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90 shrink-0"
          >
            {runningAgent ? (
              <>
                <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                Menganalisis...
              </>
            ) : (
              <>
                <Send className="h-4 w-4 mr-2" />
                Jalankan Agen
              </>
            )}
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={runningAgent}
            onClick={() => handleRunAgent("Buatkan konfigurasi dan terbitkan toko web publik")}
            className="min-h-10 px-3.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] transition-colors"
          >
            + Terbitkan Toko Web
          </button>
          <button
            type="button"
            disabled={runningAgent}
            onClick={() =>
              handleRunAgent("Analisis stok produk dan buat promo untuk produk sepi ke Telegram")
            }
            className="min-h-10 px-3.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] transition-colors"
          >
            + Analisis Stok & Promo Telegram
          </button>
        </div>
      </section>

      <section className="space-y-5">
        <Tabs
          activeId={approvalTab}
          onChange={setApprovalTab}
          items={[
            { id: "pending", label: "Menunggu Persetujuan", count: pendingApprovals.length },
            { id: "history", label: "Riwayat Keputusan", count: historyApprovals.length },
          ]}
        />

        {loading ? (
          <div className="py-12 flex justify-center">
            <Spinner size="md" />
          </div>
        ) : visibleApprovals.length > 0 ? (
          <div className="space-y-4">
            {visibleApprovals.map((item) => (
              <ApprovalCard
                key={item.id}
                approvalId={item.id}
                status={item.status}
                isSubmitting={decidingId === item.id}
                proposal={{
                  action_type: item.action_type,
                  summary:
                    item.payload?.summary ||
                    `Usulan aksi ${item.action_type.replace("_", " ")}`,
                  reasoning: item.payload?.reasoning,
                  payload: item.payload?.payload,
                }}
                onApprove={(id) => handleDecision(id, "approve")}
                onReject={(id, reason) => handleDecision(id, "reject", reason)}
              />
            ))}
          </div>
        ) : (
          <Alert
            variant="info"
            title={
              approvalTab === "pending"
                ? "Belum ada usulan menunggu persetujuan"
                : "Belum ada riwayat keputusan agen"
            }
            description="Pilih salah satu aksi cepat di atas atau ketik instruksi agar agen mulai menganalisis data toko."
          />
        )}
      </section>
    </div>
  );
}
