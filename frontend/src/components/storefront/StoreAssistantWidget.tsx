"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, MessageSquare, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  apiFetch,
  type PublicProductItem,
  type PublicStoreChatResult,
  type PublicStoreProfile,
} from "@/lib/api";
import { formatRupiah, getBaseEffectivePrice } from "./storefront-utils";

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  suggestedProductIds?: number[];
}

interface StoreAssistantWidgetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  store: PublicStoreProfile;
  products: PublicProductItem[];
  primaryColor: string;
  onSelectProduct: (product: PublicProductItem) => void;
}

const QUICK_PROMPTS = [
  "Jam buka hari ini?",
  "Ada promo apa saja?",
  "Metode pembayaran?",
  "Bisa kirim ke rumah?",
];

export function StoreAssistantWidget({
  open,
  onOpenChange,
  store,
  products,
  primaryColor,
  onSelectProduct,
}: StoreAssistantWidgetProps) {
  const [messages, setMessages] = useState<ChatEntry[]>([
    {
      id: "welcome",
      role: "assistant",
      content: `Halo! Selamat datang di ${store.name}. Ada yang ingin ditanyakan tentang produk, harga, jam buka, atau cara pemesanan?`,
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open]);

  if (store.ai_enabled === false) {
    return null;
  }

  const sendMessage = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || sending) return;

    const userEntry: ChatEntry = {
      id: `u-${Date.now()}`,
      role: "user",
      content: clean,
    };
    const historyPayload = messages
      .filter((m) => m.id !== "welcome")
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userEntry]);
    setInput("");
    setSending(true);

    try {
      const res = await apiFetch<PublicStoreChatResult>(
        `/api/v1/stores/public/${encodeURIComponent(store.slug)}/chat`,
        {
          method: "POST",
          body: JSON.stringify({
            message: clean,
            history: historyPayload,
          }),
        },
        false
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.reply,
          suggestedProductIds: res.suggested_product_ids,
        },
      ]);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.toLowerCase().includes("kuota")
          ? "Batas tanya jawab asisten toko hari ini sudah tercapai. Silakan lihat info di halaman toko atau hubungi WhatsApp toko."
          : "Maaf, asisten sedang sibuk. Anda bisa langsung melihat informasi di halaman ini atau menghubungi WhatsApp toko.";
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: msg,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const productById = new Map(products.map((p) => [p.id, p]));

  return (
    <>
      {/* Floating launcher button */}
      {!open && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex min-h-12 items-center gap-2.5 rounded-full px-5 text-sm font-semibold text-[#fdf6e3] shadow-lg transition-transform hover:scale-[1.02]"
          style={{ backgroundColor: primaryColor }}
        >
          <MessageSquare className="h-4 w-4" />
          Tanya Toko
        </button>
      )}

      {/* Chat panel */}
      {open && (
        <div className="fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-[380px] flex-col overflow-hidden rounded-xl border border-[#dcd4be] bg-[#fefbf3] shadow-xl">
          {/* Header */}
          <div
            className="flex items-center justify-between gap-3 px-4 py-3 text-[#fdf6e3]"
            style={{ backgroundColor: primaryColor }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#fdf6e3]/15">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">Asisten {store.name}</p>
                <p className="text-[11px] opacity-85">Menjawab info produk &amp; layanan</p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Tutup asisten"
              onClick={() => onOpenChange(false)}
              className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-[#fdf6e3]/15"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex max-h-[340px] min-h-[240px] flex-col gap-3 overflow-y-auto bg-[#fdf6e3] p-4">
            {messages.map((msg) => {
              const suggested = (msg.suggestedProductIds || [])
                .map((id) => productById.get(id))
                .filter((p): p is PublicProductItem => Boolean(p));

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-1.5 ${
                    msg.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                      msg.role === "user"
                        ? "bg-[#073642] text-[#fdf6e3]"
                        : "border border-[#dcd4be] bg-[#fefbf3] text-[#073642]"
                    }`}
                  >
                    {msg.content}
                  </div>
                  {suggested.length > 0 && (
                    <div className="flex w-full flex-col gap-1.5">
                      {suggested.map((prod) => (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => onSelectProduct(prod)}
                          className="flex items-center justify-between gap-2 rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3 py-2 text-left text-xs hover:bg-[#eee8d5] transition-colors"
                        >
                          <span className="font-medium text-[#073642] truncate">
                            {prod.name}
                          </span>
                          <span
                            className="font-semibold tabular-nums shrink-0"
                            style={{ color: primaryColor }}
                          >
                            {formatRupiah(getBaseEffectivePrice(prod))}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {sending && (
              <div className="flex items-center gap-2 text-xs text-[#586e75]">
                <Spinner size="sm" />
                Menyiapkan jawaban...
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Quick prompts */}
          <div className="flex gap-1.5 overflow-x-auto border-t border-[#dcd4be] bg-[#eee8d5]/50 px-3 py-2">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={sending}
                onClick={() => sendMessage(prompt)}
                className="shrink-0 rounded-md border border-[#dcd4be] bg-[#fefbf3] px-2.5 py-1 text-[11px] font-medium text-[#073642] hover:bg-[#eee8d5] disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-[#dcd4be] bg-[#fefbf3] p-3"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Tulis pertanyaan..."
              disabled={sending}
              className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be] text-xs"
            />
            <Button
              type="submit"
              disabled={sending || !input.trim()}
              className="h-10 w-10 shrink-0 rounded-md p-0 text-[#fdf6e3]"
              style={{ backgroundColor: primaryColor }}
              aria-label="Kirim pesan"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      )}
    </>
  );
}
