"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  ShoppingBag,
  Utensils,
} from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, getAccessToken, type UserProfile } from "@/lib/api";

interface RegionItem {
  id: string;
  name: string;
}

const REGION_ACRONYMS = new Set(["DKI", "DI", "NAD"]);

function formatRegionName(raw: string): string {
  return raw
    .split(" ")
    .map((word) => {
      const upper = word.toUpperCase();
      if (REGION_ACRONYMS.has(upper)) return upper;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

interface OnboardingState {
  name: string;
  sector: "kuliner" | "ritel" | "jasa";
  description: string;
  province: string;
  city: string;
  address: string;
  whatsapp_number: string;
  scale: "mikro" | "kecil" | "menengah";
  target_audience: string;
  promo_tone: "santai" | "profesional" | "promo_hemat";
}

const STEPS = [
  { id: 1, label: "USAHA" },
  { id: 2, label: "ALAMAT" },
  { id: 3, label: "AGEN AI" },
] as const;

const SECTORS = [
  {
    id: "kuliner" as const,
    label: "Kuliner",
    desc: "Warung, kafe, katering, makanan dan minuman.",
    icon: Utensils,
  },
  {
    id: "ritel" as const,
    label: "Ritel / Toko",
    desc: "Fashion, sembako, kerajinan, produk fisik.",
    icon: ShoppingBag,
  },
  {
    id: "jasa" as const,
    label: "Jasa Lokal",
    desc: "Laundry, bengkel, salon, reparasi, layanan.",
    icon: Briefcase,
  },
];

export default function OnboardingPage() {
  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [form, setForm] = useState<OnboardingState>({
    name: "",
    sector: "kuliner",
    description: "",
    province: "",
    city: "",
    address: "",
    whatsapp_number: "",
    scale: "mikro",
    target_audience: "",
    promo_tone: "santai",
  });

  const [provinces, setProvinces] = useState<RegionItem[]>([]);
  const [cities, setCities] = useState<RegionItem[]>([]);
  const [selectedProvinceId, setSelectedProvinceId] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    async function verifyUser() {
      const token = getAccessToken();
      if (!token) {
        router.replace("/login");
        return;
      }
      try {
        const me = await apiFetch<UserProfile>("/api/v1/auth/me", {}, true);
        if (!active) return;
        if (me.role !== "merchant" || me.has_store) {
          router.replace("/dashboard");
          return;
        }
        if (me.phone_number) {
          setForm((prev) => ({ ...prev, whatsapp_number: prev.whatsapp_number || me.phone_number || "" }));
        }
        setCheckingAuth(false);
      } catch {
        router.replace("/login");
      }
    }
    verifyUser();
    return () => {
      active = false;
    };
  }, [router]);

  // Fetch Indonesia provinces (open API, graceful fallback to text input if offline)
  useEffect(() => {
    fetch("https://www.emsifa.com/api-wilayah-indonesia/api/provinces.json")
      .then((res) => (res.ok ? res.json() : []))
      .then((data: RegionItem[]) => {
        if (Array.isArray(data)) {
          setProvinces(data.map((item) => ({ id: item.id, name: formatRegionName(item.name) })));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedProvinceId) {
      setCities([]);
      return;
    }
    fetch(`https://www.emsifa.com/api-wilayah-indonesia/api/regencies/${selectedProvinceId}.json`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data: RegionItem[]) => {
        if (Array.isArray(data)) {
          setCities(data.map((item) => ({ id: item.id, name: formatRegionName(item.name) })));
        }
      })
      .catch(() => setCities([]));
  }, [selectedProvinceId]);

  const updateField = <K extends keyof OnboardingState>(key: K, value: OnboardingState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validateStep = (targetStep: 1 | 2 | 3): boolean => {
    const errs: Record<string, string> = {};
    if (targetStep === 1) {
      if (form.name.trim().length < 2) {
        errs.name = "Nama usaha minimal 2 karakter.";
      }
    }
    if (targetStep === 2) {
      if (form.province.trim().length < 2) {
        errs.province = "Provinsi wajib diisi.";
      }
      if (form.city.trim().length < 2) {
        errs.city = "Kota atau kabupaten wajib diisi.";
      }
      if (form.address.trim().length < 5) {
        errs.address = "Alamat lengkap minimal 5 karakter.";
      }
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    setServerError(null);
    if (!validateStep(step)) return;
    if (step === 1) setStep(2);
    else if (step === 2) setStep(3);
  };

  const handleBack = () => {
    setServerError(null);
    if (step === 3) setStep(2);
    else if (step === 2) setStep(1);
  };

  const handleSubmit = async () => {
    setServerError(null);
    if (!validateStep(1)) {
      setStep(1);
      return;
    }
    if (!validateStep(2)) {
      setStep(2);
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch(
        "/api/v1/stores/onboarding",
        {
          method: "POST",
          body: JSON.stringify({
            name: form.name.trim(),
            sector: form.sector,
            description: form.description.trim() || null,
            province: form.province.trim(),
            city: form.city.trim(),
            address: form.address.trim(),
            whatsapp_number: form.whatsapp_number.trim() || null,
            scale: form.scale,
            target_audience: form.target_audience.trim() || null,
            promo_tone: form.promo_tone,
          }),
        },
        true
      );
      toast.success("Profil usaha berhasil disimpan.");
      router.push("/dashboard");
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Gagal menyimpan data onboarding.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fdf6e3] text-[#073642] py-10 px-5 sm:px-8">
      <div className="max-w-2xl mx-auto space-y-8">
        {/* Top Header */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-md bg-[#073642] text-[#fdf6e3] flex items-center justify-center font-bold text-base">
              P
            </span>
            <div>
              <p className="text-sm font-semibold leading-tight">Pranatara</p>
              <p className="text-xs text-[#586e75]">Pengaturan Awal Usaha</p>
            </div>
          </div>
          <span className="text-xs font-medium text-[#586e75] tabular-nums">
            Langkah {step} dari {STEPS.length}
          </span>
        </header>

        {/* Multi-Stage Circular Progress Stepper */}
        <nav aria-label="Tahapan onboarding" className="px-2 sm:px-6 pt-1 pb-2">
          <div className="relative flex items-start justify-between">
            {/* Background Connector Track */}
            <div
              aria-hidden="true"
              className="absolute top-5 left-5 right-5 h-1.5 rounded-full bg-[#dcd4be]"
            />
            {/* Active Progress Track */}
            <div
              aria-hidden="true"
              className="absolute top-5 left-5 h-1.5 rounded-full bg-[#596b00] transition-all duration-300"
              style={{
                width:
                  step === 1
                    ? "0%"
                    : step === 2
                      ? "calc(50% - 20px)"
                      : "calc(100% - 40px)",
              }}
            />

            {STEPS.map((item) => {
              const isDone = step > item.id;
              const isCurrent = step === item.id;
              return (
                <div key={item.id} className="relative z-10 flex flex-col items-center gap-2.5">
                  <span
                    className={`h-10 w-10 rounded-full flex items-center justify-center text-sm font-semibold tabular-nums transition-colors ${
                      isDone
                        ? "bg-[#596b00] text-[#fdf6e3]"
                        : isCurrent
                          ? "bg-[#073642] text-[#fdf6e3]"
                          : "bg-[#dcd4be] text-[#586e75]"
                    }`}
                  >
                    {isDone ? <Check className="h-5 w-5 stroke-[2.5]" /> : item.id}
                  </span>
                  <span
                    className={`text-xs font-semibold tracking-wider ${
                      isDone || isCurrent ? "text-[#073642]" : "text-[#586e75]"
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </nav>

        {/* Form Card */}
        <form
          onSubmit={(e) => e.preventDefault()}
          className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 sm:p-8 space-y-6"
          noValidate
        >
          {serverError && <Alert variant="error" title="Gagal Menyimpan" description={serverError} />}

          {/* STAGE 1: Identitas Usaha */}
          {step === 1 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight">Kenalkan Usaha Anda</h1>
                <p className="text-sm text-[#586e75]">
                  Informasi ini menjadi dasar pembuatan halaman toko web dan profil usaha Anda.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="store-name" className="text-sm font-medium">
                  Nama Usaha / Toko
                </Label>
                <Input
                  id="store-name"
                  value={form.name}
                  onChange={(e) => updateField("name", e.target.value)}
                  placeholder="Nama usaha"
                  aria-invalid={Boolean(fieldErrors.name)}
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
                {fieldErrors.name && (
                  <p className="text-xs font-medium text-[#be2523]">{fieldErrors.name}</p>
                )}
              </div>

              <div className="space-y-2.5">
                <Label className="text-sm font-medium">Pilih Sektor Usaha</Label>
                <div className="grid gap-3 sm:grid-cols-3">
                  {SECTORS.map((sec) => {
                    const Icon = sec.icon;
                    const active = form.sector === sec.id;
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => updateField("sector", sec.id)}
                        className={`text-left rounded-lg border p-4 space-y-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] ${
                          active
                            ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                            : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                        }`}
                      >
                        <Icon
                          className={`h-5 w-5 ${active ? "text-[#fdf6e3]" : "text-[#b54012]"}`}
                        />
                        <p className="text-sm font-semibold">{sec.label}</p>
                        <p
                          className={`text-xs leading-relaxed ${
                            active ? "text-[#eee8d5]/85" : "text-[#586e75]"
                          }`}
                        >
                          {sec.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="store-desc" className="text-sm font-medium">
                  Deskripsi Singkat <span className="text-xs font-normal text-[#586e75]">(Opsional)</span>
                </Label>
                <Textarea
                  id="store-desc"
                  rows={3}
                  value={form.description}
                  onChange={(e) => updateField("description", e.target.value)}
                  placeholder="Deskripsi singkat..."
                  className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
                />
              </div>
            </div>
          )}

          {/* STAGE 2: Alamat & Kontak */}
          {step === 2 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight">Alamat & Kontak Toko</h1>
                <p className="text-sm text-[#586e75]">
                  Digunakan pada halaman toko publik dan rujukan lokasi pengiriman pelanggan.
                </p>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-2 min-w-0">
                  <Label htmlFor="store-province" className="text-sm font-medium">
                    Provinsi
                  </Label>
                  {provinces.length > 0 ? (
                    <Select
                      value={form.province}
                      onValueChange={(provName) => {
                        const val = provName ?? "";
                        const found = provinces.find((p) => p.name === val);
                        setSelectedProvinceId(found?.id || "");
                        updateField("province", val);
                        updateField("city", "");
                      }}
                    >
                      <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                        <SelectValue placeholder="Pilih provinsi" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64 bg-[#fefbf3] border-[#dcd4be]">
                        {provinces.map((p) => (
                          <SelectItem key={p.id} value={p.name}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="store-province"
                      value={form.province}
                      onChange={(e) => updateField("province", e.target.value)}
                      placeholder="Provinsi"
                      aria-invalid={Boolean(fieldErrors.province)}
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                  )}
                  {fieldErrors.province && (
                    <p className="text-xs font-medium text-[#be2523]">{fieldErrors.province}</p>
                  )}
                </div>

                <div className="space-y-2 min-w-0">
                  <Label htmlFor="store-city" className="text-sm font-medium">
                    Kota / Kabupaten
                  </Label>
                  {provinces.length > 0 ? (
                    <Select
                      value={form.city}
                      disabled={!selectedProvinceId || cities.length === 0}
                      onValueChange={(val) => updateField("city", val ?? "")}
                    >
                      <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                        <SelectValue
                          placeholder={
                            selectedProvinceId ? "Pilih kota / kabupaten" : "Pilih provinsi dulu"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent className="max-h-64 bg-[#fefbf3] border-[#dcd4be]">
                        {cities.map((c) => (
                          <SelectItem key={c.id} value={c.name}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="store-city"
                      value={form.city}
                      onChange={(e) => updateField("city", e.target.value)}
                      placeholder="Kota / Kabupaten"
                      aria-invalid={Boolean(fieldErrors.city)}
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                  )}
                  {fieldErrors.city && (
                    <p className="text-xs font-medium text-[#be2523]">{fieldErrors.city}</p>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="store-address" className="text-sm font-medium">
                  Alamat Lengkap
                </Label>
                <Textarea
                  id="store-address"
                  rows={3}
                  value={form.address}
                  onChange={(e) => updateField("address", e.target.value)}
                  placeholder="Alamat lengkap..."
                  aria-invalid={Boolean(fieldErrors.address)}
                  className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
                />
                {fieldErrors.address && (
                  <p className="text-xs font-medium text-[#be2523]">{fieldErrors.address}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="store-wa" className="text-sm font-medium">
                  Nomor WhatsApp Toko <span className="text-xs font-normal text-[#586e75]">(Opsional)</span>
                </Label>
                <Input
                  id="store-wa"
                  type="tel"
                  value={form.whatsapp_number}
                  onChange={(e) => updateField("whatsapp_number", e.target.value)}
                  placeholder="08xxxxxxxxxx"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
            </div>
          )}

          {/* STAGE 3: Profil Agen AI */}
          {step === 3 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight">Sesuaikan Asisten Agen AI</h1>
                <p className="text-sm text-[#586e75]">
                  Preferensi ini membantu agen menyusun strategi promo dan gaya bahasa yang sesuai usaha Anda.
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">Skala Usaha</Label>
                <div className="grid grid-cols-3 gap-2 p-1 rounded-md border border-[#dcd4be] bg-[#fdf6e3]">
                  {(
                    [
                      { id: "mikro", label: "Mikro" },
                      { id: "kecil", label: "Kecil" },
                      { id: "menengah", label: "Menengah" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updateField("scale", item.id)}
                      className={`min-h-10 rounded text-sm font-medium transition-colors ${
                        form.scale === item.id
                          ? "bg-[#073642] text-[#fdf6e3]"
                          : "text-[#586e75] hover:text-[#073642]"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="store-audience" className="text-sm font-medium">
                  Target Pembeli Utama <span className="text-xs font-normal text-[#586e75]">(Opsional)</span>
                </Label>
                <Input
                  id="store-audience"
                  value={form.target_audience}
                  onChange={(e) => updateField("target_audience", e.target.value)}
                  placeholder="Target pembeli"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">Gaya Bahasa Promosi Agen</Label>
                <RadioGroup
                  name="promo-tone"
                  value={form.promo_tone}
                  onValueChange={(v) =>
                    updateField("promo_tone", v as OnboardingState["promo_tone"])
                  }
                  options={[
                    {
                      value: "santai",
                      label: "Santai dan Akrab",
                      description: "Cocok untuk media sosial, kafe, dan pelanggan muda.",
                    },
                    {
                      value: "profesional",
                      label: "Profesional dan Informatif",
                      description: "Cocok untuk ritel, jasa lokal, dan pelanggan bisnis.",
                    },
                    {
                      value: "promo_hemat",
                      label: "Fokus Diskon dan Hemat",
                      description: "Menonjolkan potongan harga dan penawaran terbatas.",
                    },
                  ]}
                />
              </div>

              {/* Compact Summary Box */}
              <div className="rounded-md border border-[#dcd4be] bg-[#eee8d5]/60 p-4 space-y-1.5 text-xs text-[#586e75]">
                <p className="font-semibold text-[#073642] text-sm">Ringkasan Profil Usaha</p>
                <p>
                  Usaha: <strong className="text-[#073642]">{form.name}</strong> ({form.sector}, skala {form.scale})
                </p>
                <p>
                  Lokasi: {form.city}, {form.province}
                </p>
              </div>
            </div>
          )}

          {/* Footer Navigation Buttons */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#dcd4be]">
            {step > 1 ? (
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={handleBack}
                className="min-h-11 px-5 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                Kembali
              </Button>
            ) : (
              <div />
            )}

            {step < 3 ? (
              <Button
                key="onboarding-next"
                type="button"
                onClick={handleNext}
                className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
              >
                Lanjut
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            ) : (
              <Button
                key="onboarding-submit"
                type="button"
                disabled={isSubmitting}
                onClick={handleSubmit}
                className="min-h-11 px-6 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90"
              >
                {isSubmitting ? (
                  <>
                    <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                    Menyimpan...
                  </>
                ) : (
                  "Selesai dan Mulai"
                )}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
