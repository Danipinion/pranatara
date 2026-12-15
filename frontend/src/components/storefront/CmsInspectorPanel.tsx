"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  Palette,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  CMS_THEME_PRESETS,
  type CardStyleId,
  type CatalogLayoutId,
  type CornerRadiusId,
  type FontFamilyId,
  type HeroLayoutId,
  type HighlightIconId,
  SECTION_META,
  type SectionId,
  type StorefrontCmsConfig,
  type ThemePresetDefinition,
} from "./storefront-cms";

export type CmsInspectorTab = "blocks" | "style" | "ai" | "settings";

const AI_QUICK_IDEAS = [
  "Buat gaya kafe gelap elegan dengan hero split",
  "Ubah ke tema bersih modern dan katalog bentuk grid",
  "Aktifkan bar pengumuman, keunggulan usaha, dan FAQ",
  "Tambahkan blok ulasan pelanggan dan banner promo",
];

const SECTOR_LABELS: Record<string, string> = {
  kuliner: "Kuliner",
  ritel: "Ritel & Produk",
  jasa: "Jasa & Layanan",
};

interface CmsInspectorPanelProps {
  activeTab: CmsInspectorTab;
  onTabChange: (tab: CmsInspectorTab) => void;
  config: StorefrontCmsConfig;
  onChangeConfig: (updater: (prev: StorefrontCmsConfig) => StorefrontCmsConfig) => void;
  selectedSection: SectionId;
  onSelectSection: (section: SectionId) => void;
  storeSector: string;
  slug: string;
  onSlugChange: (value: string) => void;
  onCheckSlug: () => void;
  checkingSlug: boolean;
  slugStatus: { checkedSlug: string; available: boolean; message: string } | null;
  uploadingBanner: boolean;
  onUploadBanner: (file: File) => void;
  onRemoveBanner: () => void;
  aiInstruction: string;
  onAiInstructionChange: (val: string) => void;
  aiConfigured?: boolean;
  aiLoading: boolean;
  aiLastSummary: string | null;
  canUndoAi: boolean;
  onRunAiAssist: (instructionOverride?: string) => void;
  onUndoAi: () => void;
}

