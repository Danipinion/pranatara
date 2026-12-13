"use client";

import { useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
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
import { apiFetch } from "@/lib/api";

export default function PengaturanPage() {
  const { store, refreshWorkspace } = useDashboard();
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: store?.name || "",
    sector: (store?.sector as "kuliner" | "ritel" | "jasa") || "kuliner",
    description: store?.description || "",
    province: store?.province || "",
    city: store?.city || "",
    address: store?.address || "",
    whatsapp_number: store?.whatsapp_number || "",
    scale: (store?.scale as "mikro" | "kecil" | "menengah") || "mikro",
    target_audience: store?.target_audience || "",
    promo_tone: (store?.promo_tone as "santai" | "profesional" | "promo_hemat") || "santai",
  });

  if (!store) {
    return (
      <Alert
        variant="info"
        title="Pengaturan Toko Tidak Tersedia"
        description="Halaman pengaturan usaha khusus untuk akun pemilik UMKM (merchant)."
      />
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(
        "/api/v1/stores/me",
        {
          method: "PATCH",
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
      await refreshWorkspace();
      toast.success("Pengaturan toko berhasil disimpan.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan pengaturan.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="space-y-1 border-b border-[#dcd4be] pb-6">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Pengaturan Usaha</h1>
        <p className="text-sm text-[#586e75]">
          Perbarui identitas toko, alamat, dan preferensi memori jangka panjang agen AI Anda.
        </p>
      </header>

      <form
        onSubmit={handleSave}
        className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 sm:p-8 space-y-6 max-w-3xl"
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="set-name">Nama Usaha</Label>
            <Input
              id="set-name"
              required
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Nama usaha"
              className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            />
          </div>

          <div className="space-y-2">
            <Label>Sektor Usaha</Label>
            <Select
              value={form.sector}
              onValueChange={(v) =>
                setForm((p) => ({ ...p, sector: (v as "kuliner" | "ritel" | "jasa") || "kuliner" }))
              }
            >
              <SelectTrigger className="w-full h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                <SelectItem value="kuliner">Kuliner</SelectItem>
                <SelectItem value="ritel">Ritel / Toko</SelectItem>
                <SelectItem value="jasa">Jasa Lokal</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="set-desc">Deskripsi Usaha</Label>
          <Textarea
            id="set-desc"
            rows={2}
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            placeholder="Deskripsi singkat..."
            className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="set-prov">Provinsi</Label>
            <Input
              id="set-prov"
              value={form.province}
              onChange={(e) => setForm((p) => ({ ...p, province: e.target.value }))}
              placeholder="Provinsi"
              className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="set-city">Kota / Kabupaten</Label>
            <Input
              id="set-city"
              value={form.city}
              onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
              placeholder="Kota / Kabupaten"
              className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="set-addr">Alamat Lengkap</Label>
          <Textarea
            id="set-addr"
            rows={2}
            value={form.address}
            onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
            placeholder="Alamat lengkap..."
            className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="set-wa">Nomor WhatsApp</Label>
            <Input
              id="set-wa"
              type="tel"
              value={form.whatsapp_number}
              onChange={(e) => setForm((p) => ({ ...p, whatsapp_number: e.target.value }))}
              placeholder="08xxxxxxxxxx"
              className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="set-aud">Target Pembeli</Label>
            <Input
              id="set-aud"
              value={form.target_audience}
              onChange={(e) => setForm((p) => ({ ...p, target_audience: e.target.value }))}
              placeholder="Target pembeli"
              className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
            />
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-[#dcd4be]">
          <Label>Gaya Bahasa Promosi Agen AI</Label>
          <RadioGroup
            name="settings-promo-tone"
            value={form.promo_tone}
            onValueChange={(v) =>
              setForm((p) => ({ ...p, promo_tone: v as "santai" | "profesional" | "promo_hemat" }))
            }
            options={[
              { value: "santai", label: "Santai dan Akrab" },
              { value: "profesional", label: "Profesional dan Informatif" },
              { value: "promo_hemat", label: "Fokus Diskon dan Hemat" },
            ]}
          />
        </div>

        <div className="pt-2">
          <Button
            type="submit"
            disabled={saving}
            className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
          >
            {saving ? (
              <>
                <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                Menyimpan...
              </>
            ) : (
              <>
                <Save className="h-4 w-4 mr-2" />
                Simpan Pengaturan
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
