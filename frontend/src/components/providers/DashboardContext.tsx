"use client";

import { createContext, useContext } from "react";
import type { StoreProfile, UserProfile } from "@/lib/api";

export interface DashboardContextValue {
  user: UserProfile;
  store: StoreProfile | null;
  refreshWorkspace: () => Promise<void>;
}

export const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboard(): DashboardContextValue {
  const ctx = useContext(DashboardContext);
  if (!ctx) {
    throw new Error("useDashboard harus dipanggil di dalam DashboardLayout.");
  }
  return ctx;
}
