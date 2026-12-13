"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Search,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { apiFetch } from "@/lib/api";

interface DetectedChannel {
  id: string;
  title: string;
  username?: string | null;
  type: string;
}

interface DetectChannelResponse {
  bot_username?: string | null;
  bot_name?: string | null;
  channels: DetectedChannel[];
}

interface TelegramConnectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialChannelId?: string | null;
  initialChannelLabel?: string | null;
  isUpdating?: boolean;
  onConnected: () => Promise<void>;
}

export function TelegramConnectDialog({
  open,
  onOpenChange,
  initialChannelId,
  initialChannelLabel,
  isUpdating = false,
  onConnected,
}: TelegramConnectDialogProps) {
  const [botToken, setBotToken] = useState("");
  const [channelId, setChannelId] = useState("");
  const [channelLabel, setChannelLabel] = useState("");
  const [detectedBot, setDetectedBot] = useState<string | null>(null);
  const [detectedChannels, setDetectedChannels] = useState<DetectedChannel[]>([]);
  const [detectAttempted, setDetectAttempted] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBotToken("");
    setChannelId(initialChannelId || "");
    setChannelLabel(initialChannelLabel || "");
    setDetectedBot(null);
    setDetectedChannels([]);
    setDetectAttempted(false);
    setShowManualInput(Boolean(initialChannelId));
  }, [open, initialChannelId, initialChannelLabel]);

  const handleDetectChannels = async () => {
    const token = botToken.trim();
    if (token.length < 10) {
      toast.error("Tempel token bot dari @BotFather terlebih dahulu.");
      return;
    }

    setDetecting(true);
    setDetectAttempted(false);
    try {
      const resp = await apiFetch<DetectChannelResponse>(
        "/api/v1/integrations/telegram/detect-channel",
        {
          method: "POST",
          body: JSON.stringify({ bot_token: token }),
        },
        true
      );
      setDetectedBot(resp.bot_username || resp.bot_name || null);
      setDetectedChannels(resp.channels || []);
      setDetectAttempted(true);

      if (resp.channels.length === 1) {
        const only = resp.channels[0];
        setChannelId(only.id);
        setChannelLabel(only.title);
        toast.success(`Channel "${only.title}" terdeteksi otomatis.`);
      } else if (resp.channels.length > 1) {
        toast.success(`${resp.channels.length} channel/grup ditemukan. Pilih salah satu.`);
      } else {
        setShowManualInput(true);
        toast.info(
          "Bot valid, tetapi belum ada channel terdeteksi. Kirim 1 pesan di channel lalu coba deteksi lagi, atau isi manual."
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memeriksa token bot.");
    } finally {
      setDetecting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (botToken.trim().length < 10 || channelId.trim().length < 2) {
      toast.error("Token bot dan tujuan channel Telegram wajib diisi.");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch(
        "/api/v1/integrations/telegram/connect",
        {
          method: "POST",
          body: JSON.stringify({
            bot_token: botToken.trim(),
            channel_id: channelId.trim(),
            channel_label: channelLabel.trim() || null,
          }),
        },
        true
      );
      setBotToken("");
      toast.success("Koneksi kanal Telegram berhasil disimpan.");
      await onConnected();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyambungkan Telegram.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !submitting) onOpenChange(false);
      }}
    >
      <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-[#073642] flex items-center gap-2">
            <Send className="h-5 w-5 text-[#1b6e68]" />
            {isUpdating ? "Perbarui Koneksi Telegram" : "Sambungkan Kanal Telegram"}
          </DialogTitle>
          <DialogDescription className="text-[#586e75]">
            Ikuti 2 langkah singkat ini agar toko dapat mengirim materi promosi ke channel Telegram Anda.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5 overflow-y-auto pr-0.5">
          {/* Langkah 1: Buat Bot */}
          <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3]/70 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#073642]">
                  1. Buat atau Ambil Token Bot
                </p>
                <p className="text-xs text-[#586e75]">
                  Buka @BotFather di Telegram, kirim <span className="font-mono text-[#073642]">/newbot</span>, lalu salin token bot yang diberikan.
                </p>
              </div>
              <a
                href="https://t.me/BotFather"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center min-h-10 px-3 rounded-md border border-[#dcd4be] bg-[#fefbf3] text-xs font-medium text-[#1b6e68] hover:bg-[#eee8d5] shrink-0 transition-colors"
              >
                Buka @BotFather
                <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
              </a>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wizard-tg-token">Token Bot Telegram</Label>
              <Input
                id="wizard-tg-token"
                type="password"
                autoComplete="new-password"
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder="Tempel token bot di sini"
                className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be]"
              />
            </div>

            {detectedBot && (
              <p className="text-xs font-medium text-[#596b00] inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Bot terhubung: @{detectedBot}
              </p>
            )}
          </div>

          {/* Langkah 2: Deteksi Channel */}
          <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3]/70 p-4 space-y-3">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#073642]">
                2. Pilih Channel / Grup Tujuan
              </p>
              <p className="text-xs text-[#586e75]">
                Jadikan bot Anda sebagai admin di channel toko, kirim 1 pesan apa saja di channel tersebut, lalu klik tombol deteksi.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={detecting || botToken.trim().length < 10}
                onClick={handleDetectChannels}
                className="min-h-11 px-4 rounded-md border-[#1b6e68]/40 bg-[#fefbf3] text-[#1b6e68] hover:bg-[#1b6e68]/10"
              >
                {detecting ? (
                  <>
                    <Spinner size="sm" className="mr-2" />
                    Mencari channel...
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4 mr-2" />
                    Deteksi Channel Otomatis
                  </>
                )}
              </Button>

              <button
                type="button"
                onClick={() => setShowManualInput((prev) => !prev)}
                className="min-h-11 px-2 text-xs font-medium text-[#586e75] hover:text-[#073642] underline underline-offset-2"
              >
                {showManualInput ? "Sembunyikan input manual" : "Atau isi manual"}
              </button>
            </div>

            {detectedChannels.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#073642]">
                  Channel / grup yang terdeteksi:
                </p>
                <div className="space-y-1.5">
                  {detectedChannels.map((ch) => {
                    const selected = channelId === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setChannelId(ch.id);
                          setChannelLabel(ch.title);
                        }}
                        className={`w-full min-h-11 px-3 py-2 rounded-md border text-left flex items-center justify-between gap-2 transition-colors ${
                          selected
                            ? "border-[#596b00] bg-[#596b00]/10 text-[#073642]"
                            : "border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{ch.title}</p>
                          <p className="text-xs text-[#586e75] truncate">
                            {ch.username ? `@${ch.username}` : ch.id}
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className="rounded-md bg-[#eee8d5] text-[#586e75] border-[#dcd4be] text-[11px] shrink-0"
                        >
                          {ch.type === "channel" ? "Channel" : "Grup"}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {detectAttempted && detectedChannels.length === 0 && (
              <Alert
                variant="info"
                title="Channel Belum Terdeteksi"
                description="Pastikan bot sudah ditambahkan sebagai admin dan ada minimal 1 pesan terbaru di channel, atau isi username/ID channel di bawah."
              />
            )}

            {(showManualInput || channelId) && (
              <div className="grid gap-3 sm:grid-cols-2 pt-1">
                <div className="space-y-1.5">
                  <Label htmlFor="wizard-tg-channel">ID atau Username Channel</Label>
                  <Input
                    id="wizard-tg-channel"
                    value={channelId}
                    onChange={(e) => setChannelId(e.target.value)}
                    placeholder="@namachannel atau -100..."
                    className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be]"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wizard-tg-label">Nama Tampilan (Opsional)</Label>
                  <Input
                    id="wizard-tg-label"
                    value={channelLabel}
                    onChange={(e) => setChannelLabel(e.target.value)}
                    placeholder="Nama channel"
                    className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be]"
                  />
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be] pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
            >
              Batal
            </Button>
            <Button
              type="submit"
              disabled={submitting || botToken.trim().length < 10 || channelId.trim().length < 2}
              className="min-h-11 px-5 rounded-md bg-[#1b6e68] text-[#fdf6e3] hover:bg-[#1b6e68]/90"
            >
              {submitting ? (
                <>
                  <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                  Menyambungkan...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  {isUpdating ? "Perbarui Koneksi" : "Sambungkan Channel"}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
