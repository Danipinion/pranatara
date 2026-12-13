"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bot, LayoutDashboard, LogOut, Package, Settings, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { apiFetch, clearTokens } from "@/lib/api";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  storeName?: string;
  storeSector?: string;
  username?: string;
}

const NAV_ITEMS = [
  { href: "/dashboard/ringkasan", label: "Ringkasan", icon: LayoutDashboard },
  { href: "/dashboard/agen", label: "Agen AI", icon: Bot },
  { href: "/dashboard/produk", label: "Produk", icon: Package },
  { href: "/dashboard/keamanan", label: "Keamanan", icon: ShieldCheck },
  { href: "/dashboard/pengaturan", label: "Pengaturan", icon: Settings },
];

export function AppShell({ children, storeName, storeSector, username }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const initials = (storeName || username || "PR")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handleLogout = async () => {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" }, true);
    } catch {
      // clear tokens even if backend session already expired
    } finally {
      clearTokens();
      toast.success("Berhasil keluar dari akun.");
      router.replace("/login");
    }
  };

  return (
    <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:justify-between border-r border-[#dcd4be] bg-[#fefbf3] p-5 shrink-0">
        <div className="space-y-8">
          <Link href="/dashboard/ringkasan" className="flex items-center gap-3 px-2">
            <span className="h-9 w-9 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center font-bold text-base">
              P
            </span>
            <div className="min-w-0">
              <p className="text-base font-semibold tracking-tight leading-tight">Pranatara</p>
              <p className="text-xs text-[#586e75] truncate">Workspace UMKM</p>
            </div>
          </Link>

          <nav aria-label="Menu utama" className="flex flex-col gap-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "min-h-11 flex items-center gap-3 rounded-md px-3.5 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
                    active
                      ? "bg-[#073642] text-[#fdf6e3]"
                      : "text-[#586e75] hover:bg-[#eee8d5] hover:text-[#073642]"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 pt-4 border-t border-[#dcd4be]">
          <div className="flex items-center gap-3 px-2">
            <Avatar initials={initials} size="sm" tone="accent" status="online" />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{storeName || username || "Akun"}</p>
              <p className="text-xs text-[#586e75] capitalize truncate">
                {storeSector ? `Sektor ${storeSector}` : "Merchant"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-11 flex items-center gap-2.5 rounded-md px-3.5 text-sm font-medium text-[#be2523] hover:bg-[#be2523]/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#be2523]"
          >
            <LogOut className="h-4 w-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 border-b border-[#dcd4be] bg-[#fefbf3]/95 backdrop-blur px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-8 w-8 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center font-bold text-sm shrink-0">
            P
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{storeName || "Pranatara"}</p>
            {storeSector && (
              <p className="text-[11px] text-[#586e75] capitalize">Sektor {storeSector}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          aria-label="Keluar dari akun"
          className="min-h-10 px-3 rounded-md text-xs font-medium text-[#be2523] hover:bg-[#be2523]/10 inline-flex items-center gap-1.5"
        >
          <LogOut className="h-4 w-4" />
          <span>Keluar</span>
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-24 lg:pb-12 px-4 sm:px-6 lg:px-10 py-6 lg:py-10 max-w-6xl w-full mx-auto">
        {children}
      </main>

      {/* Mobile Bottom Navigation (PWA) */}
      <nav
        aria-label="Navigasi bawah"
        className="lg:hidden fixed bottom-0 inset-x-0 border-t border-[#dcd4be] bg-[#fefbf3]/95 backdrop-blur grid grid-cols-5 py-1.5 z-40"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "min-h-11 flex flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium rounded-md",
                active ? "text-[#b54012]" : "text-[#586e75]"
              )}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
