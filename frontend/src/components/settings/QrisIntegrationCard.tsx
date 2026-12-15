"use client";

import { useRef, useState } from "react";
import jsQR from "jsqr";
import {
  CheckCircle2,
  ImagePlus,
  QrCode,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  apiFetch,
  type DoitQrisIntegrationState,
  type PersonalQrisPreviewResult,
} from "@/lib/api";

interface QrisIntegrationCardProps {
  qris: DoitQrisIntegrationState | undefined;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onStoreUpdated: () => Promise<void>;
}

async function decodeQrFromImageFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gambar tidak dapat dibaca."));
      el.src = objectUrl;
    });

    const attemptSizes = [1200, 720];
    for (const maxDim of attemptSizes) {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const decoded = jsQR(imageData.data, w, h, {
        inversionAttempts: "attemptBoth",
      });
      if (decoded?.data?.trim()) {
        return decoded.data.trim();
      }
    }

    throw new Error(
      "Kode QR tidak terbaca dari gambar. Pastikan foto QRIS jelas dan tidak terpotong."
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function QrisIntegrationCard({
  qris,
  loading,
  onRefresh,
  onStoreUpdated,
}: QrisIntegrationCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [testingQris, setTestingQris] = useState(false);
  const [togglingQris, setTogglingQris] = useState(false);
  const [switchingMode, setSwitchingMode] = useState<"platform" | "personal" | null>(null);

  const [editingPersonal, setEditingPersonal] = useState(false);
  const [decodingImage, setDecodingImage] = useState(false);
  const [previewingPersonal, setPreviewingPersonal] = useState(false);
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [deletingPersonal, setDeletingPersonal] = useState(false);

  const [qrInput, setQrInput] = useState("");
  const [previewData, setPreviewData] = useState<PersonalQrisPreviewResult | null>(null);

  const handleTestQris = async () => {
    setTestingQris(true);
    try {
      const resp = await apiFetch<{ detail?: string }>(
        "/api/v1/integrations/qris/test",
        { method: "POST" },
        true
      );
      toast.success(resp.detail || "Koneksi pembayaran QRIS siap digunakan.");
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tes koneksi QRIS gagal.");
    } finally {
      setTestingQris(false);
    }
  };

  const handleToggleQris = async (nextEnabled: boolean) => {
    setTogglingQris(true);
    try {
      await apiFetch<DoitQrisIntegrationState>(
        "/api/v1/integrations/qris/toggle",
        {
          method: "POST",
          body: JSON.stringify({ enabled: nextEnabled }),
        },
        true
      );
      toast.success(
        nextEnabled
          ? "Pembayaran QRIS diaktifkan untuk toko web Anda."
          : "Pembayaran QRIS dinonaktifkan dari toko web Anda."
      );
      await onRefresh();
      await onStoreUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengubah status QRIS toko.");
    } finally {
      setTogglingQris(false);
    }
  };

  const handleSelectMode = async (mode: "platform" | "personal") => {
    setSwitchingMode(mode);
    try {
      await apiFetch<DoitQrisIntegrationState>(
        "/api/v1/integrations/qris/mode",
        {
          method: "POST",
          body: JSON.stringify({ mode }),
        },
        true
      );
      toast.success(
        mode === "personal"
          ? "Mode QRIS Pribadi (Cek Manual) dipilih untuk toko Anda."
          : "Mode QRIS Otomatis dipilih untuk toko Anda."
      );
      await onRefresh();
      await onStoreUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengubah mode QRIS.");
    } finally {
      setSwitchingMode(null);
    }
  };

  const runPreviewPayload = async (rawPayload: string) => {
    const clean = rawPayload.trim();
    if (!clean) {
      toast.error("Masukkan gambar QRIS atau tempel kode teks QRIS terlebih dahulu.");
      return;
    }
    setPreviewingPersonal(true);
    try {
      const data = await apiFetch<PersonalQrisPreviewResult>(
        "/api/v1/integrations/qris/personal/preview",
        {
          method: "POST",
          body: JSON.stringify({ qr_payload: clean }),
        },
        true
      );
      setPreviewData(data);
      toast.success(`QRIS terdeteksi atas nama ${data.merchant_name}.`);
    } catch (err) {
      setPreviewData(null);
      toast.error(err instanceof Error ? err.message : "Kode QRIS tidak valid.");
    } finally {
      setPreviewingPersonal(false);
    }
  };

  const handleUploadQrImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setDecodingImage(true);
    try {
      const decodedPayload = await decodeQrFromImageFile(file);
      setQrInput(decodedPayload);
      await runPreviewPayload(decodedPayload);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal membaca gambar QRIS.");
    } finally {
      setDecodingImage(false);
    }
  };

  const handleSavePersonalQris = async () => {
    const clean = qrInput.trim();
    if (!clean) {
      toast.error("Masukkan gambar atau kode QRIS pribadi terlebih dahulu.");
      return;
    }
    setSavingPersonal(true);
    try {
      await apiFetch<DoitQrisIntegrationState>(
        "/api/v1/integrations/qris/personal",
        {
          method: "POST",
          body: JSON.stringify({ qr_payload: clean }),
        },
        true
      );
      toast.success(
        "QRIS pribadi tersimpan! Sistem akan otomatis mengubahnya menjadi QRIS dinamis dengan nominal terkunci."
      );
      setEditingPersonal(false);
      setQrInput("");
      setPreviewData(null);
      await onRefresh();
      await onStoreUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan QRIS pribadi.");
    } finally {
      setSavingPersonal(false);
    }
  };

  const handleDeletePersonalQris = async () => {
    setDeletingPersonal(true);
    try {
      await apiFetch<DoitQrisIntegrationState>(
        "/api/v1/integrations/qris/personal",
        { method: "DELETE" },
        true
      );
      toast.success("Data QRIS pribadi berhasil dihapus.");
      setEditingPersonal(false);
      setQrInput("");
      setPreviewData(null);
      await onRefresh();
      await onStoreUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus QRIS pribadi.");
    } finally {
      setDeletingPersonal(false);
    }
  };

  const personal = qris?.personal_qris;
  const activeMode = qris?.mode ?? "platform";
  const canEnableAny = Boolean(qris?.connected || personal?.configured);

  const badgeInfo = (() => {
    if (!qris) return null;
    if (!canEnableAny) {
      return {
        label: "Belum Disiapkan",
        className: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
      };
    }
    if (!qris.enabled_for_store) {
      return {
        label: "Nonaktif di Toko",
        className: "bg-[#eee8d5] text-[#586e75] border-[#dcd4be]",
      };
    }
    if (activeMode === "personal") {
      return {
        label: "Aktif: QRIS Pribadi (Cek Manual)",
        className: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      };
    }
    return {
      label: qris.environment === "live" ? "Aktif: QRIS Otomatis" : "Aktif: QRIS Otomatis (Uji Coba)",
      className: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
    };
  })();

  const showPersonalEditor = editingPersonal || (!personal?.configured && !qris?.connected);

  return (
    <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#dcd4be] pb-3">
        <div className="flex items-center gap-2.5">
          <QrCode className="h-5 w-5 text-[#b54012]" />
          <div>
            <h2 className="text-base font-semibold text-[#073642]">
              Pembayaran QRIS Toko
            </h2>
            <p className="text-xs text-[#586e75]">
              Pilih memakai QRIS otomatis platform atau QRIS pribadi milik usaha Anda (diubah ke dinamis &amp; cek manual).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          {!loading && badgeInfo && (
            <Badge
              variant="outline"
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${badgeInfo.className}`}
            >
              {badgeInfo.label}
            </Badge>
          )}
          {!loading && qris && canEnableAny && (
            <Button
              type="button"
              size="sm"
              disabled={togglingQris}
              onClick={() => handleToggleQris(!qris.enabled_for_store)}
              className={`min-h-9 px-3.5 rounded-md text-xs ${
                qris.enabled_for_store
                  ? "border border-[#be2523]/40 bg-[#fefbf3] text-[#be2523] hover:bg-[#be2523]/10"
                  : "bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90"
              }`}
            >
              {togglingQris ? (
                <Spinner size="sm" />
              ) : qris.enabled_for_store ? (
                "Nonaktifkan QRIS"
              ) : (
                "Aktifkan QRIS"
              )}
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-4 flex items-center gap-3 text-sm text-[#586e75]">
          <Spinner size="sm" />
          Memuat pengaturan pembayaran QRIS...
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Option 1: Platform Automatic QRIS */}
          <div
            className={`rounded-lg border p-4 sm:p-5 flex flex-col justify-between gap-4 ${
              activeMode === "platform" && qris?.connected
                ? "border-[#596b00]/45 bg-[#596b00]/8"
                : "border-[#dcd4be] bg-[#fdf6e3]/70"
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-[#073642]">
                  1. QRIS Otomatis (Sistem Platform)
                </p>
                {activeMode === "platform" && qris?.connected && (
                  <Badge
                    variant="outline"
                    className="rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 text-[11px]"
                  >
                    Dipakai
                  </Badge>
                )}
              </div>
              <p className="text-xs text-[#586e75] leading-relaxed">
                Status pesanan otomatis berubah <strong>Lunas</strong> begitu pembeli membayar, tanpa perlu cek mutasi rekening satu per satu.
              </p>
            </div>

            {qris?.connected ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={testingQris}
                  onClick={handleTestQris}
                  className="min-h-10 px-3.5 rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs text-[#073642] hover:bg-[#eee8d5]"
                >
                  {testingQris ? (
                    <>
                      <Spinner size="sm" className="mr-2" />
                      Menguji...
                    </>
                  ) : (
                    <>
                      <QrCode className="h-3.5 w-3.5 mr-1.5" />
                      Tes Layanan
                    </>
                  )}
                </Button>

                {activeMode !== "platform" && (
                  <Button
                    type="button"
                    disabled={switchingMode !== null}
                    onClick={() => void handleSelectMode("platform")}
                    className="min-h-10 px-4 rounded-md bg-[#073642] text-xs text-[#fdf6e3] hover:bg-[#073642]/90"
                  >
                    {switchingMode === "platform" ? (
                      <Spinner size="sm" />
                    ) : (
                      "Pilih Mode Otomatis"
                    )}
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-[#856400] bg-[#856400]/10 rounded-md px-3 py-2">
                Layanan QRIS otomatis platform belum aktif. Anda dapat memakai QRIS Pribadi di samping.
              </p>
            )}
          </div>

          {/* Option 2: Personal UMKM Static -> Dynamic QRIS (Manual Verification) */}
          <div
            className={`rounded-lg border p-4 sm:p-5 flex flex-col justify-between gap-4 ${
              activeMode === "personal" && personal?.configured
                ? "border-[#596b00]/45 bg-[#596b00]/8"
                : "border-[#dcd4be] bg-[#fdf6e3]/70"
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-[#073642]">
                  2. QRIS Pribadi UMKM (Cek Manual)
                </p>
                {activeMode === "personal" && personal?.configured && (
                  <Badge
                    variant="outline"
                    className="rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 text-[11px]"
                  >
                    Dipakai
                  </Badge>
                )}
              </div>
              <p className="text-xs text-[#586e75] leading-relaxed">
                Unggah gambar QRIS statis milik toko Anda. Sistem mengekstrak data merchant dan mengubahnya menjadi <strong>QRIS dinamis yang mengunci harga tagihan</strong>. Anda cek dana masuk lalu tandai lunas secara manual.
              </p>
            </div>

            {personal?.configured && !editingPersonal ? (
              <div className="space-y-3">
                <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#586e75]">Nama Merchant QRIS</span>
                    <span className="font-semibold text-[#073642] text-right">
                      {personal.merchant_name || "-"}
                    </span>
                  </div>
                  {personal.merchant_city && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#586e75]">Kota</span>
                      <span className="text-[#073642]">{personal.merchant_city}</span>
                    </div>
                  )}
                  {personal.nmid && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#586e75]">NMID</span>
                      <span className="font-mono text-[#073642]">{personal.nmid}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#586e75]">Konversi Tagihan</span>
                    <span className="inline-flex items-center gap-1 font-medium text-[#596b00]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Dinamis &amp; Kunci Nominal Otomatis
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeMode !== "personal" && (
                    <Button
                      type="button"
                      disabled={switchingMode !== null}
                      onClick={() => void handleSelectMode("personal")}
                      className="min-h-10 px-4 rounded-md bg-[#073642] text-xs text-[#fdf6e3] hover:bg-[#073642]/90"
                    >
                      {switchingMode === "personal" ? (
                        <Spinner size="sm" />
                      ) : (
                        "Pilih QRIS Pribadi"
                      )}
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditingPersonal(true)}
                    className="min-h-10 px-3.5 rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs text-[#073642] hover:bg-[#eee8d5]"
                  >
                    Ganti Gambar QRIS
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    disabled={deletingPersonal}
                    onClick={() => void handleDeletePersonalQris()}
                    className="min-h-10 px-3 rounded-md border-[#be2523]/40 bg-[#fefbf3] text-xs text-[#be2523] hover:bg-[#be2523]/10"
                  >
                    {deletingPersonal ? <Spinner size="sm" /> : <Trash2 className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            ) : !showPersonalEditor ? (
              <div className="pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingPersonal(true)}
                  className="min-h-10 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs text-[#073642] hover:bg-[#eee8d5]"
                >
                  <ImagePlus className="h-4 w-4 mr-2 text-[#b54012]" />
                  Pasang QRIS Pribadi UMKM
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Personal QRIS Upload & Extraction Drawer/Panel */}
      {!loading && showPersonalEditor && (
        <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#073642]">
                Ekstrak Data QRIS Pribadi Toko
              </h3>
              <p className="text-xs text-[#586e75]">
                Unggah gambar QRIS statis toko Anda (PNG/JPG) atau tempel kode teks QRIS, lalu simpan.
              </p>
            </div>
            {personal?.configured && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingPersonal(false);
                  setQrInput("");
                  setPreviewData(null);
                }}
                className="min-h-9 px-3 rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs text-[#073642] self-start"
              >
                Batal
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleUploadQrImage(e)}
              className="hidden"
            />
            <Button
              type="button"
              variant="outline"
              disabled={decodingImage || previewingPersonal}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-11 px-4 rounded-md border-[#073642]/30 bg-[#fefbf3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5]"
            >
              {decodingImage ? (
                <>
                  <Spinner size="sm" className="mr-2" />
                  Membaca Gambar QRIS...
                </>
              ) : (
                <>
                  <ImagePlus className="h-4 w-4 mr-2 text-[#b54012]" />
                  Pilih Foto / Gambar QRIS
                </>
              )}
            </Button>
            <span className="text-[11px] text-[#586e75]">
              Mendukung gambar QRIS statis dari bank atau dompet digital apa saja.
            </span>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="personal-qris-payload" className="text-xs">
              Kode Data QRIS (Otomatis terisi saat foto diunggah, atau tempel manual)
            </Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Textarea
                id="personal-qris-payload"
                rows={2}
                value={qrInput}
                onChange={(e) => {
                  setQrInput(e.target.value);
                  if (previewData) setPreviewData(null);
                }}
                placeholder="00020101021126..."
                className="flex-1 rounded-md bg-[#fefbf3] border-[#dcd4be] font-mono text-xs p-2.5"
              />
              <Button
                type="button"
                variant="outline"
                disabled={!qrInput.trim() || previewingPersonal}
                onClick={() => void runPreviewPayload(qrInput)}
                className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs text-[#073642] shrink-0"
              >
                {previewingPersonal ? <Spinner size="sm" /> : "Periksa Data QRIS"}
              </Button>
            </div>
          </div>

          {previewData && (
            <div className="rounded-md border border-[#596b00]/30 bg-[#596b00]/10 p-3.5 space-y-2 text-xs">
              <p className="font-semibold text-[#596b00] inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                Data QRIS Valid &amp; Siap Mengunci Nominal Pesanan
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-[#073642]">
                <div>
                  <span className="text-[#586e75]">Nama Merchant: </span>
                  <span className="font-semibold">{previewData.merchant_name}</span>
                </div>
                {previewData.merchant_city && (
                  <div>
                    <span className="text-[#586e75]">Kota: </span>
                    <span className="font-medium">{previewData.merchant_city}</span>
                  </div>
                )}
                {previewData.nmid && (
                  <div>
                    <span className="text-[#586e75]">NMID: </span>
                    <span className="font-mono">{previewData.nmid}</span>
                  </div>
                )}
                {previewData.acquirer && (
                  <div>
                    <span className="text-[#586e75]">Penerbit: </span>
                    <span className="font-medium">{previewData.acquirer}</span>
                  </div>
                )}
                <div>
                  <span className="text-[#586e75]">Jenis Awal: </span>
                  <span className="font-medium">
                    {previewData.original_type === "static"
                      ? "QRIS Statis (akan diubah ke Dinamis)"
                      : previewData.original_type === "dynamic"
                        ? "QRIS Dinamis"
                        : "QRIS Standar"}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              disabled={!qrInput.trim() || savingPersonal}
              onClick={() => void handleSavePersonalQris()}
              className="min-h-11 px-5 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90"
            >
              {savingPersonal ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Menyimpan...
                </>
              ) : (
                "Simpan & Gunakan QRIS Pribadi"
              )}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
