"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Bot,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Smartphone,
  Store,
  User,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

function formatDeviceDisplay(rawDeviceInfo: string | null | undefined): {
  label: string;
  isMobile: boolean;
} {
  const ua = (rawDeviceInfo || "").trim();
  if (!ua || ua === "Unknown Device") {
    return { label: "Perangkat Browser", isMobile: false };
  }

  const lower = ua.toLowerCase();
  const isMobileHint =
    lower.includes("iphone") || lower.includes("ipad") || lower.includes("android");

  if (
    !lower.includes("mozilla/") &&
    !lower.includes("applewebkit/") &&
    !lower.includes("gecko/")
  ) {
    return { label: ua, isMobile: isMobileHint };
  }

  let browser: string | null = null;
  if (lower.includes("edg/") || lower.includes("edge/")) browser = "Edge";
  else if (lower.includes("opr/") || lower.includes("opera")) browser = "Opera";
  else if (lower.includes("samsungbrowser")) browser = "Samsung Internet";
  else if (lower.includes("brave")) browser = "Brave";
  else if (lower.includes("vivaldi")) browser = "Vivaldi";
  else if (lower.includes("firefox/") || lower.includes("fxios/")) browser = "Firefox";
  else if (lower.includes("chrome/") || lower.includes("crios/")) browser = "Chrome";
  else if (lower.includes("safari/")) browser = "Safari";

  let osName: string | null = null;
  if (lower.includes("iphone")) osName = "iPhone";
  else if (lower.includes("ipad")) osName = "iPad";
  else if (lower.includes("android")) osName = "Android";
  else if (lower.includes("windows")) osName = "Windows";
  else if (lower.includes("macintosh") || lower.includes("mac os x")) osName = "macOS";
  else if (lower.includes("cros")) osName = "Chromebook";
  else if (lower.includes("linux")) osName = "Linux";

  const label =
    browser && osName
      ? `${browser} di ${osName}`
      : browser || (osName ? `Browser di ${osName}` : "Perangkat Browser");

  return { label, isMobile: isMobileHint };
}

function formatIpAddress(ip: string): string {
  const trimmed = (ip || "").trim();
  return trimmed || "Tidak diketahui";
}

type AuditCategory = "all" | "profile" | "approval" | "settings" | "store" | "auth";

function classifyAuditEvent(eventType: string): {
  category: Exclude<AuditCategory, "all">;
  label: string;
  badgeStyle: string;
  Icon: typeof Activity;
} {
  const lower = (eventType || "").toLowerCase();
  if (
    lower.startsWith("user.") ||
    lower.includes("avatar") ||
    lower.includes("user_profile")
  ) {
    return {
      category: "profile",
      label: "Profil Pengguna",
      badgeStyle: "bg-[#073642]/10 text-[#073642] border-[#073642]/25",
      Icon: User,
    };
  }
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
    lower === "store_updated" ||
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

function formatEntityLabel(entityType: string | null | undefined): string | null {
  if (!entityType) return null;
  const map: Record<string, string> = {
    user: "Akun Pengguna",
    session: "Sesi Perangkat",
    store: "Toko",
    product: "Produk",
    variant: "Varian",
    order: "Pesanan",
    promo: "Promosi",
    integration: "Kanal Promosi",
    agent_approval: "Usulan Agen",
  };
  return map[entityType.toLowerCase()] || null;
}

const AUDIT_FILTERS: Array<{ id: AuditCategory; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "profile", label: "Profil Pengguna" },
  { id: "approval", label: "Keputusan Agen" },
  { id: "settings", label: "Pengaturan & Kanal" },
  { id: "store", label: "Toko & Katalog" },
  { id: "auth", label: "Login & Sesi" },
];

const TIMEOUT_OPTIONS = [
  { value: "15", label: "15 menit tanpa aktivitas" },
  { value: "30", label: "30 menit tanpa aktivitas" },
  { value: "60", label: "1 jam tanpa aktivitas (Standar)" },
  { value: "240", label: "4 jam tanpa aktivitas" },
  { value: "1440", label: "24 jam tanpa aktivitas" },
];

