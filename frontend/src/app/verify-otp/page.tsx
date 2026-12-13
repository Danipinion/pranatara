"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Mail, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { AuthShell } from "@/components/shared/AuthShell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  saveTokens,
  type OTPChallengeResponse,
  type TokenResponse,
  type UserProfile,
} from "@/lib/api";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

function VerifyOTPContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState("");
  const [purpose, setPurpose] = useState<"register" | "login">("login");
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const paramEmail = searchParams.get("email");
    const paramPurpose = searchParams.get("purpose");
    const storedEmail =
      typeof window !== "undefined" ? sessionStorage.getItem("pranatara_otp_email") : null;
    const storedPurpose =
      typeof window !== "undefined" ? sessionStorage.getItem("pranatara_otp_purpose") : null;

    setEmail(paramEmail || storedEmail || "");
    const resolvedPurpose = paramPurpose || storedPurpose;
    setPurpose(resolvedPurpose === "register" ? "register" : "login");
    inputRefs.current[0]?.focus();
  }, [searchParams]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = "";
        return next;
      });
      return;
    }

    if (clean.length > 1) {
      const next = [...digits];
      for (let i = 0; i < OTP_LENGTH - index && i < clean.length; i++) {
        next[index + i] = clean[i];
      }
      setDigits(next);
      const focusIdx = Math.min(index + clean.length, OTP_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = clean;
      return next;
    });

    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    const next = Array(OTP_LENGTH).fill("");
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    const focusIdx = Math.min(pasted.length, OTP_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  const code = digits.join("");

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email) {
      setError("Email tujuan tidak ditemukan. Silakan ulangi proses masuk atau daftar.");
      return;
    }
    if (code.length !== OTP_LENGTH) {
      setError("Masukkan 6 digit kode OTP secara lengkap.");
      return;
    }

    setIsVerifying(true);
    try {
      const tokens = await apiFetch<TokenResponse>("/api/v1/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email, code }),
      });
      saveTokens(tokens);
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("pranatara_otp_email");
        sessionStorage.removeItem("pranatara_otp_purpose");
      }
      toast.success("Verifikasi berhasil.");

      try {
        const me = await apiFetch<UserProfile>("/api/v1/auth/me", {}, true);
        if (me.role === "merchant" && !me.has_store) {
          router.push("/onboarding");
        } else {
          router.push("/dashboard");
        }
      } catch {
        router.push("/dashboard");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kode OTP tidak valid.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleResend = async () => {
    if (!email || cooldown > 0 || isResending) return;
    setError(null);
    setIsResending(true);
    try {
      const res = await apiFetch<OTPChallengeResponse>("/api/v1/auth/resend-otp", {
        method: "POST",
        body: JSON.stringify({ email, purpose }),
      });
      setDigits(Array(OTP_LENGTH).fill(""));
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success(res.message);
      inputRefs.current[0]?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim ulang kode OTP.");
    } finally {
      setIsResending(false);
    }
  };

  return (
    <AuthShell
      title="Verifikasi Kode OTP"
      subtitle={
        email
          ? `Masukkan 6 digit kode yang kami kirim ke ${email}.`
          : "Masukkan 6 digit kode verifikasi yang dikirim ke email terdaftar Anda."
      }
      footer={
        <p>
          Salah memasukkan email?{" "}
          <Link
            href={purpose === "register" ? "/register" : "/login"}
            className="font-semibold text-[#b54012] hover:underline"
          >
            Kembali ke {purpose === "register" ? "halaman daftar" : "halaman masuk"}
          </Link>
        </p>
      }
    >
      {error && <Alert variant="error" title="Verifikasi Gagal" description={error} />}

      {email && (
        <div className="flex items-center gap-2.5 rounded-md border border-[#dcd4be] bg-[#eee8d5]/60 px-3.5 py-2.5 text-xs text-[#586e75]">
          <Mail className="h-4 w-4 text-[#1b6e68] shrink-0" />
          <span className="truncate">Kode dikirim ke {email} (berlaku 5 menit)</span>
        </div>
      )}

      <form onSubmit={handleVerify} className="space-y-6" noValidate>
        <div
          role="group"
          aria-label="Input 6 digit kode OTP"
          className="grid grid-cols-6 gap-2 sm:gap-3"
        >
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              maxLength={1}
              value={digit}
              placeholder="0"
              aria-label={`Digit OTP ke-${index + 1}`}
              onChange={(e) => handleChange(index, e.target.value)}
              onKeyDown={(e) => handleKeyDown(index, e)}
              onPaste={handlePaste}
              className="h-12 sm:h-14 w-full rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-center text-lg sm:text-xl font-semibold tabular-nums text-[#073642] placeholder:text-[#586e75]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] focus-visible:border-[#073642] transition-colors"
            />
          ))}
        </div>

        <Button
          type="submit"
          disabled={isVerifying || code.length !== OTP_LENGTH}
          className="w-full min-h-11 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90 font-medium"
        >
          {isVerifying ? (
            <>
              <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
              Memverifikasi...
            </>
          ) : (
            "Verifikasi Kode"
          )}
        </Button>

        <div className="flex items-center justify-between text-xs text-[#586e75] pt-1">
          <span>Tidak menerima email?</span>
          <button
            type="button"
            disabled={cooldown > 0 || isResending || !email}
            onClick={handleResend}
            className="min-h-10 px-2 inline-flex items-center gap-1.5 font-semibold text-[#b54012] disabled:text-[#586e75]/60 disabled:cursor-not-allowed hover:underline"
          >
            <RotateCw className={`h-3.5 w-3.5 ${isResending ? "animate-spin" : ""}`} />
            {cooldown > 0 ? `Kirim ulang (${cooldown}d)` : "Kirim ulang kode"}
          </button>
        </div>
      </form>
    </AuthShell>
  );
}

export default function VerifyOTPPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#fdf6e3] flex items-center justify-center">
          <Spinner size="lg" />
        </div>
      }
    >
      <VerifyOTPContent />
    </Suspense>
  );
}
