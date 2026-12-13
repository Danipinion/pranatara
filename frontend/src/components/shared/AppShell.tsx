"use client";

import { useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bot,
  CalendarRange,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Settings,
  Store,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { DashboardContext } from "@/components/providers/DashboardContext";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  apiFetch,
  clearTokens,
  type AgentApprovalItem,
  type DashboardSummary,
} from "@/lib/api";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  storeName?: string;
  storeSector?: string;
  username?: string;
  storeStatus?: string;
  pendingApprovalsCount?: number;
}

const NAV_ITEMS = [
  { href: "/dashboard/ringkasan", label: "Ringkasan", mobileLabel: "Ringkas", icon: LayoutDashboard },
  { href: "/dashboard/produk", label: "Produk", mobileLabel: "Produk", icon: Package },
  { href: "/dashboard/transaksi", label: "Transaksi", mobileLabel: "Transaksi", icon: Receipt },
  { href: "/dashboard/toko", label: "Toko Web", mobileLabel: "Toko", icon: Store },
  { href: "/dashboard/agen", label: "Agen AI", mobileLabel: "Agen", icon: Bot },
  { href: "/dashboard/promosi", label: "Promosi", mobileLabel: "Promosi", icon: CalendarRange },
  { href: "/dashboard/pengaturan", label: "Pengaturan", mobileLabel: "Atur", icon: Settings },
];

const MOBILE_PRIMARY_HREFS = [
  "/dashboard/ringkasan",
  "/dashboard/produk",
  "/dashboard/transaksi",
  "/dashboard/agen",
];

const MOBILE_PRIMARY_ITEMS = NAV_ITEMS.filter((item) => MOBILE_PRIMARY_HREFS.includes(item.href));
const MOBILE_MORE_ITEMS = NAV_ITEMS.filter((item) => !MOBILE_PRIMARY_HREFS.includes(item.href));

function getStoreStatusBadge(status?: string, isPublished?: boolean) {
  const normalized = status || (isPublished ? "published" : "draft");
  if (normalized === "published" || isPublished) {
    return {
      label: "Aktif",
      className: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
    };
  }
  if (normalized === "ready_for_review") {
    return {
      label: "Perlu Ditinjau",
      className: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
    };
  }
  return {
    label: "Draf",
    className: "bg-[#eee8d5] text-[#586e75] border-[#dcd4be]",
  };
}

