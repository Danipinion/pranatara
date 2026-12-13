"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Bot,
  Laptop,
  LogOut,
  RefreshCw,
  Send,
  ShieldCheck,
  Store,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  clearTokens,
  type AuditActivityItem,
  type SessionItem,
} from "@/lib/api";

function formatDateTimeId(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return `${date.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} WIB`;
}

function maskIpAddress(ip: string): string {
  const trimmed = (ip || "").trim();
  if (!trimmed) return "Tidak diketahui";
  const ipv4Parts = trimmed.split(".");
  if (ipv4Parts.length === 4) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.${ipv4Parts[2]}.xxx`;
  }
  return trimmed;
}

type AuditCategory = "all" | "approval" | "settings" | "store" | "auth";

function classifyAuditEvent(eventType: string): {
  category: Exclude<AuditCategory, "all">;
  label: string;
  badgeStyle: string;
  Icon: typeof Activity;
} {
  const lower = (eventType || "").toLowerCase();
  if (
    lower.includes("approval") ||
    lower.includes("agent") ||
    lower.includes("execute") ||
    lower.includes("promo")
  ) {
    return {
      category: "approval",
      label: "Agen & Persetujuan",
      badgeStyle: "bg-[#1b6e68]/15 text-[#1b6e68] border-[#1b6e68]/30",
      Icon: Bot,
    };
  }
  if (
    lower.includes("telegram") ||
    lower.includes("integration") ||
    lower.includes("channel") ||
    lower.includes("profile") ||
    lower.includes("setting")
  ) {
    return {
      category: "settings",
      label: "Pengaturan & Kanal",
      badgeStyle: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
      Icon: Send,
    };
  }
  if (
    lower.includes("login") ||
    lower.includes("logout") ||
    lower.includes("session") ||
    lower.includes("auth")
  ) {
    return {
      category: "auth",
      label: "Keamanan & Sesi",
      badgeStyle: "bg-[#be2523]/10 text-[#be2523] border-[#be2523]/30",
      Icon: UserCheck,
    };
  }
  return {
    category: "store",
    label: "Toko & Katalog",
    badgeStyle: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
    Icon: Store,
  };
}

const AUDIT_FILTERS: Array<{ id: AuditCategory; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "approval", label: "Keputusan Agen" },
  { id: "settings", label: "Profil & Kanal" },
  { id: "store", label: "Toko & Katalog" },
  { id: "auth", label: "Login & Sesi" },
];

export function SecuritySettingsSection() {
  const router = useRouter();
  const { store } = useDashboard();

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  const [activities, setActivities] = useState<AuditActivityItem[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(true);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<AuditCategory>("all");

  const [revokeTarget, setRevokeTarget] = useState<SessionItem | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  const loadSessions = useCallback(async () => {
    setSessionsError(null);
    try {
      const data = await apiFetch<SessionItem[]>("/api/v1/auth/sessions", {}, true);
      setSessions(data);
    } catch (err) {
      setSessionsError(
        err instanceof Error ? err.message : "Gagal memuat daftar sesi aktif."
      );
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  const loadActivity = useCallback(async () => {
    if (!store) {
      setActivities([]);
      setActivityError(null);
      setLoadingActivity(false);
      return;
    }
    setActivityError(null);
    try {
      const data = await apiFetch<AuditActivityItem[]>(
        "/api/v1/activity?limit=25",
        {},
        true
      );
      setActivities(data);
    } catch (err) {
      setActivityError(
        err instanceof Error ? err.message : "Gagal memuat riwayat aktivitas keamanan."
      );
    } finally {
      setLoadingActivity(false);
    }
  }, [store]);

  useEffect(() => {
    loadSessions();
    loadActivity();
  }, [loadSessions, loadActivity]);

  const handleConfirmRevoke = async () => {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    try {
      await apiFetch(
        `/api/v1/auth/sessions/${revokeTarget.id}`,
        { method: "DELETE" },
        true
      );
      if (revokeTarget.is_current) {
        clearTokens();
        router.replace("/login");
        return;
      }
      setRevokeTarget(null);
      toast.success("Sesi perangkat berhasil diakhiri.");
      await loadSessions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengakhiri sesi.");
    } finally {
      setRevoking(false);
    }
  };

  const handleConfirmLogoutAll = async () => {
    if (loggingOutAll) return;
    setLoggingOutAll(true);
    try {
      await apiFetch("/api/v1/auth/logout-all", { method: "POST" }, true);
      clearTokens();
      toast.success("Semua perangkat berhasil keluar dari akun.");
      router.replace("/login");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal keluar dari semua sesi.");
      setLoggingOutAll(false);
    }
  };

  const filteredActivities =
    auditFilter === "all"
      ? activities
      : activities.filter(
          (item) => classifyAuditEvent(item.event_type).category === auditFilter
        );

  return (
    <div className="space-y-6">
      {/* Header Bagian Keamanan */}
      <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-[#073642]">
              Keamanan & Riwayat Audit
            </h2>
            <p className="text-xs sm:text-sm text-[#586e75]">
              Pantau perangkat yang sedang masuk ke akun Anda serta jejak perubahan penting pada toko.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setLogoutAllOpen(true)}
            className="min-h-11 px-4 rounded-md border-[#be2523]/40 bg-[#fdf6e3] text-[#be2523] hover:bg-[#be2523]/10 self-start sm:self-center shrink-0"
          >
            <LogOut className="h-4 w-4 mr-2" />
            Logout Semua Perangkat
          </Button>
        </div>

        <Alert
          variant="info"
          title="Auto-Logout Keamanan Aktif"
          description="Sesi otomatis berakhir jika tidak ada aktivitas selama 1 jam, dan diperpanjang otomatis selama Anda aktif menggunakan Pranatara."
        />
      </section>

      {/* Section 1: Active Sessions */}
      <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#dcd4be] pb-3">
          <div>
            <h3 className="text-base font-semibold text-[#073642]">
              Perangkat & Sesi Aktif
            </h3>
            <p className="text-xs text-[#586e75]">
              Akhiri sesi perangkat yang tidak Anda kenali segera.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setLoadingSessions(true);
              loadSessions();
            }}
            className="min-h-11 px-3.5 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] self-start sm:self-center"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${loadingSessions ? "animate-spin" : ""}`} />
            Muat Ulang
          </Button>
        </div>

        {loadingSessions ? (
          <div className="space-y-3 animate-pulse py-2">
            <div className="h-5 w-48 rounded bg-[#eee8d5]" />
            <div className="h-4 w-72 rounded bg-[#eee8d5]/80" />
          </div>
        ) : sessionsError ? (
          <div className="space-y-3">
            <Alert
              variant="error"
              title="Gagal Memuat Sesi Aktif"
              description={sessionsError}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLoadingSessions(true);
                loadSessions();
              }}
              className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Coba Lagi
            </Button>
          </div>
        ) : sessions.length === 0 ? (
          <Alert
            variant="info"
            title="Tidak ada sesi aktif tercatat"
            description="Daftar perangkat yang sedang login akan tampil di sini."
          />
        ) : (
          <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3]/60 divide-y divide-[#dcd4be]">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="h-10 w-10 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0">
                    <Laptop className="h-5 w-5 text-[#073642]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-[#073642] truncate max-w-lg">
                        {s.device_info || "Perangkat Browser"}
                      </p>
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
                      IP: {maskIpAddress(s.ip_address)} | Masuk:{" "}
                      {formatDateTimeId(s.login_at)} | Aktif terakhir:{" "}
                      {formatDateTimeId(s.last_active_at)}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRevokeTarget(s)}
                  className="min-h-11 px-4 rounded-md border-[#be2523]/30 bg-[#fefbf3] text-xs font-medium text-[#be2523] hover:bg-[#be2523]/10 self-start sm:self-center shrink-0"
                >
                  <ShieldCheck className="h-4 w-4 mr-1.5" />
                  Keluar Sesi
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Riwayat Aktivitas Keamanan & Audit (khusus pemilik usaha) */}
      {store && (
        <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#dcd4be] pb-3">
            <div>
              <h3 className="text-base font-semibold text-[#073642]">
                Riwayat Aktivitas Keamanan & Audit
              </h3>
              <p className="text-xs text-[#586e75]">
                Catatan aktivitas penting seperti perubahan profil, koneksi kanal Telegram, publikasi toko, dan keputusan persetujuan agen.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLoadingActivity(true);
                loadActivity();
              }}
              className="min-h-11 px-3.5 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] self-start sm:self-center"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loadingActivity ? "animate-spin" : ""}`} />
              Segarkan Audit
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            {AUDIT_FILTERS.map((filter) => {
              const active = auditFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setAuditFilter(filter.id)}
                  className={`min-h-11 px-3.5 rounded-md border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] ${
                    active
                      ? "border-[#b54012] bg-[#b54012] text-[#fdf6e3]"
                      : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>

          {loadingActivity ? (
            <div className="space-y-3 animate-pulse py-2">
              {[1, 2, 3].map((row) => (
                <div key={row} className="h-10 w-full rounded bg-[#eee8d5]/80" />
              ))}
            </div>
          ) : activityError ? (
            <div className="space-y-3">
              <Alert
                variant="error"
                title="Gagal Memuat Riwayat Aktivitas"
                description={activityError}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setLoadingActivity(true);
                  loadActivity();
                }}
                className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
              >
                <RefreshCw className="h-4 w-4 mr-2" />
                Coba Lagi
              </Button>
            </div>
          ) : filteredActivities.length === 0 ? (
            <Alert
              variant="info"
              title={
                auditFilter === "all"
                  ? "Belum ada catatan aktivitas audit"
                  : "Belum ada aktivitas pada kategori ini"
              }
              description={
                auditFilter === "all"
                  ? "Setiap keputusan persetujuan agen, perubahan pengaturan usaha, koneksi kanal, dan publikasi toko akan tercatat otomatis di sini."
                  : "Pilih kategori Semua untuk melihat seluruh catatan aktivitas toko Anda."
              }
            />
          ) : (
            <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3]/60 divide-y divide-[#dcd4be]">
              {filteredActivities.map((item) => {
                const meta = classifyAuditEvent(item.event_type);
                const Icon = meta.Icon;
                return (
                  <div
                    key={item.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="h-9 w-9 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0 text-[#073642] mt-0.5">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="outline"
                            className={`rounded-md px-2 py-0.5 text-[11px] ${meta.badgeStyle}`}
                          >
                            {meta.label}
                          </Badge>
                          {item.entity_type && (
                            <span className="text-[11px] text-[#586e75]">
                              {item.entity_type}
                              {item.entity_id ? ` #${item.entity_id}` : ""}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-medium text-[#073642] leading-snug">
                          {item.summary}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs text-[#586e75] shrink-0 sm:text-right">
                      {formatDateTimeId(item.created_at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Revoke Single Session Confirmation Dialog */}
      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open && !revoking) setRevokeTarget(null);
        }}
      >
        <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#073642]">
              Akhiri Sesi Perangkat Ini?
            </DialogTitle>
            <DialogDescription className="text-[#586e75]">
              {revokeTarget?.is_current
                ? "Anda memilih perangkat yang sedang digunakan sekarang. Anda akan langsung keluar dan perlu login ulang."
                : `Perangkat "${revokeTarget?.device_info || "Browser"}" akan langsung dikeluarkan dan perlu masuk kembali dengan OTP.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be]">
            <Button
              type="button"
              variant="outline"
              disabled={revoking}
              onClick={() => setRevokeTarget(null)}
              className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={revoking}
              onClick={handleConfirmRevoke}
              className="min-h-11 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90"
            >
              {revoking ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Mengakhiri...
                </>
              ) : (
                "Ya, Keluar Sesi"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Logout All Devices Confirmation Dialog */}
      <Dialog
        open={logoutAllOpen}
        onOpenChange={(open) => {
          if (!open && !loggingOutAll) setLogoutAllOpen(false);
        }}
      >
        <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#073642]">
              Logout dari Semua Perangkat?
            </DialogTitle>
            <DialogDescription className="text-[#586e75]">
              Seluruh sesi aktif pada semua ponsel dan komputer, termasuk perangkat ini, akan langsung diakhiri. Anda perlu masuk kembali untuk melanjutkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be]">
            <Button
              type="button"
              variant="outline"
              disabled={loggingOutAll}
              onClick={() => setLogoutAllOpen(false)}
              className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={loggingOutAll}
              onClick={handleConfirmLogoutAll}
              className="min-h-11 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90"
            >
              {loggingOutAll ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Mengeluarkan...
                </>
              ) : (
                "Ya, Logout Semua"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