export function SecuritySettingsSection() {
  const router = useRouter();
  const { user, store, refreshWorkspace } = useDashboard();

  // Password change state
  const hasPassword = user.has_password !== false;
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [logoutOtherSessions, setLogoutOtherSessions] = useState(true);
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Login & session timeout preferences
  const [requireLoginOtp, setRequireLoginOtp] = useState<boolean>(
    user.require_login_otp !== false
  );
  const [sessionTimeout, setSessionTimeout] = useState<string>(
    String(user.session_timeout_minutes ?? 60)
  );
  const [securityConfirmPw, setSecurityConfirmPw] = useState("");
  const [savingSecurityPrefs, setSavingSecurityPrefs] = useState(false);

  useEffect(() => {
    setRequireLoginOtp(user.require_login_otp !== false);
    setSessionTimeout(String(user.session_timeout_minutes ?? 60));
  }, [user.require_login_otp, user.session_timeout_minutes]);

  const securityDirty =
    requireLoginOtp !== (user.require_login_otp !== false) ||
    sessionTimeout !== String(user.session_timeout_minutes ?? 60);
  const disablingOtpNeedsPassword =
    hasPassword && user.require_login_otp !== false && !requireLoginOtp;

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  const [activities, setActivities] = useState<AuditActivityItem[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(true);
  const [loadingMoreActivity, setLoadingMoreActivity] = useState(false);
  const [hasMoreActivity, setHasMoreActivity] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<AuditCategory>("all");
  const activityReqSeq = useRef(0);
  const activitySentinelRef = useRef<HTMLDivElement | null>(null);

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

  const AUDIT_PAGE_SIZE = 10;

  const loadActivity = useCallback(
    async (category: AuditCategory = auditFilter, offset = 0, append = false) => {
      if (!store) {
        setActivities([]);
        setHasMoreActivity(false);
        setActivityError(null);
        setLoadingActivity(false);
        setLoadingMoreActivity(false);
        return;
      }

      const reqId = ++activityReqSeq.current;
      if (append) {
        setLoadingMoreActivity(true);
      } else {
        setLoadingActivity(true);
        setActivityError(null);
      }

      try {
        const params = new URLSearchParams({
          limit: String(AUDIT_PAGE_SIZE),
          offset: String(offset),
        });
        if (category !== "all") {
          params.set("category", category);
        }
        const data = await apiFetch<AuditActivityItem[]>(
          `/api/v1/activity?${params.toString()}`,
          {},
          true
        );
        if (reqId !== activityReqSeq.current) return;

        setHasMoreActivity(data.length === AUDIT_PAGE_SIZE);
        if (append) {
          setActivities((prev) => {
            const seen = new Set(prev.map((item) => item.id));
            const next = data.filter((item) => !seen.has(item.id));
            return [...prev, ...next];
          });
        } else {
          setActivities(data);
        }
      } catch (err) {
        if (reqId !== activityReqSeq.current) return;
        const message =
          err instanceof Error ? err.message : "Gagal memuat riwayat aktivitas keamanan.";
        if (append) {
          toast.error(message);
        } else {
          setActivityError(message);
        }
      } finally {
        if (reqId === activityReqSeq.current) {
          setLoadingActivity(false);
          setLoadingMoreActivity(false);
        }
      }
    },
    [store, auditFilter]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    loadActivity(auditFilter, 0, false);
  }, [auditFilter, loadActivity]);

  useEffect(() => {
    const sentinel = activitySentinelRef.current;
    if (!sentinel || !hasMoreActivity || loadingActivity || loadingMoreActivity || activityError) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadActivity(auditFilter, activities.length, true);
        }
      },
      { root: null, rootMargin: "160px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    hasMoreActivity,
    loadingActivity,
    loadingMoreActivity,
    activityError,
    auditFilter,
    activities.length,
    loadActivity,
  ]);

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

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasPassword && !currentPassword) {
      toast.error("Kata sandi saat ini wajib diisi.");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("Kata sandi baru minimal 8 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Konfirmasi kata sandi baru tidak cocok.");
      return;
    }

    setSavingPassword(true);
    try {
      const resp = await apiFetch<{ message: string; revoked_other_sessions: number }>(
        "/api/v1/auth/me/change-password",
        {
          method: "POST",
          body: JSON.stringify({
            current_password: hasPassword ? currentPassword : null,
            new_password: newPassword,
            confirm_password: confirmPassword,
            logout_other_sessions: logoutOtherSessions,
          }),
        },
        true
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await Promise.all([refreshWorkspace(), loadSessions(), loadActivity(auditFilter, 0, false)]);
      const extra =
        resp.revoked_other_sessions > 0
          ? ` ${resp.revoked_other_sessions} sesi perangkat lain ikut dikeluarkan.`
          : "";
      toast.success(`${resp.message}${extra}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memperbarui kata sandi.");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveSecurityPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disablingOtpNeedsPassword && !securityConfirmPw) {
      toast.error("Masukkan kata sandi saat ini untuk menonaktifkan verifikasi 2 langkah.");
      return;
    }

    setSavingSecurityPrefs(true);
    try {
      await apiFetch(
        "/api/v1/auth/me/security",
        {
          method: "PATCH",
          body: JSON.stringify({
            require_login_otp: requireLoginOtp,
            session_timeout_minutes: Number.parseInt(sessionTimeout, 10),
            current_password: disablingOtpNeedsPassword ? securityConfirmPw : null,
          }),
        },
        true
      );
      setSecurityConfirmPw("");
      await Promise.all([refreshWorkspace(), loadActivity(auditFilter, 0, false)]);
      toast.success("Preferensi keamanan akun berhasil disimpan.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal menyimpan preferensi keamanan."
      );
    } finally {
      setSavingSecurityPrefs(false);
    }
  };

  // Server returns activities filtered and ordered by newest first

  return (
    <div className="space-y-6">
      {/* Header Bagian Keamanan */}
      <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-[#073642]">
              Keamanan Akun & Riwayat Audit
            </h2>
            <p className="text-xs sm:text-sm text-[#586e75]">
              Kelola kata sandi, verifikasi masuk, batas waktu sesi, perangkat aktif, dan jejak aktivitas akun Anda.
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
      </section>

      {/* Section: Ganti / Buat Kata Sandi */}
      <form
        onSubmit={handleChangePassword}
        className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#dcd4be] pb-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-[#b54012]" />
            <div>
              <h3 className="text-base font-semibold text-[#073642]">
                {hasPassword ? "Ganti Kata Sandi" : "Buat Kata Sandi Akun"}
              </h3>
              <p className="text-xs text-[#586e75]">
                {hasPassword
                  ? "Gunakan kombinasi kata sandi minimal 8 karakter yang tidak dipakai di layanan lain."
                  : "Akun Anda terhubung via Google. Buat kata sandi agar bisa masuk juga menggunakan email dan kata sandi."}
              </p>
            </div>
          </div>
          <Badge
            variant="outline"
            className="rounded-md bg-[#eee8d5] text-[#586e75] border-[#dcd4be] text-xs self-start sm:self-center"
          >
            {user.password_changed_at
              ? `Diubah ${formatDateTimeId(user.password_changed_at)}`
              : hasPassword
                ? "Belum pernah diubah"
                : "Belum dibuat"}
          </Badge>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {hasPassword && (
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="sec-current-pw">Kata Sandi Saat Ini</Label>
              <div className="relative flex items-center">
                <Input
                  id="sec-current-pw"
                  type={showCurrentPw ? "text" : "password"}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be] pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  aria-label={showCurrentPw ? "Sembunyikan kata sandi saat ini" : "Lihat kata sandi saat ini"}
                  className="absolute right-1 h-9 w-9 inline-flex items-center justify-center rounded text-[#586e75] hover:text-[#073642]"
                >
                  {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="sec-new-pw">Kata Sandi Baru</Label>
            <div className="relative flex items-center">
              <Input
                id="sec-new-pw"
                type={showNewPw ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be] pr-11"
              />
              <button
                type="button"
                onClick={() => setShowNewPw((v) => !v)}
                aria-label={showNewPw ? "Sembunyikan kata sandi baru" : "Lihat kata sandi baru"}
                className="absolute right-1 h-9 w-9 inline-flex items-center justify-center rounded text-[#586e75] hover:text-[#073642]"
              >
                {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-xs text-[#586e75]">Minimal 8 karakter.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="sec-confirm-pw">Konfirmasi Kata Sandi Baru</Label>
            <Input
              id="sec-confirm-pw"
              type={showNewPw ? "text" : "password"}
              autoComplete="new-password"
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            />
          </div>
        </div>

        <Checkbox
          id="sec-logout-others"
          checked={logoutOtherSessions}
          onCheckedChange={setLogoutOtherSessions}
          label="Keluar dari semua perangkat lain setelah kata sandi diganti"
          description="Disarankan agar perangkat yang tidak lagi dipakai harus masuk ulang memakai kata sandi baru."
        />

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={
              savingPassword ||
              !newPassword ||
              !confirmPassword ||
              (hasPassword && !currentPassword)
            }
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
          >
            {savingPassword ? (
              <>
                <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                Menyimpan...
              </>
            ) : (
              <>
                <Lock className="h-4 w-4 mr-2" />
                {hasPassword ? "Simpan Kata Sandi Baru" : "Buat Kata Sandi"}
              </>
            )}
          </Button>
        </div>
      </form>

      {/* Section: Preferensi Keamanan Masuk & Sesi */}
      <form
        onSubmit={handleSaveSecurityPrefs}
        className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3">
          <Clock className="h-5 w-5 text-[#1b6e68]" />
          <div>
            <h3 className="text-base font-semibold text-[#073642]">
              Verifikasi Masuk & Batas Waktu Sesi
            </h3>
            <p className="text-xs text-[#586e75]">
              Atur lapisan verifikasi saat login dan kapan sesi akun otomatis keluar ketika tidak digunakan.
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <Checkbox
            id="sec-require-otp"
            checked={requireLoginOtp}
            onCheckedChange={setRequireLoginOtp}
            label="Wajibkan kode verifikasi 6 digit via email saat masuk"
            description="Setiap kali masuk dengan kata sandi, kode verifikasi dikirim ke email terdaftar untuk mencegah akses tanpa izin."
          />

          {disablingOtpNeedsPassword && (
            <div className="rounded-md border border-[#856400]/30 bg-[#856400]/10 p-4 space-y-2">
              <Label htmlFor="sec-confirm-disable-otp">
                Konfirmasi Kata Sandi Saat Ini
              </Label>
              <Input
                id="sec-confirm-disable-otp"
                type="password"
                autoComplete="current-password"
                value={securityConfirmPw}
                onChange={(e) => setSecurityConfirmPw(e.target.value)}
                placeholder="••••••••"
                className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be] sm:max-w-sm"
              />
              <p className="text-xs text-[#856400]">
                Diperlukan untuk memastikan pemilik akun sendiri yang menonaktifkan verifikasi 2 langkah.
              </p>
            </div>
          )}

          <div className="space-y-2 sm:max-w-sm">
            <Label>Batas Waktu Keluar Otomatis (Auto-Logout)</Label>
            <Select value={sessionTimeout} onValueChange={(v) => setSessionTimeout(v || "60")}>
              <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                <SelectValue>
                  {TIMEOUT_OPTIONS.find((opt) => opt.value === sessionTimeout)?.label ??
                    sessionTimeout}
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                {TIMEOUT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-[#586e75]">
              Jika akun tidak aktif melewati batas ini, sesi otomatis berakhir untuk keamanan data usaha.
            </p>
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={
              !securityDirty ||
              savingSecurityPrefs ||
              (disablingOtpNeedsPassword && !securityConfirmPw)
            }
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
          >
            {savingSecurityPrefs ? (
              <>
                <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                Menyimpan...
              </>
            ) : (
              <>
                <Save className="h-4 w-4 mr-2" />
                Simpan Preferensi Keamanan
              </>
            )}
          </Button>
        </div>
      </form>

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
            {sessions.map((s) => {
              const device = formatDeviceDisplay(s.device_info);
              const DeviceIcon = device.isMobile ? Smartphone : Laptop;
              return (
                <div
                  key={s.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="h-10 w-10 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0">
                      <DeviceIcon className="h-5 w-5 text-[#073642]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-[#073642] truncate max-w-lg">
                          {device.label}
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
                        IP: {formatIpAddress(s.ip_address)} | Masuk:{" "}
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
              );
            })}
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
                Catatan perubahan profil akun, pengaturan usaha, koneksi kanal, katalog toko, keputusan agen, serta riwayat login dan keluar sesi.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => loadActivity(auditFilter, 0, false)}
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
                onClick={() => loadActivity(auditFilter, 0, false)}
                className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
              >
                <RefreshCw className="h-4 w-4 mr-2" />
                Coba Lagi
              </Button>
            </div>
          ) : activities.length === 0 ? (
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
            <div className="space-y-3">
              <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3]/60 divide-y divide-[#dcd4be]">
                {activities.map((item) => {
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
                            {formatEntityLabel(item.entity_type) && (
                              <span className="text-[11px] text-[#586e75]">
                                {formatEntityLabel(item.entity_type)}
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

              <div ref={activitySentinelRef} className="pt-1 flex items-center justify-center">
                {loadingMoreActivity ? (
                  <div className="inline-flex items-center gap-2 text-xs text-[#586e75] py-2">
                    <Spinner size="sm" />
                    Memuat riwayat lainnya...
                  </div>
                ) : hasMoreActivity ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => loadActivity(auditFilter, activities.length, true)}
                    className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs text-[#073642] hover:bg-[#eee8d5]"
                  >
                    Muat 10 Riwayat Berikutnya
                  </Button>
                ) : (
                  <p className="text-xs text-[#586e75] py-1">
                    Semua riwayat pada kategori ini sudah ditampilkan ({activities.length} aktivitas).
                  </p>
                )}
              </div>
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
                : `Perangkat "${formatDeviceDisplay(revokeTarget?.device_info).label}" akan langsung dikeluarkan dan perlu masuk kembali.`}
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
