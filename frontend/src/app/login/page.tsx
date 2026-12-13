"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AuthShell, GoogleAuthSection } from "@/components/shared/AuthShell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  saveTokens,
  type OTPChallengeResponse,
  type TokenResponse,
  type UserProfile,
} from "@/lib/api";

const loginSchema = z.object({
  identifier: z.string().min(3, "Masukkan username atau email minimal 3 karakter."),
  password: z.string().min(1, "Password wajib diisi."),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const redirectAfterAuth = async () => {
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
  };

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const challenge = await apiFetch<OTPChallengeResponse>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify(values),
      });
      if (typeof window !== "undefined") {
        sessionStorage.setItem("pranatara_otp_email", challenge.email);
        sessionStorage.setItem("pranatara_otp_purpose", challenge.purpose);
      }
      toast.success(challenge.message);
      router.push(
        `/verify-otp?email=${encodeURIComponent(challenge.email)}&purpose=${challenge.purpose}`
      );
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Gagal masuk ke akun.");
    }
  };

  const handleGoogleCredential = async (credential: string) => {
    setServerError(null);
    setIsGoogleLoading(true);
    try {
      const tokens = await apiFetch<TokenResponse>("/api/v1/auth/google", {
        method: "POST",
        body: JSON.stringify({ credential }),
      });
      saveTokens(tokens);
      toast.success("Berhasil masuk dengan Google.");
      await redirectAfterAuth();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Gagal autentikasi Google.");
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const busy = isSubmitting || isGoogleLoading;

  return (
    <AuthShell
      title="Masuk ke Akun Anda"
      subtitle="Gunakan username atau email yang terdaftar untuk mengelola toko dan agen AI."
      footer={
        <p>
          Belum punya akun?{" "}
          <Link
            href="/register"
            className="font-semibold text-[#b54012] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] rounded"
          >
            Daftar sekarang
          </Link>
        </p>
      }
    >
      {serverError && <Alert variant="error" title="Gagal Masuk" description={serverError} />}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="identifier" className="text-sm font-medium text-[#073642]">
            Username atau Email
          </Label>
          <Input
            id="identifier"
            type="text"
            autoComplete="username"
            placeholder="username / email"
            aria-invalid={Boolean(errors.identifier)}
            className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            {...register("identifier")}
          />
          {errors.identifier && (
            <p className="text-xs font-medium text-[#be2523]">{errors.identifier.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="password" className="text-sm font-medium text-[#073642]">
            Password
          </Label>
          <div className="relative flex items-center">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••"
              aria-invalid={Boolean(errors.password)}
              className="h-11 rounded-md pr-12 bg-[#fdf6e3] border-[#dcd4be]"
              {...register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
              className="absolute right-1.5 h-9 w-9 inline-flex items-center justify-center rounded-md text-[#586e75] hover:text-[#073642] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && (
            <p className="text-xs font-medium text-[#be2523]">{errors.password.message}</p>
          )}
        </div>

        <Button
          type="submit"
          disabled={busy}
          className="w-full min-h-11 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90 font-medium"
        >
          {busy ? (
            <>
              <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
              Memproses...
            </>
          ) : (
            "Masuk"
          )}
        </Button>
      </form>

      <GoogleAuthSection
        label="Masuk dengan Google"
        onCredential={handleGoogleCredential}
        onError={(msg) => setServerError(msg)}
      />
    </AuthShell>
  );
}
