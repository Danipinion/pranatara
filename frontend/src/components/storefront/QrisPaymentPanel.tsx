"use client";

import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  type PublicOrderStatusResult,
  type PublicQrisPaymentInfo,
} from "@/lib/api";
import { formatRupiah } from "./storefront-utils";

interface QrisPaymentPanelProps {
  slug: string;
  storeName: string;
  orderNumber: string;
  grossTotal: number;
  initialQris: PublicQrisPaymentInfo | null;
  primaryColor: string;
  onPaid: (updated: PublicOrderStatusResult) => void;
}

export function QrisPaymentPanel({
  slug,
  storeName,
  orderNumber,
  grossTotal,
  initialQris,
  primaryColor,
  onPaid,
}: QrisPaymentPanelProps) {
  const [qris, setQris] = useState<PublicQrisPaymentInfo | null>(initialQris);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [checking, setChecking] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setQris(initialQris);
  }, [initialQris]);

  useEffect(() => {
    let active = true;
    if (!qris?.qr_content) {
      setQrDataUrl("");
      return;
    }
    QRCode.toDataURL(qris.qr_content, {
      width: 240,
      margin: 2,
      color: {
        dark: "#073642",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [qris?.qr_content]);

  const checkStatus = useCallback(
    async (manual = false) => {
      if (!slug || !orderNumber) return;
      if (manual) setChecking(true);
      try {
        const res = await apiFetch<PublicOrderStatusResult>(
          `/api/v1/stores/public/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderNumber)}`,
          {},
          false
        );
        if (res.qris) {
          setQris(res.qris);
        }
        if (res.status === "paid" || res.status === "completed") {
          onPaid(res);
        } else if (manual) {
          toast.info("Pembayaran QRIS masih menunggu. Pastikan pembayaran sudah diselesaikan.");
        }
      } catch {
        if (manual) {
          toast.error("Belum dapat memeriksa status pembayaran saat ini.");
        }
      } finally {
        if (manual) setChecking(false);
      }
    },
    [slug, orderNumber, onPaid]
  );

  const handleSimulatePaid = async () => {
    if (!slug || !orderNumber || simulating) return;
    setSimulating(true);
    try {
      const res = await apiFetch<PublicOrderStatusResult>(
        `/api/v1/stores/public/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderNumber)}/simulate-paid`,
        { method: "POST" },
        false
      );
      if (res.qris) {
        setQris(res.qris);
      }
      if (res.status === "paid" || res.status === "completed") {
        onPaid(res);
      } else {
        toast.info("Pembayaran masih menunggu konfirmasi.");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Simulasi pembayaran belum dapat diproses."
      );
    } finally {
      setSimulating(false);
    }
  };

  // Automatic polling every 4 seconds while waiting for QRIS payment
  useEffect(() => {
    const interval = window.setInterval(() => {
      void checkStatus(false);
    }, 4000);
    return () => window.clearInterval(interval);
  }, [checkStatus]);

  const handleCopyQrContent = async () => {
    if (!qris?.qr_content) return;
    try {
      await navigator.clipboard.writeText(qris.qr_content);
      setCopiedCode(true);
      toast.success("Kode string QRIS berhasil disalin.");
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      toast.error("Gagal menyalin kode QRIS.");
    }
  };

  const expiresLabel = (() => {
    if (!qris?.expires_at) return null;
    const d = new Date(qris.expires_at);
    if (Number.isNaN(d.getTime())) return null;
    return `${d.toLocaleTimeString("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
    })} WIB`;
  })();

  const isPersonalManual =
    qris?.mode === "personal_manual" || qris?.environment === "personal";

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-4 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#586e75]">Nomor Pesanan</span>
          <span className="font-mono font-semibold text-[#073642]">{orderNumber}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#586e75]">Total Pembayaran</span>
          <span className="text-base font-bold tabular-nums" style={{ color: primaryColor }}>
            {formatRupiah(qris?.total_amount || grossTotal)}
          </span>
        </div>
        {isPersonalManual && qris?.merchant_name && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#586e75]">Nama Penerima QRIS</span>
            <span className="font-semibold text-[#073642] text-right">{qris.merchant_name}</span>
          </div>
        )}
        {expiresLabel && (
          <div className="flex items-center justify-between gap-2 text-[#586e75]">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              Batas Bayar
            </span>
            <span className="tabular-nums font-medium text-[#073642]">{expiresLabel}</span>
          </div>
        )}
      </div>

      {/* QR Render Card */}
      <div className="rounded-lg border border-[#dcd4be] bg-white p-5 flex flex-col items-center text-center gap-3">
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-[#073642]">
          <QrCode className="h-4 w-4 text-[#b54012]" />
          <span>
            {isPersonalManual && qris?.merchant_name
              ? `Pindai QRIS untuk ${qris.merchant_name}`
              : `Pindai QRIS untuk ${storeName}`}
          </span>
          {isPersonalManual && (
            <span className="rounded bg-[#596b00]/15 px-2 py-0.5 text-[10px] font-medium text-[#596b00]">
              Nominal Terkunci
            </span>
          )}
        </div>

        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`Kode QRIS ${orderNumber}`}
            className="h-56 w-56 rounded-md border border-[#dcd4be] p-1"
          />
        ) : (
          <div className="flex h-48 w-48 flex-col items-center justify-center gap-2 rounded-md border border-dashed border-[#dcd4be] bg-[#fdf6e3] p-4 text-xs text-[#586e75]">
            <QrCode className="h-8 w-8 opacity-50" />
            <span>
              {qris?.hosted_url
                ? "Klik tombol Buka Halaman Bayar di bawah untuk membuat kode QR baru."
                : "Menyiapkan kode QRIS..."}
            </span>
          </div>
        )}

        <p className="text-[11px] text-[#586e75] max-w-xs leading-relaxed">
          {isPersonalManual
            ? "Scan dengan aplikasi bank atau dompet digital apa saja (GoPay, OVO, DANA, ShopeePay, BCA, Mandiri, BRI). Nominal tagihan sudah terkunci otomatis sesuai total pesanan. Setelah membayar, toko akan memverifikasi mutasi masuk."
            : "Scan dengan aplikasi bank atau dompet digital apa saja (GoPay, OVO, DANA, ShopeePay, BCA, Mandiri, BRI). Status pesanan langsung otomatis lunas setelah dibayar."}
        </p>

        {!isPersonalManual && qris?.environment === "sandbox" && (
          <div className="w-full rounded-md border border-[#856400]/25 bg-[#fdf6e3] p-3.5 space-y-2.5">
            <div className="flex items-center justify-center gap-2">
              <span className="rounded bg-[#856400]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#856400]">
                Mode Uji Coba Aktif
              </span>
            </div>
            <p className="text-[11px] text-[#586e75] leading-relaxed">
              Sedang melakukan uji coba? Tekan tombol di bawah untuk langsung menyimulasikan pembayaran lunas dari halaman ini.
            </p>
            <Button
              type="button"
              onClick={() => void handleSimulatePaid()}
              disabled={simulating || checking}
              className="w-full min-h-10 rounded-md bg-[#596b00] text-[#fdf6e3] hover:bg-[#4c5c00]"
            >
              {simulating ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Memproses Simulasi Lunas...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Simulasikan Bayar Sekarang
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <Button
          type="button"
          onClick={() => void checkStatus(true)}
          disabled={checking || simulating}
          className="min-h-11 flex-1 rounded-md text-[#fdf6e3] hover:opacity-95"
          style={{ backgroundColor: primaryColor }}
        >
          {checking ? (
            <>
              <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
              Memeriksa Pembayaran...
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4 mr-2" />
              Cek Status Pembayaran
            </>
          )}
        </Button>

        {qris?.qr_content && (
          <Button
            type="button"
            variant="outline"
            onClick={handleCopyQrContent}
            className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
          >
            {copiedCode ? (
              <>
                <Check className="h-4 w-4 mr-1.5 text-[#596b00]" />
                Tersalin
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 mr-1.5" />
                Salin QR
              </>
            )}
          </Button>
        )}

        {qrDataUrl && (
          <a
            href={qrDataUrl}
            download={`QRIS-${orderNumber}.png`}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3.5 text-xs font-medium text-[#073642] hover:bg-[#eee8d5]"
          >
            <Download className="h-4 w-4" />
            Unduh QR
          </a>
        )}

        {qris?.hosted_url && !isPersonalManual && (
          <a
            href={qris.hosted_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3.5 text-xs font-medium text-[#073642] hover:bg-[#eee8d5]"
          >
            Halaman Bayar
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
    </div>
  );
}
