"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Sparkles,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  type AiAgentIntegrationState,
  type AiModelOption,
  type AiProviderId,
} from "@/lib/api";

interface AiProviderIntegrationCardProps {
  ai: AiAgentIntegrationState | undefined;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const PROVIDER_SHORT_DESC: Record<AiProviderId, string> = {
  gemini: "Cepat dan mendukung analisis katalog serta draf tampilan toko.",
  claude: "Kuat untuk penulisan promo, deskripsi toko, dan percakapan halus.",
  openai: "Stabil untuk instruksi terstruktur, tanya jawab, dan ringkasan penjualan.",
};

const KEY_PLACEHOLDER: Record<AiProviderId, string> = {
  gemini: "AIza...",
  claude: "sk-ant-...",
  openai: "sk-...",
};

function formatVerifiedAt(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d)} WIB`;
}

export function AiProviderIntegrationCard({
  ai,
  loading,
  onRefresh,
}: AiProviderIntegrationCardProps) {
  const providers = useMemo(() => ai?.available_providers ?? [], [ai?.available_providers]);

  const [editing, setEditing] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>("gemini");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [useSavedKey, setUseSavedKey] = useState(false);

  const [customModelsMap, setCustomModelsMap] = useState<Record<string, AiModelOption[]>>({});
  const [selectedModel, setSelectedModel] = useState("");

  const [fetchingModels, setFetchingModels] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    if (!ai) return;
    if (ai.mode === "custom" && ai.provider) {
      setSelectedProvider(ai.provider);
      setSelectedModel(ai.model || "");
      setUseSavedKey(true);
    } else if (providers.length > 0 && !selectedModel) {
      setSelectedProvider(providers[0].id);
      setSelectedModel(providers[0].default_model);
      setUseSavedKey(false);
    }
  }, [ai, providers, selectedModel]);

  const currentSpec = useMemo(
    () => providers.find((p) => p.id === selectedProvider) ?? providers[0],
    [providers, selectedProvider]
  );

  const modelOptions = useMemo(() => {
    const loaded = customModelsMap[selectedProvider];
    if (loaded && loaded.length > 0) return loaded;
    return currentSpec?.models ?? [];
  }, [customModelsMap, selectedProvider, currentSpec]);

  const handleSelectProvider = (nextProvider: AiProviderId) => {
    setSelectedProvider(nextProvider);
    const spec = providers.find((p) => p.id === nextProvider);
    const savedSameProvider = Boolean(ai?.mode === "custom" && ai.provider === nextProvider);
    setUseSavedKey(savedSameProvider);
    setApiKeyInput("");
    if (savedSameProvider && ai?.model) {
      setSelectedModel(ai.model);
    } else if (spec) {
      const existingLoaded = customModelsMap[nextProvider];
      setSelectedModel(existingLoaded?.[0]?.id ?? spec.default_model);
    }
  };

  const handleFetchModels = async () => {
    const cleanKey = apiKeyInput.trim();
    const canReuseSaved =
      useSavedKey && ai?.mode === "custom" && ai.provider === selectedProvider && !cleanKey;

    if (!cleanKey && !canReuseSaved) {
      toast.error("Masukkan kunci akses (API Key) terlebih dahulu.");
      return;
    }

    setFetchingModels(true);
    try {
      const resp = await apiFetch<{ provider: AiProviderId; models: AiModelOption[] }>(
        "/api/v1/integrations/ai/models",
        {
          method: "POST",
          body: JSON.stringify({
            provider: selectedProvider,
            api_key: cleanKey || null,
            use_saved_key: canReuseSaved,
          }),
        },
        true
      );
      setCustomModelsMap((prev) => ({ ...prev, [selectedProvider]: resp.models }));
      if (
        resp.models.length > 0 &&
        !resp.models.some((m) => m.id === selectedModel)
      ) {
        setSelectedModel(resp.models[0].id);
      }
      toast.success(
        `Kunci valid. ${resp.models.length} pilihan model ${currentSpec?.label ?? selectedProvider} berhasil dimuat.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memeriksa kunci dan memuat model.");
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSaveAi = async () => {
    const cleanKey = apiKeyInput.trim();
    const canReuseSaved =
      useSavedKey && ai?.mode === "custom" && ai.provider === selectedProvider && !cleanKey;

    if (!cleanKey && !canReuseSaved) {
      toast.error("Masukkan kunci akses (API Key) untuk penyedia AI yang dipilih.");
      return;
    }
    if (!selectedModel.trim()) {
      toast.error("Pilih model AI terlebih dahulu.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch<AiAgentIntegrationState>(
        "/api/v1/integrations/ai",
        {
          method: "POST",
          body: JSON.stringify({
            provider: selectedProvider,
            api_key: cleanKey || null,
            model: selectedModel.trim(),
            use_saved_key: canReuseSaved,
          }),
        },
        true
      );
      toast.success(
        `Agen AI toko kini menggunakan ${currentSpec?.label ?? selectedProvider} (${selectedModel.trim()}).`
      );
      setApiKeyInput("");
      setEditing(false);
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan penyedia AI.");
    } finally {
      setSaving(false);
    }
  };

  const handleTestAi = async () => {
    setTesting(true);
    try {
      const resp = await apiFetch<{ detail: string }>(
        "/api/v1/integrations/ai/test",
        { method: "POST" },
        true
      );
      toast.success(resp.detail || "Koneksi Agen AI berjalan normal.");
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Uji koneksi Agen AI gagal.");
    } finally {
      setTesting(false);
    }
  };

  const handleDisconnectCustom = async () => {
    setDisconnecting(true);
    try {
      const resp = await apiFetch<{ message: string }>(
        "/api/v1/integrations/ai",
        { method: "DELETE" },
        true
      );
      toast.success(resp.message || "Penyedia AI pribadi dilepas.");
      setApiKeyInput("");
      setUseSavedKey(false);
      setEditing(false);
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal melepas penyedia AI.");
    } finally {
      setDisconnecting(false);
    }
  };

  const isCustomActive = ai?.mode === "custom" && Boolean(ai.provider);
  const showSetupForm = editing || (!isCustomActive && !ai?.platform_available);

  const badgeMeta = (() => {
    if (!ai) return null;
    if (isCustomActive) {
      return {
        label: `Aktif: ${ai.provider_label ?? ai.provider}`,
        className: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
      };
    }
    if (ai.platform_available) {
      return {
        label: "Aktif: AI Platform",
        className: "bg-[#1b6e68]/12 text-[#1b6e68] border-[#1b6e68]/30",
      };
    }
    return {
      label: "Belum Terhubung",
      className: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
    };
  })();

  return (
    <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#dcd4be] pb-3">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-5 w-5 text-[#b54012]" />
          <div>
            <h2 className="text-base font-semibold text-[#073642]">
              Penyedia Kecerdasan Agen AI
            </h2>
            <p className="text-xs text-[#586e75]">
              Pilih hanya 1 penyedia AI aktif untuk menjalankan Agen AI, asisten pembeli, dan editor toko (Gemini, Claude, atau ChatGPT milik sendiri, atau AI bawaan platform).
            </p>
          </div>
        </div>

        {!loading && badgeMeta && (
          <Badge
            variant="outline"
            className={`rounded-md px-2.5 py-1 text-xs font-medium self-start sm:self-center ${badgeMeta.className}`}
          >
            {badgeMeta.label}
          </Badge>
        )}
      </div>

      {loading ? (
        <div className="py-4 flex items-center gap-3 text-sm text-[#586e75]">
          <Spinner size="sm" />
          Memuat pengaturan penyedia AI...
        </div>
      ) : (
        <div className="space-y-4">
          {/* Active Summary Card */}
          <div
            className={`rounded-lg border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              isCustomActive || ai?.platform_available
                ? "border-[#596b00]/30 bg-[#596b00]/8"
                : "border-[#dcd4be] bg-[#fdf6e3]/70"
            }`}
          >
            <div className="space-y-1 text-xs sm:text-sm text-[#073642]">
              {isCustomActive && ai ? (
                <>
                  <p className="font-semibold inline-flex items-center gap-1.5 text-[#596b00]">
                    <CheckCircle2 className="h-4 w-4" />
                    Menggunakan Akun Sendiri: {ai.provider_label}
                  </p>
                  <p className="text-xs text-[#586e75]">
                    Model aktif: <span className="font-mono font-medium text-[#073642]">{ai.model}</span>
                    {ai.masked_key ? ` · Kunci: ${ai.masked_key}` : ""}
                  </p>
                  {ai.last_verified_at && (
                    <p className="text-[11px] text-[#586e75]">
                      Verifikasi terakhir: {formatVerifiedAt(ai.last_verified_at)}
                    </p>
                  )}
                </>
              ) : ai?.platform_available ? (
                <div className="space-y-2">
                  <p className="font-semibold inline-flex items-center gap-1.5 text-[#073642]">
                    <CheckCircle2 className="h-4 w-4 text-[#1b6e68]" />
                    Menggunakan AI Bawaan Platform
                  </p>
                  <p className="text-xs text-[#586e75]">
                    Siap langsung dipakai dengan kuota uji coba {ai.platform_quota_limit ?? 10} kali per hari per akun (reset 00:00 WIB). Anda juga dapat beralih ke akun AI pribadi kapan saja.
                  </p>
                  {(() => {
                    const limit = ai.platform_quota_limit ?? 10;
                    const remaining = ai.platform_quota_remaining ?? limit;
                    const used = ai.platform_quota_used ?? Math.max(0, limit - remaining);
                    const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
                    return (
                      <div className="rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3 py-2 space-y-1.5 max-w-md">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[#586e75]">Kuota uji coba hari ini</span>
                          <span
                            className={`font-semibold tabular-nums ${
                              remaining <= 0 ? "text-[#be2523]" : "text-[#073642]"
                            }`}
                          >
                            Tersisa {remaining}/{limit}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#eee8d5] overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              remaining <= 0 ? "bg-[#be2523]" : "bg-[#1b6e68]"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <>
                  <p className="font-semibold text-[#073642]">
                    Belum Ada Penyedia AI yang Terpasang
                  </p>
                  <p className="text-xs text-[#586e75]">
                    Pilih salah satu penyedia (Gemini, Claude, atau ChatGPT) di bawah ini agar seluruh fitur Agen AI berjalan optimal.
                  </p>
                </>
              )}
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              {(isCustomActive || ai?.platform_available) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={testing}
                  onClick={() => void handleTestAi()}
                  className="min-h-10 px-3.5 rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs text-[#073642] hover:bg-[#eee8d5]"
                >
                  {testing ? (
                    <>
                      <Spinner size="sm" className="mr-2" />
                      Menguji...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                      Tes Koneksi AI
                    </>
                  )}
                </Button>
              )}

              <Button
                type="button"
                variant={showSetupForm ? "outline" : "default"}
                onClick={() => setEditing((prev) => !prev)}
                className={`min-h-10 px-4 rounded-md text-xs ${
                  showSetupForm
                    ? "border-[#dcd4be] bg-[#fefbf3] text-[#073642]"
                    : "bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
                }`}
              >
                {showSetupForm
                  ? "Tutup Pilihan"
                  : isCustomActive
                    ? "Ganti AI / Model"
                    : "Pakai AI Sendiri"}
              </Button>

              {isCustomActive && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={disconnecting}
                  onClick={() => void handleDisconnectCustom()}
                  className="min-h-10 px-3.5 rounded-md border-[#be2523]/40 bg-[#fefbf3] text-xs text-[#be2523] hover:bg-[#be2523]/10"
                >
                  {disconnecting ? (
                    <Spinner size="sm" />
                  ) : (
                    <>
                      <Unlink className="h-3.5 w-3.5 mr-1.5" />
                      {ai?.platform_available ? "Kembali ke Platform" : "Putuskan"}
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>

          {/* Single-Provider Setup Form */}
          {showSetupForm && (
            <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-4 sm:p-5 space-y-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#073642]">
                  Pilih 1 Penyedia AI Pribadi
                </p>
                <p className="text-xs text-[#586e75]">
                  Hanya 1 penyedia yang aktif pada satu waktu. Penyedia resmi membutuhkan Kunci Akses (API Key) dari dashboard masing-masing agar pemakaian dan saldo tetap terhubung ke akun Anda.
                </p>
              </div>

              {/* 1-of-3 Mutually Exclusive Provider Selector */}
              <div className="grid gap-3 md:grid-cols-3">
                {providers.map((prov) => {
                  const selected = selectedProvider === prov.id;
                  const currentlyActive = ai?.mode === "custom" && ai.provider === prov.id;
                  return (
                    <button
                      key={prov.id}
                      type="button"
                      onClick={() => handleSelectProvider(prov.id)}
                      className={`rounded-lg border p-3.5 text-left transition-colors space-y-1.5 ${
                        selected
                          ? "border-[#073642] bg-[#fefbf3] ring-1 ring-[#073642]"
                          : "border-[#dcd4be] bg-[#fefbf3]/70 hover:bg-[#fefbf3]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#073642]">
                          {prov.label}
                        </span>
                        {currentlyActive ? (
                          <span className="rounded bg-[#596b00]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#596b00]">
                            Aktif
                          </span>
                        ) : (
                          <span
                            className={`h-3.5 w-3.5 rounded-full border ${
                              selected
                                ? "border-4 border-[#073642] bg-[#fdf6e3]"
                                : "border-[#93a1a1]"
                            }`}
                          />
                        )}
                      </div>
                      <p className="text-[11px] text-[#586e75] leading-relaxed">
                        {PROVIDER_SHORT_DESC[prov.id]}
                      </p>
                    </button>
                  );
                })}
              </div>

              {currentSpec && (
                <div className="space-y-4 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3.5 py-2.5 text-xs">
                    <span className="text-[#586e75]">
                      Belum punya kunci akses {currentSpec.label}?
                    </span>
                    <a
                      href={currentSpec.key_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold text-[#b54012] hover:underline"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Buat &amp; Salin Kunci di {currentSpec.label}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="ai-api-key" className="text-xs">
                        Kunci Akses (API Key) {currentSpec.label}
                      </Label>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <Input
                            id="ai-api-key"
                            type={showKey ? "text" : "password"}
                            value={apiKeyInput}
                            onChange={(e) => {
                              setApiKeyInput(e.target.value);
                              if (e.target.value.trim()) setUseSavedKey(false);
                            }}
                            placeholder={
                              useSavedKey && ai?.masked_key
                                ? `Tersimpan (${ai.masked_key}) — kosongkan jika tetap pakai kunci lama`
                                : KEY_PLACEHOLDER[currentSpec.id]
                            }
                            className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be] pr-10 font-mono text-xs"
                          />
                          <button
                            type="button"
                            aria-label={showKey ? "Sembunyikan kunci" : "Lihat kunci"}
                            onClick={() => setShowKey((prev) => !prev)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#586e75] hover:text-[#073642]"
                          >
                            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={fetchingModels}
                          onClick={() => void handleFetchModels()}
                          className="h-11 px-3.5 rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs text-[#073642] shrink-0"
                        >
                          {fetchingModels ? (
                            <Spinner size="sm" />
                          ) : (
                            "Muat Model"
                          )}
                        </Button>
                      </div>
                      <p className="text-[11px] text-[#586e75]">
                        Kunci dienkripsi aman di server. Klik <strong>Muat Model</strong> untuk memverifikasi kunci &amp; mengambil daftar model terbaru akun Anda.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ai-model-select" className="text-xs">
                        Model {currentSpec.label}
                      </Label>
                      <Select
                        value={selectedModel}
                        onValueChange={(val) => {
                          if (val) setSelectedModel(val);
                        }}
                      >
                        <SelectTrigger
                          id="ai-model-select"
                          className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be] text-xs text-[#073642]"
                        >
                          <SelectValue placeholder="Pilih model AI" />
                        </SelectTrigger>
                        <SelectContent className="bg-[#fefbf3] border-[#dcd4be] max-h-72">
                          {modelOptions.map((m) => (
                            <SelectItem key={m.id} value={m.id} className="text-xs">
                              {m.label !== m.id ? `${m.label} (${m.id})` : m.id}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-[#586e75]">
                        Model ini akan langsung dipakai oleh Agen AI, Asisten Toko, dan Editor Visual Toko.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      disabled={saving || fetchingModels}
                      onClick={() => void handleSaveAi()}
                      className="min-h-11 px-5 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90"
                    >
                      {saving ? (
                        <>
                          <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                          Menguji &amp; Menyimpan...
                        </>
                      ) : (
                        `Uji & Gunakan ${currentSpec.label}`
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
