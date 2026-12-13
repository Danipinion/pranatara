"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Laptop, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { apiFetch, clearTokens, type SessionItem } from "@/lib/api";

export default function KeamananPage() {
  const router = useRouter();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadSessions = useCallback(async () => {
    try {
      const data = await apiFetch<SessionItem[]>("/api/v1/auth/sessions", {}, true);
      setSessions(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleRevokeSession = async (sessionId: number, isCurrent: boolean) => {
    try {
      await apiFetch(`/api/v1/auth/sessions/${sessionId}`, { method: "DELETE" }, true);
      if (isCurrent) {
        clearTokens();
        router.replace("/login");
        return;
      }
      toast.success("Sesi perangkat berhasil di-logout.");
      await loadSessions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengakhiri sesi.");
    }
  };

  const handleLogoutAll = async () => {
    try {
      await apiFetch("/api/v1/auth/logout-all", { method: "POST" }, true);
      clearTokens();
      toast.success("Semua perangkat berhasil di-logout.");
      router.replace("/login");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal logout semua sesi.");
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#dcd4be] pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Keamanan & Sesi Aktif</h1>
          <p className="text-sm text-[#586e75]">
            Pantau perangkat yang sedang masuk ke akun Anda dan akhiri sesi kapan saja.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleLogoutAll}
          className="min-h-11 px-5 rounded-md border-[#be2523]/40 text-[#be2523] hover:bg-[#be2523]/10 self-start"
        >
          Logout Semua Perangkat
        </Button>
      </header>

      <Alert
        variant="info"
        title="Auto-Logout Keamanan Aktif"
        description="Sesi otomatis berakhir jika tidak ada aktivitas selama 1 jam, dan diperpanjang otomatis selama Anda aktif menggunakan Pranatara."
      />

      {loading ? (
        <div className="py-12 flex justify-center">
          <Spinner size="md" />
        </div>
      ) : (
        <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] divide-y divide-[#dcd4be]">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="h-10 w-10 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0">
                  <Laptop className="h-5 w-5 text-[#073642]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold truncate max-w-lg">{s.device_info}</p>
                    {s.is_current && (
                      <Badge
                        variant="outline"
                        className="rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 text-[11px]"
                      >
                        Perangkat Ini
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-[#586e75] mt-1">
                    IP: {s.ip_address} • Login: {new Date(s.login_at).toLocaleString("id-ID")} •
                    Aktif terakhir: {new Date(s.last_active_at).toLocaleString("id-ID")}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => handleRevokeSession(s.id, s.is_current)}
                className="min-h-10 px-4 rounded-md text-xs font-medium text-[#be2523] hover:bg-[#be2523]/10 self-start sm:self-center"
              >
                <ShieldCheck className="h-4 w-4 mr-1.5" />
                Keluar Sesi
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