export function CmsInspectorPanel({
  activeTab,
  onTabChange,
  config,
  onChangeConfig,
  selectedSection,
  onSelectSection,
  storeSector,
  slug,
  onSlugChange,
  onCheckSlug,
  checkingSlug,
  slugStatus,
  uploadingBanner,
  onUploadBanner,
  onRemoveBanner,
  aiInstruction,
  onAiInstructionChange,
  aiConfigured = true,
  aiLoading,
  aiLastSummary,
  canUndoAi,
  onRunAiAssist,
  onUndoAi,
}: CmsInspectorPanelProps) {
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const [newFaqQuestion, setNewFaqQuestion] = useState("");
  const [newFaqAnswer, setNewFaqAnswer] = useState("");

  const moveSection = (sectionId: SectionId, direction: -1 | 1) => {
    onChangeConfig((prev) => {
      const idx = prev.section_order.indexOf(sectionId);
      const nextIdx = idx + direction;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.section_order.length) return prev;
      const nextOrder = [...prev.section_order];
      [nextOrder[idx], nextOrder[nextIdx]] = [nextOrder[nextIdx], nextOrder[idx]];
      return { ...prev, section_order: nextOrder };
    });
  };

  const toggleSection = (sectionId: SectionId) => {
    onChangeConfig((prev) => ({
      ...prev,
      sections_enabled: {
        ...prev.sections_enabled,
        [sectionId]: !prev.sections_enabled[sectionId],
      },
    }));
  };

  const applyPreset = (preset: ThemePresetDefinition) => {
    onChangeConfig((prev) => ({
      ...prev,
      theme_preset: preset.id,
      ...preset.colors,
      announcement: {
        ...prev.announcement,
        bg_color: preset.colors.accent_color,
      },
    }));
  };

  const tabItems: Array<{ id: CmsInspectorTab; label: string; icon: React.ReactNode }> = [
    { id: "blocks", label: "Blok", icon: <Layers className="h-3.5 w-3.5" /> },
    { id: "style", label: "Gaya", icon: <Palette className="h-3.5 w-3.5" /> },
    { id: "ai", label: "AI", icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: "settings", label: "Toko", icon: <Settings2 className="h-3.5 w-3.5" /> },
  ];

  const renderSectionEditor = () => {
    switch (selectedSection) {
      case "announcement":
        return (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="cms-ann-text">Teks Pengumuman</Label>
              <Input
                id="cms-ann-text"
                value={config.announcement.text}
                onChange={(e) =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    announcement: { ...prev.announcement, text: e.target.value },
                  }))
                }
                placeholder="Teks pengumuman singkat"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cms-ann-color">Warna Latar Bar</Label>
              <div className="flex items-center gap-2">
                <input
                  id="cms-ann-color"
                  type="color"
                  value={config.announcement.bg_color}
                  onChange={(e) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      announcement: { ...prev.announcement, bg_color: e.target.value },
                    }))
                  }
                  className="h-10 w-12 cursor-pointer rounded border border-[#dcd4be] bg-[#fdf6e3] p-1"
                />
                <Input
                  value={config.announcement.bg_color}
                  onChange={(e) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      announcement: { ...prev.announcement, bg_color: e.target.value },
                    }))
                  }
                  className="h-10 flex-1 font-mono text-xs rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
            </div>
          </div>
        );

      case "hero":
        return (
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Gaya Tata Letak Hero</Label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "banner", label: "Banner Penuh" },
                    { id: "split", label: "Split 2 Kolom" },
                    { id: "centered", label: "Tengah Simetris" },
                    { id: "minimal", label: "Minimal Bersih" },
                  ] as Array<{ id: HeroLayoutId; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onChangeConfig((prev) => ({ ...prev, hero_layout: opt.id }))
                    }
                    className={`min-h-10 rounded-md border px-3 text-xs font-medium transition-colors ${
                      config.hero_layout === opt.id
                        ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                        : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Gambar Sampul Hero (Opsional)</Label>
              <input
                ref={bannerInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadBanner(file);
                  e.target.value = "";
                }}
              />
              {config.hero_image_url ? (
                <div className="space-y-2">
                  <div className="overflow-hidden rounded-md border border-[#dcd4be] aspect-[16/8] bg-[#eee8d5]">
                    <img
                      src={config.hero_image_url}
                      alt="Sampul Hero"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={uploadingBanner}
                      onClick={() => bannerInputRef.current?.click()}
                      className="min-h-9 flex-1 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs"
                    >
                      {uploadingBanner ? <Spinner size="sm" className="mr-1.5" /> : <ImagePlus className="h-3.5 w-3.5 mr-1.5" />}
                      Ganti Gambar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={uploadingBanner}
                      onClick={onRemoveBanner}
                      className="min-h-9 rounded-md border-[#be2523]/35 bg-[#fdf6e3] text-[#be2523] hover:bg-[#be2523]/10 text-xs px-3"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={uploadingBanner}
                  onClick={() => bannerInputRef.current?.click()}
                  className="min-h-10 w-full rounded-md border-dashed border-[#dcd4be] bg-[#fdf6e3] text-xs text-[#073642] hover:bg-[#eee8d5]"
                >
                  {uploadingBanner ? (
                    <>
                      <Spinner size="sm" className="mr-2" />
                      Mengunggah...
                    </>
                  ) : (
                    <>
                      <ImagePlus className="h-4 w-4 mr-2" />
                      Unggah Gambar Sampul (Maks. 5 MB)
                    </>
                  )}
                </Button>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-hero-badge">Label Kecil Atas (Opsional)</Label>
              <Input
                id="cms-hero-badge"
                value={config.hero_badge}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, hero_badge: e.target.value }))
                }
                placeholder="Label singkat"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-hero-title">Judul Utama</Label>
              <Input
                id="cms-hero-title"
                value={config.hero_title}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, hero_title: e.target.value }))
                }
                placeholder="Judul halaman"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-hero-subtitle">Subjudul</Label>
              <Textarea
                id="cms-hero-subtitle"
                rows={2}
                value={config.hero_subtitle}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, hero_subtitle: e.target.value }))
                }
                placeholder="Deskripsi singkat toko"
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-2.5 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-hero-cta">Teks Tombol Utama</Label>
              <Input
                id="cms-hero-cta"
                value={config.hero_cta_text}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, hero_cta_text: e.target.value }))
                }
                placeholder="Lihat Katalog"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>

            <Checkbox
              checked={config.show_wa_cta}
              onCheckedChange={(checked) =>
                onChangeConfig((prev) => ({ ...prev, show_wa_cta: checked }))
              }
              label="Tampilkan tombol Hubungi WhatsApp di Hero"
              className="flex w-full items-center text-xs"
            />
          </div>
        );

      case "highlights":
        return (
          <div className="space-y-3">
            {config.highlights.map((item, idx) => (
              <div
                key={idx}
                className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#586e75]">
                    Keunggulan #{idx + 1}
                  </span>
                  {config.highlights.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeConfig((prev) => ({
                          ...prev,
                          highlights: prev.highlights.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-[#be2523] hover:opacity-80"
                      aria-label="Hapus keunggulan"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <select
                    value={item.icon}
                    onChange={(e) =>
                      onChangeConfig((prev) => ({
                        ...prev,
                        highlights: prev.highlights.map((h, i) =>
                          i === idx ? { ...h, icon: e.target.value as HighlightIconId } : h
                        ),
                      }))
                    }
                    className="h-9 rounded-md border border-[#dcd4be] bg-[#fefbf3] px-2 text-xs text-[#073642]"
                  >
                    <option value="sparkles">Bintang</option>
                    <option value="clock">Cepat</option>
                    <option value="shield">Aman</option>
                    <option value="truck">Kirim</option>
                    <option value="heart">Favorit</option>
                    <option value="award">Terbaik</option>
                    <option value="star">Unggulan</option>
                  </select>
                  <Input
                    value={item.title}
                    onChange={(e) =>
                      onChangeConfig((prev) => ({
                        ...prev,
                        highlights: prev.highlights.map((h, i) =>
                          i === idx ? { ...h, title: e.target.value } : h
                        ),
                      }))
                    }
                    placeholder="Judul keunggulan"
                    className="h-9 flex-1 text-xs rounded-md bg-[#fefbf3] border-[#dcd4be]"
                  />
                </div>
                <Input
                  value={item.description}
                  onChange={(e) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      highlights: prev.highlights.map((h, i) =>
                        i === idx ? { ...h, description: e.target.value } : h
                      ),
                    }))
                  }
                  placeholder="Penjelasan singkat"
                  className="h-9 text-xs rounded-md bg-[#fefbf3] border-[#dcd4be]"
                />
              </div>
            ))}
            {config.highlights.length < 4 && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    highlights: [
                      ...prev.highlights,
                      { icon: "sparkles", title: "Keunggulan Baru", description: "Deskripsi singkat." },
                    ],
                  }))
                }
                className="min-h-9 w-full rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs"
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Tambah Keunggulan
              </Button>
            )}
          </div>
        );

      case "catalog":
        return (
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Tata Letak Kartu Produk</Label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "grid", label: "Grid" },
                    { id: "menu", label: "Menu" },
                    { id: "list", label: "Daftar" },
                  ] as Array<{ id: CatalogLayoutId; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onChangeConfig((prev) => ({ ...prev, catalog_layout: opt.id }))
                    }
                    className={`min-h-10 rounded-md border text-xs font-medium transition-colors ${
                      config.catalog_layout === opt.id
                        ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                        : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-cat-title">Judul Bagian Katalog</Label>
              <Input
                id="cms-cat-title"
                value={config.catalog_title}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, catalog_title: e.target.value }))
                }
                placeholder="Katalog Produk"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-cat-sub">Subjudul (Opsional)</Label>
              <Input
                id="cms-cat-sub"
                value={config.catalog_subtitle}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, catalog_subtitle: e.target.value }))
                }
                placeholder="Kosongkan untuk teks otomatis"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>

            <div className="space-y-2 pt-1">
              <Checkbox
                checked={config.show_search}
                onCheckedChange={(checked) =>
                  onChangeConfig((prev) => ({ ...prev, show_search: checked }))
                }
                label="Tampilkan kolom pencarian & urutkan"
                className="flex w-full items-center text-xs"
              />
              <Checkbox
                checked={config.show_categories}
                onCheckedChange={(checked) =>
                  onChangeConfig((prev) => ({ ...prev, show_categories: checked }))
                }
                label="Tampilkan tombol filter kategori & promo"
                className="flex w-full items-center text-xs"
              />
              <Checkbox
                checked={config.show_stock}
                onCheckedChange={(checked) =>
                  onChangeConfig((prev) => ({ ...prev, show_stock: checked }))
                }
                label="Tampilkan informasi sisa stok"
                className="flex w-full items-center text-xs"
              />
            </div>
          </div>
        );

      case "promo_banner":
        return (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="cms-pb-badge">Label Kecil</Label>
              <Input
                id="cms-pb-badge"
                value={config.promo_banner.badge}
                onChange={(e) =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    promo_banner: { ...prev.promo_banner, badge: e.target.value },
                  }))
                }
                placeholder="Penawaran Spesial"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cms-pb-title">Judul Banner</Label>
              <Input
                id="cms-pb-title"
                value={config.promo_banner.title}
                onChange={(e) =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    promo_banner: { ...prev.promo_banner, title: e.target.value },
                  }))
                }
                placeholder="Judul promo"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cms-pb-desc">Deskripsi</Label>
              <Textarea
                id="cms-pb-desc"
                rows={2}
                value={config.promo_banner.description}
                onChange={(e) =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    promo_banner: { ...prev.promo_banner, description: e.target.value },
                  }))
                }
                placeholder="Keterangan singkat"
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-2.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cms-pb-cta">Teks Tombol</Label>
              <Input
                id="cms-pb-cta"
                value={config.promo_banner.cta_text}
                onChange={(e) =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    promo_banner: { ...prev.promo_banner, cta_text: e.target.value },
                  }))
                }
                placeholder="Hubungi WhatsApp"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>
          </div>
        );

      case "testimonials":
        return (
          <div className="space-y-3">
            {config.testimonials.map((t, idx) => (
              <div
                key={idx}
                className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#586e75]">
                    Ulasan #{idx + 1}
                  </span>
                  {config.testimonials.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeConfig((prev) => ({
                          ...prev,
                          testimonials: prev.testimonials.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-[#be2523]"
                      aria-label="Hapus ulasan"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    value={t.name}
                    onChange={(e) =>
                      onChangeConfig((prev) => ({
                        ...prev,
                        testimonials: prev.testimonials.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder="Nama pembeli"
                    className="h-9 text-xs rounded-md bg-[#fefbf3] border-[#dcd4be]"
                  />
                  <Input
                    value={t.role}
                    onChange={(e) =>
                      onChangeConfig((prev) => ({
                        ...prev,
                        testimonials: prev.testimonials.map((item, i) =>
                          i === idx ? { ...item, role: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder="Status / kota"
                    className="h-9 text-xs rounded-md bg-[#fefbf3] border-[#dcd4be]"
                  />
                </div>
                <Textarea
                  rows={2}
                  value={t.quote}
                  onChange={(e) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      testimonials: prev.testimonials.map((item, i) =>
                        i === idx ? { ...item, quote: e.target.value } : item
                      ),
                    }))
                  }
                  placeholder="Isi ulasan"
                  className="text-xs rounded-md bg-[#fefbf3] border-[#dcd4be] p-2"
                />
              </div>
            ))}
            {config.testimonials.length < 4 && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    testimonials: [
                      ...prev.testimonials,
                      { name: "Pelanggan Baru", role: "Pembeli", quote: "Sangat memuaskan!", rating: 5 },
                    ],
                  }))
                }
                className="min-h-9 w-full rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs"
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Tambah Ulasan
              </Button>
            )}
          </div>
        );

      case "faq":
        return (
          <div className="space-y-3">
            {config.faqs.map((faq, idx) => (
              <div
                key={idx}
                className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#586e75]">
                    FAQ #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig((prev) => ({
                        ...prev,
                        faqs: prev.faqs.filter((_, i) => i !== idx),
                      }))
                    }
                    className="text-[#be2523]"
                    aria-label="Hapus FAQ"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <Input
                  value={faq.question}
                  onChange={(e) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      faqs: prev.faqs.map((item, i) =>
                        i === idx ? { ...item, question: e.target.value } : item
                      ),
                    }))
                  }
                  placeholder="Pertanyaan"
                  className="h-9 text-xs rounded-md bg-[#fefbf3] border-[#dcd4be]"
                />
                <Textarea
                  rows={2}
                  value={faq.answer}
                  onChange={(e) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      faqs: prev.faqs.map((item, i) =>
                        i === idx ? { ...item, answer: e.target.value } : item
                      ),
                    }))
                  }
                  placeholder="Jawaban"
                  className="text-xs rounded-md bg-[#fefbf3] border-[#dcd4be] p-2"
                />
              </div>
            ))}
            {config.faqs.length < 6 && (
              <div className="rounded-md border border-dashed border-[#dcd4be] bg-[#fdf6e3]/70 p-3 space-y-2">
                <Input
                  value={newFaqQuestion}
                  onChange={(e) => setNewFaqQuestion(e.target.value)}
                  placeholder="Pertanyaan baru..."
                  className="h-9 text-xs rounded-md bg-[#fefbf3] border-[#dcd4be]"
                />
                <Input
                  value={newFaqAnswer}
                  onChange={(e) => setNewFaqAnswer(e.target.value)}
                  placeholder="Jawaban singkat..."
                  className="h-9 text-xs rounded-md bg-[#fefbf3] border-[#dcd4be]"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!newFaqQuestion.trim() || !newFaqAnswer.trim()}
                  onClick={() => {
                    onChangeConfig((prev) => ({
                      ...prev,
                      faqs: [
                        ...prev.faqs,
                        { question: newFaqQuestion.trim(), answer: newFaqAnswer.trim() },
                      ],
                    }));
                    setNewFaqQuestion("");
                    setNewFaqAnswer("");
                  }}
                  className="min-h-9 w-full rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs"
                >
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                  Tambah Tanya Jawab
                </Button>
              </div>
            )}
          </div>
        );

      case "store_info":
        return (
          <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 space-y-2.5 text-xs text-[#586e75]">
            <p className="font-semibold text-[#073642]">
              Data Lokasi &amp; Jam Operasional Terhubung Otomatis
            </p>
            <p className="leading-relaxed">
              Alamat usaha, jadwal buka 7 hari, nomor WhatsApp, metode pembayaran, dan pengiriman diambil otomatis dari Pengaturan Usaha agar selalu seragam.
            </p>
            <Link
              href="/dashboard/pengaturan"
              className="inline-flex min-h-9 items-center justify-center rounded-md border border-[#dcd4be] bg-[#fefbf3] px-3 font-medium text-[#073642] hover:bg-[#eee8d5]"
            >
              Ubah di Pengaturan Usaha
            </Link>
          </div>
        );
    }
  };

  return (
    <div className="flex flex-col rounded-xl border border-[#dcd4be] bg-[#fefbf3] overflow-hidden">
      {/* Inspector Tabs */}
      <div className="grid grid-cols-4 border-b border-[#dcd4be] bg-[#eee8d5]/60 p-1.5 gap-1">
        {tabItems.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`min-h-10 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                active
                  ? "bg-[#073642] text-[#fdf6e3]"
                  : "text-[#586e75] hover:bg-[#fdf6e3] hover:text-[#073642]"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Inspector Body */}
      <div className="p-4 space-y-5 max-h-[680px] overflow-y-auto">
        {activeTab === "blocks" && (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                  Urutan &amp; Blok Halaman
                </p>
                <span className="text-[11px] text-[#586e75]">Klik blok untuk edit</span>
              </div>
              <div className="space-y-1.5">
                {config.section_order.map((sectionId, idx) => {
                  const enabled = config.sections_enabled[sectionId];
                  const isSelected = selectedSection === sectionId;
                  return (
                    <div
                      key={sectionId}
                      className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 transition-colors ${
                        isSelected
                          ? "border-[#b54012] bg-[#b54012]/8"
                          : "border-[#dcd4be] bg-[#fdf6e3]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectSection(sectionId)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={`text-xs font-semibold truncate ${
                            enabled ? "text-[#073642]" : "text-[#586e75] line-through"
                          }`}
                        >
                          {SECTION_META[sectionId].label}
                        </p>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveSection(sectionId, -1)}
                          className="flex h-7 w-7 items-center justify-center rounded text-[#586e75] hover:bg-[#eee8d5] disabled:opacity-30"
                          aria-label="Naikkan blok"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === config.section_order.length - 1}
                          onClick={() => moveSection(sectionId, 1)}
                          className="flex h-7 w-7 items-center justify-center rounded text-[#586e75] hover:bg-[#eee8d5] disabled:opacity-30"
                          aria-label="Turunkan blok"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSection(sectionId)}
                          className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                            enabled
                              ? "text-[#1b6e68] hover:bg-[#1b6e68]/10"
                              : "text-[#586e75]/60 hover:bg-[#eee8d5]"
                          }`}
                          aria-label={enabled ? "Sembunyikan blok" : "Tampilkan blok"}
                        >
                          {enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[#dcd4be] pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#073642]">
                    Edit: {SECTION_META[selectedSection].label}
                  </p>
                  <p className="text-[11px] text-[#586e75]">
                    {SECTION_META[selectedSection].description}
                  </p>
                </div>
              </div>
              {renderSectionEditor()}
            </div>
          </>
        )}

        {activeTab === "style" && (
          <div className="space-y-5">
            <div className="space-y-2">
              <Label>Preset Tema Desain</Label>
              <div className="space-y-2">
                {CMS_THEME_PRESETS.map((preset) => {
                  const selected = config.theme_preset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`w-full rounded-md border p-3 text-left transition-colors ${
                        selected
                          ? "border-[#b54012] bg-[#b54012]/8"
                          : "border-[#dcd4be] bg-[#fdf6e3] hover:bg-[#eee8d5]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#073642]">
                            {preset.name}
                          </span>
                          {selected && <Check className="h-3.5 w-3.5 text-[#b54012]" />}
                        </div>
                        <div className="flex items-center gap-1">
                          {[
                            preset.colors.primary_color,
                            preset.colors.accent_color,
                            preset.colors.background_color,
                            preset.colors.surface_color,
                          ].map((hex, i) => (
                            <span
                              key={i}
                              className="h-4 w-4 rounded-sm border border-black/15"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </div>
                      <p className="mt-1 text-[11px] text-[#586e75]">{preset.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 border-t border-[#dcd4be] pt-4">
              <Label>Warna Kustom</Label>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { key: "primary_color", label: "Utama" },
                    { key: "accent_color", label: "Aksen" },
                    { key: "background_color", label: "Latar" },
                    { key: "surface_color", label: "Kartu" },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2 rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-2.5 py-2"
                  >
                    <span className="text-xs text-[#073642]">{item.label}</span>
                    <input
                      type="color"
                      value={config[item.key]}
                      onChange={(e) =>
                        onChangeConfig((prev) => ({
                          ...prev,
                          [item.key]: e.target.value,
                        }))
                      }
                      className="h-7 w-9 cursor-pointer rounded border border-[#dcd4be] bg-transparent"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-[#dcd4be] pt-4">
              <Label>Gaya Huruf (Tipografi)</Label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "poppins", label: "Modern" },
                    { id: "serif_classic", label: "Elegan" },
                    { id: "mono_studio", label: "Studio" },
                  ] as Array<{ id: FontFamilyId; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onChangeConfig((prev) => ({ ...prev, font_family: f.id }))}
                    className={`min-h-10 rounded-md border text-xs font-medium ${
                      config.font_family === f.id
                        ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                        : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-[#dcd4be] pt-4">
              <div className="space-y-1.5">
                <Label>Sudut Kartu</Label>
                <div className="flex flex-col gap-1.5">
                  {(
                    [
                      { id: "sharp", label: "Tegas" },
                      { id: "medium", label: "Sedang" },
                      { id: "rounded", label: "Membulat" },
                    ] as Array<{ id: CornerRadiusId; label: string }>
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onChangeConfig((prev) => ({ ...prev, corner_radius: r.id }))}
                      className={`min-h-9 rounded-md border text-xs font-medium ${
                        config.corner_radius === r.id
                          ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                          : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Gaya Kartu</Label>
                <div className="flex flex-col gap-1.5">
                  {(
                    [
                      { id: "bordered", label: "Bergaris" },
                      { id: "elevated", label: "Bayangan" },
                      { id: "flat", label: "Datar" },
                    ] as Array<{ id: CardStyleId; label: string }>
                  ).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onChangeConfig((prev) => ({ ...prev, card_style: c.id }))}
                      className={`min-h-9 rounded-md border text-xs font-medium ${
                        config.card_style === c.id
                          ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                          : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === "ai" && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3] p-3.5 space-y-1.5">
              <p className="text-xs font-semibold text-[#073642] flex items-center gap-1.5">
                <Wand2 className="h-4 w-4 text-[#b54012]" />
                Kolaborasi Desain dengan AI
              </p>
              <p className="text-[11px] text-[#586e75] leading-relaxed">
                Jelaskan tampilan yang Anda mau dalam bahasa biasa. AI akan mengubah desain langsung di canvas, lalu Anda tetap bebas mengedit manual blok mana saja.
              </p>
            </div>

            <div className="space-y-2">
              {!aiConfigured && (
                <div className="rounded-md border border-[#856400]/35 bg-[#856400]/10 p-3 text-xs text-[#073642] space-y-1">
                  <p className="font-semibold">Kolaborasi AI belum aktif</p>
                  <p className="text-[11px] text-[#586e75]">
                    Atur penyedia AI terlebih dahulu di{" "}
                    <a
                      href="/dashboard/pengaturan?tab=usaha&kategori=integrasi"
                      className="font-semibold text-[#b54012] underline"
                    >
                      Pengaturan Usaha
                    </a>
                    . Anda tetap dapat mengedit seluruh bagian desain secara manual di tab Blok &amp; Tampilan.
                  </p>
                </div>
              )}
              <Label htmlFor="cms-ai-prompt">Arahan Desain untuk AI</Label>
              <Textarea
                id="cms-ai-prompt"
                rows={3}
                disabled={!aiConfigured || aiLoading}
                value={aiInstruction}
                onChange={(e) => onAiInstructionChange(e.target.value)}
                placeholder={
                  aiConfigured
                    ? "Tulis gaya, warna, atau blok yang diinginkan..."
                    : "Atur penyedia AI terlebih dahulu untuk memberi instruksi desain..."
                }
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3 text-xs disabled:opacity-60"
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  disabled={!aiConfigured || aiLoading || aiInstruction.trim().length < 3}
                  onClick={() => onRunAiAssist()}
                  className="min-h-10 flex-1 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90 text-xs"
                >
                  {aiLoading ? (
                    <>
                      <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                      Menyusun desain...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                      Terapkan dengan AI
                    </>
                  )}
                </Button>
                {canUndoAi && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={aiLoading}
                    onClick={onUndoAi}
                    className="min-h-10 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs px-3"
                    title="Urungkan perubahan AI terakhir"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            {aiLastSummary && (
              <div className="rounded-md border border-[#1b6e68]/30 bg-[#1b6e68]/10 p-3 text-xs text-[#073642] leading-relaxed">
                {aiLastSummary}
              </div>
            )}

            <div className="space-y-2 border-t border-[#dcd4be] pt-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#586e75]">
                Contoh Ide Cepat
              </p>
              <div className="space-y-1.5">
                {AI_QUICK_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    disabled={!aiConfigured || aiLoading}
                    onClick={() => onRunAiAssist(idea)}
                    className="w-full rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3 py-2 text-left text-xs text-[#073642] hover:bg-[#eee8d5] disabled:opacity-50"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === "settings" && (
          <div className="space-y-4">
            <div className="rounded-md border border-[#dcd4be] bg-[#eee8d5]/60 p-3 space-y-1">
              <p className="text-[11px] uppercase tracking-wide font-semibold text-[#586e75]">
                Sektor Usaha (Terkunci)
              </p>
              <p className="text-sm font-semibold text-[#073642]">
                {SECTOR_LABELS[storeSector] || storeSector}
              </p>
              <p className="text-[11px] text-[#586e75]">
                Sektor dan jam operasional diatur di{" "}
                <Link href="/dashboard/pengaturan" className="underline font-medium text-[#b54012]">
                  Pengaturan Usaha
                </Link>
                .
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-slug-input">Alamat Toko (Slug)</Label>
              <div className="flex gap-2">
                <div className="flex flex-1 items-center rounded-md border border-[#dcd4be] bg-[#fdf6e3] overflow-hidden">
                  <span className="px-2.5 text-xs text-[#586e75] bg-[#eee8d5]/70 h-10 inline-flex items-center border-r border-[#dcd4be] shrink-0">
                    /toko/
                  </span>
                  <input
                    id="cms-slug-input"
                    type="text"
                    value={slug}
                    onChange={(e) => onSlugChange(e.target.value)}
                    placeholder="nama-toko"
                    className="h-10 w-full bg-transparent px-2.5 text-xs font-mono text-[#073642] outline-none"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={checkingSlug}
                  onClick={onCheckSlug}
                  className="min-h-10 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs px-3 shrink-0"
                >
                  {checkingSlug ? <Spinner size="sm" /> : "Cek"}
                </Button>
              </div>
              {slugStatus && (
                <p
                  className={`text-[11px] ${
                    slugStatus.available ? "text-[#596b00]" : "text-[#be2523]"
                  }`}
                >
                  {slugStatus.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5 border-t border-[#dcd4be] pt-3.5">
              <Label htmlFor="cms-footer-note">Catatan Tambahan Footer</Label>
              <Input
                id="cms-footer-note"
                value={config.footer_note}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, footer_note: e.target.value }))
                }
                placeholder="Slogan atau catatan singkat"
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be] text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-ig">Tautan Instagram (Opsional)</Label>
              <Input
                id="cms-ig"
                value={config.instagram_url}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, instagram_url: e.target.value }))
                }
                placeholder="https://instagram.com/..."
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be] text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cms-tiktok">Tautan TikTok (Opsional)</Label>
              <Input
                id="cms-tiktok"
                value={config.tiktok_url}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, tiktok_url: e.target.value }))
                }
                placeholder="https://tiktok.com/@..."
                className="h-10 rounded-md bg-[#fdf6e3] border-[#dcd4be] text-xs"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
