"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Mail, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { AuthShell } from "@/components/shared/AuthShell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  saveTokens,
  type OTPChallengeResponse,
  type OTPChallengeStatusResponse,
  type TokenResponse,
  type UserProfile,
} from "@/lib/api";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

function VerifyOTPContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const challengeKey = searchParams.get("key")?.trim() || "";

  const [checkingKey, setCheckingKey] = useState(true);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [maskedEmail, setMaskedEmail] = useState("");
  const [purpose, setPurpose] = useState<"register" | "login">("login");

  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const verifyingRef = useRef(false);

  const resetOtpInputs = (refocusFirst = false) => {
    setDigits(Array(OTP_LENGTH).fill(""));
    if (refocusFirst) {
      setTimeout(() => inputRefs.current[0]?.focus(), 30);
    }
  };

  const verifyOtpCode = async (otpCode: string) => {
    if (verifyingRef.current || !challengeKey) return;
    setSubmitError(null);

    if (otpCode.length !== OTP_LENGTH) {
      setSubmitError("Masukkan 6 digit kode OTP secara lengkap.");
      return;
    }

    verifyingRef.current = true;
    setIsVerifying(true);
    try {
      const tokens = await apiFetch<TokenResponse>("/api/v1/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({ challenge_id: challengeKey, code: otpCode }),
      });
      saveTokens(tokens);
      resetOtpInputs(false);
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
      setSubmitError(err instanceof Error ? err.message : "Kode OTP tidak valid.");
      resetOtpInputs(true);
    } finally {
      setIsVerifying(false);
      verifyingRef.current = false;
    }
  };

  useEffect(() => {
    let active = true;

    async function validateChallenge() {
      if (!challengeKey) {
        setChallengeError("Akses ditolak: parameter key verifikasi tidak ditemukan.");
        setCheckingKey(false);
        return;
      }

      setCheckingKey(true);
      setChallengeError(null);
      try {
        const res = await apiFetch<OTPChallengeStatusResponse>(
          `/api/v1/auth/otp-challenge/${encodeURIComponent(challengeKey)}`
        );
        if (!active) return;
        setMaskedEmail(res.masked_email);
        setPurpose(res.purpose);
        setCheckingKey(false);
        setTimeout(() => inputRefs.current[0]?.focus(), 50);
      } catch (err) {
        if (!active) return;
        setChallengeError(
          err instanceof Error
            ? err.message
            : "Sesi verifikasi OTP tidak valid atau sudah kedaluwarsa."
        );
        setCheckingKey(false);
      }
    }

    validateChallenge();
    return () => {
      active = false;
    };
  }, [challengeKey]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleChange = (index: number, raw: string) => {
    if (verifyingRef.current) return;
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
      const nextCode = next.join("");
      if (next.every((d) => d.length === 1)) {
        void verifyOtpCode(nextCode);
      } else {
        const focusIdx = Math.min(index + clean.length, OTP_LENGTH - 1);
        inputRefs.current[focusIdx]?.focus();
      }
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);

    if (next.every((d) => d.length === 1)) {
      void verifyOtpCode(next.join(""));
    } else if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (verifyingRef.current) return;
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
    if (verifyingRef.current) return;
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    const next = Array(OTP_LENGTH).fill("");
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    if (pasted.length === OTP_LENGTH) {
      void verifyOtpCode(next.join(""));
    } else {
      const focusIdx = Math.min(pasted.length, OTP_LENGTH - 1);
      inputRefs.current[focusIdx]?.focus();
    }
  };

  const code = digits.join("");

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    await verifyOtpCode(code);
  };

  const handleResend = async () => {
    if (!challengeKey || cooldown > 0 || isResending) return;
    setSubmitError(null);
    setIsResending(true);
    try {
      const res = await apiFetch<OTPChallengeResponse>("/api/v1/auth/resend-otp", {
        method: "POST",
        body: JSON.stringify({ challenge_id: challengeKey }),
      });
      setDigits(Array(OTP_LENGTH).fill(""));
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success(res.message);
      router.replace(`/verify-otp?key=${encodeURIComponent(res.challenge_id)}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Gagal mengirim ulang kode OTP.");
    } finally {
      setIsResending(false);
    }
  };

  if (checkingKey) {
    return (
      <AuthShell
        title="Memeriksa Sesi Verifikasi"
        subtitle="Sedang memvalidasi kunci verifikasi OTP Anda."
        footer={null}
      >
        <div className="py-10 flex flex-col items-center gap-3 text-sm text-[#586e75]">
          <Spinner size="lg" />
          <span>Memvalidasi sesi...</span>
        </div>
      </AuthShell>
    );
  }

  if (challengeError) {
    return (
      <AuthShell
        title="Akses Verifikasi Ditolak"
        subtitle="Halaman verifikasi OTP hanya dapat dibuka melalui alur masuk atau pendaftaran yang sah."
        footer={null}
      >
        <Alert variant="error" title="Sesi Tidak Valid" description={challengeError} />
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link
            href="/login"
            className="flex-1 min-h-11 rounded-md bg-[#073642] text-[#fdf6e3] text-sm font-medium inline-flex items-center justify-center hover:bg-[#073642]/90 transition-colors"
          >
            <Lock className="h-4 w-4 mr-2" />
            Ke Halaman Masuk
          </Link>
          <Link
            href="/register"
            className="flex-1 min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-[#073642] text-sm font-medium inline-flex items-center justify-center hover:bg-[#eee8d5] transition-colors"
          >
            Daftar Akun Baru
          </Link>
        </div>
      </AuthShell>
    );
  }

  const isFromRegister = purpose === "register";

  return (
    <AuthShell
      title={isFromRegister ? "Verifikasi Pendaftaran" : "Verifikasi Masuk Akun"}
      subtitle={
        isFromRegister
          ? `Masukkan 6 digit kode pendaftaran yang dikirim ke ${maskedEmail}.`
          : `Masukkan 6 digit kode keamanan masuk yang dikirim ke ${maskedEmail}.`
      }
      footer={
        isFromRegister ? (
          <p>
            Salah memasukkan email saat mendaftar?{" "}
            <Link href="/register" className="font-semibold text-[#b54012] hover:underline">
              Ubah email (kembali ke daftar)
            </Link>
          </p>
        ) : (
          <p>
            Salah memilih akun atau email?{" "}
            <Link href="/login" className="font-semibold text-[#b54012] hover:underline">
              Ganti akun (kembali ke masuk)
            </Link>
          </p>
        )
      }
    >
      {submitError && <Alert variant="error" title="Verifikasi Gagal" description={submitError} />}

      <div className="flex items-center gap-2.5 rounded-md border border-[#dcd4be] bg-[#eee8d5]/60 px-3.5 py-2.5 text-xs text-[#586e75]">
        <Mail className="h-4 w-4 text-[#1b6e68] shrink-0" />
        <span className="truncate">
          {isFromRegister ? "OTP Pendaftaran" : "OTP Login"} ke {maskedEmail}
        </span>
      </div>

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
              disabled={isVerifying}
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
            disabled={cooldown > 0 || isResending}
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