export function AppShell({
  children,
  storeName,
  storeSector,
  username,
  storeStatus: propStoreStatus,
  pendingApprovalsCount: propPendingCount,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const dashboardCtx = useContext(DashboardContext);
  const store = dashboardCtx?.store ?? null;

  const [pendingCount, setPendingCount] = useState<number>(propPendingCount ?? 0);
  const [liveStoreStatus, setLiveStoreStatus] = useState<string | undefined>(
    propStoreStatus ?? store?.storefront_status ?? (store?.is_published ? "published" : "draft")
  );
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem("pranatara_sidebar_collapsed");
    if (saved === "1") setSidebarCollapsed(true);
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("pranatara_sidebar_collapsed", next ? "1" : "0");
      }
      return next;
    });
  };

  const isMoreRouteActive = MOBILE_MORE_ITEMS.some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );

  useEffect(() => {
    setMobileMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMoreOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMoreOpen]);

  const loadShellStatus = useCallback(async () => {
    if (!store) return;
    try {
      const summary = await apiFetch<DashboardSummary>("/api/v1/dashboard/summary", {}, true);
      setPendingCount(summary.pending_approvals_count ?? 0);
      if (summary.store_status) {
        setLiveStoreStatus(summary.store_status);
      }
    } catch {
      try {
        const approvals = await apiFetch<AgentApprovalItem[]>(
          "/api/v1/agent/approvals?status=pending",
          {},
          true
        );
        setPendingCount(approvals.filter((a) => a.status === "pending").length);
      } catch {
        // Keep last known shell counts silently
      }
    }
  }, [store]);

  useEffect(() => {
    if (typeof propPendingCount === "number") {
      setPendingCount(propPendingCount);
    }
  }, [propPendingCount]);

  useEffect(() => {
    if (propStoreStatus) {
      setLiveStoreStatus(propStoreStatus);
    } else if (store) {
      setLiveStoreStatus(store.storefront_status || (store.is_published ? "published" : "draft"));
    }
  }, [propStoreStatus, store]);

  useEffect(() => {
    loadShellStatus();
  }, [loadShellStatus, pathname]);

  useEffect(() => {
    const onRefresh = () => {
      loadShellStatus();
    };
    window.addEventListener("pranatara:refresh-shell", onRefresh);
    return () => window.removeEventListener("pranatara:refresh-shell", onRefresh);
  }, [loadShellStatus]);

  const effectiveName = storeName || store?.name || username || "PR";
  const initials = effectiveName
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const statusBadge = getStoreStatusBadge(liveStoreStatus, store?.is_published);
  const avatarUrl = dashboardCtx?.user?.avatar_url ?? undefined;

  const handleLogout = async () => {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" }, true);
    } catch {
      // Clear tokens even if backend session already expired
    } finally {
      clearTokens();
      toast.success("Berhasil keluar dari akun.");
      router.replace("/login");
    }
  };

  return (
    <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex flex-col lg:flex-row">
      {/* Desktop Sidebar (fixed 100vh sticky with collapse toggle) */}
      <aside
        className={cn(
          "hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen border-r border-[#dcd4be] bg-[#fefbf3] shrink-0 transition-[width] duration-200",
          sidebarCollapsed ? "lg:w-[76px] p-3" : "lg:w-64 p-4"
        )}
      >
        {/* Top Header + Toggle */}
        <div className="space-y-3 shrink-0">
          <div
            className={cn(
              "flex items-center gap-2",
              sidebarCollapsed ? "flex-col justify-center" : "justify-between px-1"
            )}
          >
            <Link
              href="/dashboard/ringkasan"
              title="Pranatara"
              className="flex items-center gap-2.5 min-w-0"
            >
              <span className="h-9 w-9 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center font-bold text-base shrink-0">
                P
              </span>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <p className="text-base font-semibold tracking-tight leading-tight">Pranatara</p>
                  <p className="text-xs text-[#586e75] truncate">Workspace UMKM</p>
                </div>
              )}
            </Link>

            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
              title={sidebarCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
              className="h-9 w-9 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-[#586e75] hover:text-[#073642] hover:bg-[#eee8d5] inline-flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>

          {store && !sidebarCollapsed && (
            <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {store.logo_url && (
                  <img
                    src={store.logo_url}
                    alt={store.name}
                    className="h-7 w-7 rounded object-cover border border-[#dcd4be] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#073642] truncate">{store.name}</p>
                  <p className="text-[11px] text-[#586e75] truncate">Status toko web</p>
                </div>
              </div>
              <Badge
                variant="outline"
                className={cn("rounded-md text-[11px] px-2 py-0.5 shrink-0", statusBadge.className)}
              >
                {statusBadge.label}
              </Badge>
            </div>
          )}
        </div>

        {/* Scrollable Middle Navigation */}
        <nav
          aria-label="Menu utama"
          className="flex-1 overflow-y-auto py-4 flex flex-col gap-1 min-h-0"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const isAgent = item.href === "/dashboard/agen";
            return (
              <Link
                key={item.href}
                href={item.href}
                title={sidebarCollapsed ? item.label : undefined}
                className={cn(
                  "relative min-h-11 flex items-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
                  sidebarCollapsed ? "justify-center px-2" : "justify-between gap-3 px-3.5 py-2.5",
                  active
                    ? "bg-[#073642] text-[#fdf6e3]"
                    : "text-[#586e75] hover:bg-[#eee8d5] hover:text-[#073642]"
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {isAgent && pendingCount > 0 && (
                  <span
                    aria-label={`${pendingCount} usulan menunggu persetujuan`}
                    className={cn(
                      "inline-flex items-center justify-center rounded text-[11px] font-semibold tabular-nums bg-[#b54012] text-[#fdf6e3] shrink-0",
                      sidebarCollapsed
                        ? "absolute top-1.5 right-1.5 min-w-4 h-4 px-1 text-[10px]"
                        : "min-w-5 h-5 px-1.5"
                    )}
                  >
                    {pendingCount > 99 ? "99+" : pendingCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Pinned Bottom Profile & Logout (always visible in 100vh) */}
        <div className="space-y-2.5 pt-3 border-t border-[#dcd4be] shrink-0">
          <div
            className={cn(
              "flex items-center gap-3",
              sidebarCollapsed ? "justify-center" : "px-1.5"
            )}
          >
            <Avatar
              initials={initials}
              src={avatarUrl}
              alt={effectiveName}
              size="sm"
              tone="accent"
              status="online"
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{storeName || username || "Akun"}</p>
                <p className="text-xs text-[#586e75] capitalize truncate">
                  {storeSector ? `Sektor ${storeSector}` : "Merchant"}
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title={sidebarCollapsed ? "Keluar" : undefined}
            aria-label="Keluar dari akun"
            className={cn(
              "w-full min-h-11 flex items-center rounded-md text-sm font-medium text-[#be2523] hover:bg-[#be2523]/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#be2523]",
              sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-3.5"
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Keluar</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 border-b border-[#dcd4be] bg-[#fefbf3]/95 backdrop-blur px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-8 w-8 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center font-bold text-sm shrink-0">
            P
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold truncate">{storeName || "Pranatara"}</p>
              {store && (
                <Badge
                  variant="outline"
                  className={cn("rounded text-[10px] px-1.5 py-0 shrink-0", statusBadge.className)}
                >
                  {statusBadge.label}
                </Badge>
              )}
            </div>
            {storeSector && (
              <p className="text-[11px] text-[#586e75] capitalize truncate">Sektor {storeSector}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          aria-label="Keluar dari akun"
          className="min-h-11 px-3 rounded-md text-xs font-medium text-[#be2523] hover:bg-[#be2523]/10 inline-flex items-center gap-1.5 shrink-0"
        >
          <LogOut className="h-4 w-4" />
          <span>Keluar</span>
        </button>
      </header>

      {/* Main Content (wider workspace with tighter side margins) */}
      <main className="flex-1 min-w-0 pb-24 lg:pb-10 px-4 sm:px-5 lg:px-6 xl:px-8 py-5 lg:py-7 w-full">
        {children}
      </main>

      {/* Mobile More Menu Drawer */}
      {mobileMoreOpen && (
        <div className="lg:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Menu lainnya">
          <button
            type="button"
            aria-label="Tutup menu lainnya"
            onClick={() => setMobileMoreOpen(false)}
            className="fixed inset-0 bg-[#073642]/35 backdrop-blur-[1px]"
          />
          <div className="fixed bottom-16 inset-x-3 rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-3 shadow-lg z-50 space-y-2">
            <div className="flex items-center justify-between px-1 pb-1 border-b border-[#dcd4be]">
              <span className="text-xs font-semibold text-[#073642]">Menu Lainnya</span>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setMobileMoreOpen(false)}
                className="min-h-8 min-w-8 rounded-md text-[#586e75] hover:bg-[#eee8d5] inline-flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {MOBILE_MORE_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMoreOpen(false)}
                    className={cn(
                      "min-h-11 flex items-center gap-2.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
                      active
                        ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                        : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation (5 core tabs for zero overflow at 375px) */}
      <nav
        aria-label="Navigasi bawah"
        className="lg:hidden fixed bottom-0 inset-x-0 border-t border-[#dcd4be] bg-[#fefbf3]/95 backdrop-blur grid grid-cols-5 py-1 px-1 z-40"
      >
        {MOBILE_PRIMARY_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const isAgent = item.href === "/dashboard/agen";
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "relative min-h-11 flex flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium rounded-md overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
                active ? "text-[#b54012] bg-[#eee8d5]/70" : "text-[#586e75]"
              )}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon className="h-4 w-4 shrink-0" />
                {isAgent && pendingCount > 0 && (
                  <span
                    aria-label={`${pendingCount} usulan pending`}
                    className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded bg-[#b54012] text-[#fdf6e3] text-[9px] font-bold flex items-center justify-center tabular-nums"
                  >
                    {pendingCount > 9 ? "9+" : pendingCount}
                  </span>
                )}
              </span>
              <span className="truncate max-w-full leading-tight">{item.mobileLabel}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileMoreOpen((prev) => !prev)}
          aria-expanded={mobileMoreOpen}
          aria-label="Buka menu lainnya"
          className={cn(
            "relative min-h-11 flex flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium rounded-md overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
            mobileMoreOpen || isMoreRouteActive
              ? "text-[#b54012] bg-[#eee8d5]/70"
              : "text-[#586e75]"
          )}
        >
          <MoreHorizontal className="h-4 w-4 shrink-0" />
          <span className="truncate max-w-full leading-tight">Lainnya</span>
        </button>
      </nav>
    </div>
  );
}
