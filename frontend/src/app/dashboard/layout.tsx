"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DashboardContext } from "@/components/providers/DashboardContext";
import { AppShell } from "@/components/shared/AppShell";
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  clearTokens,
  getAccessToken,
  type StoreProfile,
  type UserProfile,
} from "@/lib/api";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [store, setStore] = useState<StoreProfile | null>(null);

  const refreshWorkspace = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    try {
      const me = await apiFetch<UserProfile>("/api/v1/auth/me", {}, true);
      if (me.role === "merchant" && !me.has_store) {
        router.replace("/onboarding");
        return;
      }
      setUser(me);

      if (me.role === "merchant") {
        const storeData = await apiFetch<StoreProfile>("/api/v1/stores/me", {}, true);
        setStore(storeData);
      }
      setLoading(false);
    } catch {
      clearTokens();
      router.replace("/login");
    }
  }, [router]);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <DashboardContext.Provider value={{ user, store, refreshWorkspace }}>
      <AppShell storeName={store?.name} storeSector={store?.sector} username={user.username}>
        {children}
      </AppShell>
    </DashboardContext.Provider>
  );
}
