"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BellRing } from "lucide-react";
import { toast } from "sonner";
import { DashboardContext } from "@/components/providers/DashboardContext";
import { AppShell } from "@/components/shared/AppShell";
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
  enableAndSubscribeWebPush,
  getBrowserNotificationPermission,
  isWebPushSupported,
  syncExistingPushSubscription,
} from "@/lib/webPush";
import {
  AUTH_EXPIRED_EVENT,
  apiFetch,
  clearTokens,
  getAccessToken,
  getRefreshToken,
  type AiAgentIntegrationState,
  type IntegrationsState,
  type StoreProfile,
  type UserProfile,
} from "@/lib/api";

interface InactivityWatchdogProps {
  timeoutMinutes: number;
  onExpire: (reason?: string) => void;
}

function InactivityWatchdog({ timeoutMinutes, onExpire }: InactivityWatchdogProps) {
  const lastActivityRef = useRef<number>(Date.now());

  useEffect(() => {
    const timeoutMs = timeoutMinutes * 60 * 1000;
    lastActivityRef.current = Date.now();

    const markActive = () => {
      lastActivityRef.current = Date.now();
    };

    const checkIdle = () => {
      if (!getAccessToken() && !getRefreshToken()) {
        onExpire("Sesi Anda telah berakhir. Silakan masuk kembali.");
        return;
      }
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        onExpire(
          `Sesi Anda berakhir otomatis setelah ${timeoutMinutes} menit tanpa aktivitas. Silakan masuk kembali.`
        );
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart",
    ];
    activityEvents.forEach((evt) =>
      window.addEventListener(evt, markActive, { passive: true })
    );
    document.addEventListener("visibilitychange", checkIdle);
    const interval = window.setInterval(checkIdle, 15_000);

    return () => {
      activityEvents.forEach((evt) => window.removeEventListener(evt, markActive));
      document.removeEventListener("visibilitychange", checkIdle);
      window.clearInterval(interval);
    };
  }, [timeoutMinutes, onExpire]);

  return null;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [store, setStore] = useState<StoreProfile | null>(null);
  const [aiStatus, setAiStatus] = useState<AiAgentIntegrationState | null>(null);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [platformQuotaExhausted, setPlatformQuotaExhausted] = useState(false);
  const [pushPromptOpen, setPushPromptOpen] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const redirectingRef = useRef(false);

  const forceLogoutToLogin = useCallback(
    (reason?: string) => {
      if (redirectingRef.current) return;
      redirectingRef.current = true;
      clearTokens();
      setUser(null);
      setStore(null);
      setAiStatus(null);
      setAiConfigured(false);
      setPlatformQuotaExhausted(false);
      setLoading(true);
      if (reason) {
        toast.info(reason);
      }
      router.replace("/login");
    },
    [router]
  );

  const refreshWorkspace = useCallback(async () => {
    const token = getAccessToken();
    const refresh = getRefreshToken();
    if (!token && !refresh) {
      forceLogoutToLogin();
      return;
    }

    try {
      const me = await apiFetch<UserProfile>("/api/v1/auth/me", {}, true);
      if (me.role === "merchant" && !me.has_store) {
        router.replace("/onboarding");
        return;
      }
      redirectingRef.current = false;
      setUser(me);

      if (me.role === "merchant") {
        const [storeData, integrationsData] = await Promise.all([
          apiFetch<StoreProfile>("/api/v1/stores/me", {}, true),
          apiFetch<IntegrationsState>("/api/v1/integrations", {}, true).catch(() => null),
        ]);
        setStore(storeData);
        const nextAi = integrationsData?.ai ?? null;
        setAiStatus(nextAi);
        setAiConfigured(
          Boolean(
            nextAi &&
              (nextAi.platform_available || (nextAi.mode === "custom" && nextAi.provider))
          )
        );
        setPlatformQuotaExhausted(
          Boolean(
            nextAi &&
              nextAi.mode === "platform" &&
              nextAi.platform_available &&
              (nextAi.platform_quota_remaining ?? 10) <= 0
          )
        );
      }
      setLoading(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Sesi Anda telah berakhir. Silakan masuk kembali.";
      forceLogoutToLogin(msg);
    }
  }, [forceLogoutToLogin, router]);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  useEffect(() => {
    if (loading || !user || !isWebPushSupported()) return;
    const perm = getBrowserNotificationPermission();
    if (perm === "granted") {
      syncExistingPushSubscription();
      return;
    }
    if (perm === "default") {
      const dismissed =
        typeof window !== "undefined" &&
        window.sessionStorage.getItem("pranatara_push_prompt_dismissed") === "1";
      if (!dismissed) {
        setPushPromptOpen(true);
      }
    }
  }, [loading, user]);

  useEffect(() => {
    if (!loading && !getAccessToken() && !getRefreshToken()) {
      forceLogoutToLogin("Sesi Anda telah berakhir. Silakan masuk kembali.");
    }
  }, [pathname, loading, forceLogoutToLogin]);

  useEffect(() => {
    const handleAuthExpired = (event: Event) => {
      const custom = event as CustomEvent<{ reason?: string }>;
      forceLogoutToLogin(
        custom.detail?.reason || "Sesi Anda telah berakhir. Silakan masuk kembali."
      );
    };

    const handleStorage = (event: StorageEvent) => {
      if (
        (event.key === "pranatara_access_token" || event.key === null) &&
        !getAccessToken() &&
        !getRefreshToken()
      ) {
        forceLogoutToLogin("Sesi Anda telah keluar dari tab lain. Silakan masuk kembali.");
      }
    };

    window.addEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
      window.removeEventListener("storage", handleStorage);
    };
  }, [forceLogoutToLogin]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  const timeoutMinutes =
    typeof user.session_timeout_minutes === "number" && user.session_timeout_minutes > 0
      ? user.session_timeout_minutes
      : 60;

  return (
    <DashboardContext.Provider
      value={{
        user,
        store,
        aiConfigured,
        platformQuotaExhausted,
        aiStatus,
        refreshWorkspace,
      }}
    >
      <Suspense fallback={null}>
        <InactivityWatchdog
          timeoutMinutes={timeoutMinutes}
          onExpire={forceLogoutToLogin}
        />
      </Suspense>
      <AppShell storeName={store?.name} storeSector={store?.sector} username={user.username}>
        {children}
      </AppShell>

      <Dialog
        open={pushPromptOpen}
        onOpenChange={(open) => {
          if (!open && typeof window !== "undefined") {
            window.sessionStorage.setItem("pranatara_push_prompt_dismissed", "1");
          }
          setPushPromptOpen(open);
        }}
      >
        <DialogContent className="max-w-md border-[#dcd4be] bg-[#fefbf3] text-[#073642]">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <span className="h-9 w-9 rounded-lg bg-[#eee8d5] flex items-center justify-center text-[#b54012] shrink-0">
                <BellRing className="h-5 w-5" />
              </span>
              <DialogTitle className="text-base font-bold text-[#073642]">
                Aktifkan Notifikasi Toko
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs sm:text-sm text-[#586e75] pt-1 leading-relaxed">
              Izinkan notifikasi agar Anda langsung menerima pemberitahuan saat ada pesanan baru, pembayaran QRIS masuk, stok menipis, usulan agen AI, atau saat kuota AI platform habis.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={enablingPush}
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.sessionStorage.setItem("pranatara_push_prompt_dismissed", "1");
                }
                setPushPromptOpen(false);
              }}
              className="min-h-10 border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
            >
              Nanti Saja
            </Button>
            <Button
              type="button"
              disabled={enablingPush}
              onClick={async () => {
                setEnablingPush(true);
                try {
                  const res = await enableAndSubscribeWebPush();
                  if (res.ok) {
                    toast.success(res.message);
                    setPushPromptOpen(false);
                  } else {
                    toast.info(res.message);
                    if (res.permission !== "default") {
                      setPushPromptOpen(false);
                    }
                  }
                } catch (err) {
                  toast.error(
                    err instanceof Error ? err.message : "Gagal mengaktifkan notifikasi."
                  );
                } finally {
                  setEnablingPush(false);
                }
              }}
              className="min-h-10 bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
            >
              {enablingPush ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Mengaktifkan...
                </>
              ) : (
                "Izinkan Notifikasi"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardContext.Provider>
  );
}
