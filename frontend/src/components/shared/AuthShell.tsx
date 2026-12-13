"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GoogleLogin } from "@react-oauth/google";
import { CheckCircle2 } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { apiFetch, clearTokens, getAccessToken, type UserProfile } from "@/lib/api";

const GOOGLE_ENABLED = Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID);
const AUTH_PATHS = ["/login", "/register", "/verify-otp"];

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}

export function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;

    async function redirectIfAuthenticated() {
      const token = getAccessToken();
      if (!token) {
        if (active) setCheckingSession(false);
        return;
      }

      try {
        const me = await apiFetch<UserProfile>("/api/v1/auth/me", {}, true);
        if (!active) return;

        let canGoBack = false;
        if (typeof window !== "undefined" && window.history.length > 1 && document.referrer) {
          try {
            const refUrl = new URL(document.referrer);
            const isSameOrigin = refUrl.origin === window.location.origin;
            const isAuthPage = AUTH_PATHS.some((p) => refUrl.pathname.startsWith(p));
            canGoBack = isSameOrigin && !isAuthPage;
          } catch {
            canGoBack = false;
          }
        }

        if (canGoBack) {
          router.back();
        } else {
          const fallback = me.role === "merchant" && !me.has_store ? "/onboarding" : "/dashboard";
          router.replace(fallback);
        }
      } catch {
        clearTokens();
        if (active) setCheckingSession(false);
      }
    }

    redirectIfAuthenticated();
    return () => {
      active = false;
    };
  }, [router]);

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex flex-col lg:flex-row">
      {/* Left Brand Panel (Desktop) */}
      <aside className="hidden lg:flex lg:w-[44%] xl:w-[42%] bg-[#073642] text-[#fdf6e3] p-12 xl:p-16 flex-col justify-between">
        <Link href="/" className="inline-flex items-center gap-3 w-fit">
          <span className="h-10 w-10 rounded-md bg-[#b54012] text-[#fdf6e3] flex items-center justify-center font-bold text-lg">
            P
          </span>
          <span className="text-xl font-semibold tracking-tight">Pranatara</span>
        </Link>

        <div className="space-y-8 max-w-md">
          <div className="space-y-3">
            <h2 className="text-3xl font-semibold leading-tight">
              Kelola toko digital, stok, dan promosi tanpa kerumitan teknis.
            </h2>
            <p className="text-sm text-[#eee8d5]/85 leading-relaxed">
              Agen AI menyiapkan toko web, memantau stok, dan menyusun draf promosi. Anda tetap memegang kendali penuh lewat persetujuan satu klik.
            </p>
          </div>

          <ul className="space-y-3.5 text-sm text-[#fdf6e3]/90">
            <li className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#2aa198] shrink-0 mt-0.5" />
              <span>Generator toko web otomatis sesuai sektor usaha Anda.</span>
            </li>
            <li className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#2aa198] shrink-0 mt-0.5" />
              <span>Pemantauan stok menipis dan usulan promosi proaktif.</span>
            </li>
            <li className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#2aa198] shrink-0 mt-0.5" />
              <span>Setiap aksi kritis wajib melewati persetujuan pemilik (Human-in-the-Loop).</span>
            </li>
          </ul>
        </div>

        <p className="text-xs text-[#eee8d5]/70">
          Pranatara • Tech League 2026
        </p>
      </aside>

      {/* Right Form Panel */}
      <main className="flex-1 flex flex-col justify-center px-5 py-10 sm:px-8 lg:px-14">
        <div className="w-full max-w-md mx-auto space-y-8">
          {/* Mobile Brand Header */}
          <div className="lg:hidden flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center font-bold text-base">
              P
            </span>
            <span className="text-lg font-semibold tracking-tight">Pranatara</span>
          </div>

          <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 sm:p-8 space-y-6">
            <header className="space-y-1.5">
              <h1 className="text-2xl font-semibold tracking-tight text-[#073642]">{title}</h1>
              <p className="text-sm text-[#586e75] leading-relaxed">{subtitle}</p>
            </header>

            {children}
          </div>

          <div className="text-center text-sm text-[#586e75]">{footer}</div>
        </div>
      </main>
    </div>
  );
}

export function GoogleAuthSection({
  onCredential,
  onError,
  label = "Masuk dengan Google",
}: {
  onCredential: (credential: string) => void;
  onError: (msg: string) => void;
  label?: string;
}) {
  return (
    <div className="space-y-4">
      <div className="relative flex items-center">
        <div className="flex-1 border-t border-[#dcd4be]" />
        <span className="px-3 text-xs text-[#586e75] bg-[#fefbf3]">atau</span>
        <div className="flex-1 border-t border-[#dcd4be]" />
      </div>

      {GOOGLE_ENABLED ? (
        <div className="flex justify-center">
          <GoogleLogin
            onSuccess={(res) => {
              if (res.credential) {
                onCredential(res.credential);
              } else {
                onError("Token Google tidak diterima.");
              }
            }}
            onError={() => onError("Autentikasi Google dibatalkan atau gagal.")}
            shape="rectangular"
            size="large"
            width="360"
            text="continue_with"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() =>
            onError(
              "NEXT_PUBLIC_GOOGLE_CLIENT_ID belum diatur di .env untuk mengaktifkan login Google."
            )
          }
          className="w-full min-h-11 px-4 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-sm font-medium text-[#073642] hover:bg-[#eee8d5] transition-colors flex items-center justify-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.29A7.19 7.19 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"
            />
            <path
              fill="#EA4335"
              d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.94 6.72-4.94z"
            />
          </svg>
          <span>{label}</span>
        </button>
      )}
    </div>
  );
}
