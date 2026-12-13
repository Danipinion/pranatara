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
} from "@/lib/api";

const registerSchema = z
  .object({
    role: z.enum(["merchant", "customer"]),
    email: z.string().email("Format email tidak valid."),
    username: z
      .string()
      .min(3, "Username minimal 3 karakter.")
      .max(100, "Username terlalu panjang.")
      .regex(/^[a-zA-Z0-9_.-]+$/, "Username hanya boleh berisi huruf, angka, titik, atau underscore."),
    phone_number: z
      .string()
      .max(30, "Nomor HP maksimal 30 karakter.")
      .optional()
      .or(z.literal("")),
    password: z.string().min(8, "Password minimal 8 karakter."),
    confirm_password: z.string().min(8, "Konfirmasi password minimal 8 karakter."),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: "Konfirmasi password tidak cocok.",
    path: ["confirm_password"],
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      role: "merchant",
      phone_number: "",
    },
  });

  const selectedRole = watch("role");

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      const challenge = await apiFetch<OTPChallengeResponse>("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          phone_number: values.phone_number?.trim() || null,
        }),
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
      setServerError(err instanceof Error ? err.message : "Gagal membuat akun.");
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
      toast.success("Akun Google berhasil terhubung.");
      router.push("/onboarding");
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Gagal mendaftar dengan Google.");
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const busy = isSubmitting || isGoogleLoading;

  return (
    <AuthShell
      title="Buat Akun Baru"
      subtitle="Mulai digitalisasi usaha Anda. Alamat dan sektor UMKM dilengkapi pada langkah onboarding."
      footer={
        <p>
          Sudah punya akun?{" "}
          <Link
            href="/login"
            className="font-semibold text-[#b54012] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] rounded"
          >
            Masuk di sini
          </Link>
        </p>
      }
    >
      {serverError && <Alert variant="error" title="Pendaftaran Gagal" description={serverError} />}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {/* Role Switcher */}
        <div className="space-y-2">
          <Label className="text-sm font-medium text-[#073642]">Daftar Sebagai</Label>
          <div className="grid grid-cols-2 gap-2 p-1 rounded-md border border-[#dcd4be] bg-[#fdf6e3]">
            {[
              { id: "merchant" as const, label: "Pemilik UMKM" },
              { id: "customer" as const, label: "Pembeli" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setValue("role", item.id)}
                className={`min-h-10 rounded text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] ${
                  selectedRole === item.id
                    ? "bg-[#073642] text-[#fdf6e3]"
                    : "text-[#586e75] hover:text-[#073642]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="email" className="text-sm font-medium text-[#073642]">
            Email
          </Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="nama@email.com"
            aria-invalid={Boolean(errors.email)}
            className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            {...register("email")}
          />
          {errors.email && (
            <p className="text-xs font-medium text-[#be2523]">{errors.email.message}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="username" className="text-sm font-medium text-[#073642]">
              Username
            </Label>
            <Input
              id="username"
              type="text"
              autoComplete="username"
              placeholder="username"
              aria-invalid={Boolean(errors.username)}
              className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              {...register("username")}
            />
            {errors.username && (
              <p className="text-xs font-medium text-[#be2523]">{errors.username.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone_number" className="text-sm font-medium text-[#073642]">
              Nomor HP / WA <span className="text-xs font-normal text-[#586e75]">(Opsional)</span>
            </Label>
            <Input
              id="phone_number"
              type="tel"
              autoComplete="tel"
              placeholder="08xxxxxxxxxx"
              aria-invalid={Boolean(errors.phone_number)}
              className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              {...register("phone_number")}
            />
            {errors.phone_number && (
              <p className="text-xs font-medium text-[#be2523]">{errors.phone_number.message}</p>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reg-password" className="text-sm font-medium text-[#073642]">
            Password
          </Label>
          <div className="relative flex items-center">
            <Input
              id="reg-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="••••••••"
              aria-invalid={Boolean(errors.password)}
              className="h-11 rounded-md pr-12 bg-[#fdf6e3] border-[#dcd4be]"
              {...register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
              className="absolute right-1.5 h-9 w-9 inline-flex items-center justify-center rounded-md text-[#586e75] hover:text-[#073642]"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && (
            <p className="text-xs font-medium text-[#be2523]">{errors.password.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="confirm_password" className="text-sm font-medium text-[#073642]">
            Konfirmasi Password
          </Label>
          <Input
            id="confirm_password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="••••••••"
            aria-invalid={Boolean(errors.confirm_password)}
            className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            {...register("confirm_password")}
          />
          {errors.confirm_password && (
            <p className="text-xs font-medium text-[#be2523]">{errors.confirm_password.message}</p>
          )}
        </div>

        <Button
          type="submit"
          disabled={busy}
          className="w-full min-h-11 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90 font-medium mt-2"
        >
          {busy ? (
            <>
              <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
              Mendaftarkan Akun...
            </>
          ) : (
            "Daftar Akun"
          )}
        </Button>
      </form>

      <GoogleAuthSection
        label="Daftar dengan Google"
        onCredential={handleGoogleCredential}
        onError={(msg) => setServerError(msg)}
      />
    </AuthShell>
  );
}
