import type { PublicStoreProfile } from "@/lib/api";

export type ThemePresetId =
  | "solarized"
  | "modern_light"
  | "espresso_dark"
  | "sage_cream"
  | "editorial";

export type FontFamilyId = "poppins" | "serif_classic" | "mono_studio";
export type CornerRadiusId = "sharp" | "medium" | "rounded";
export type CardStyleId = "bordered" | "elevated" | "flat";
export type HeroLayoutId = "banner" | "split" | "centered" | "minimal";
export type CatalogLayoutId = "grid" | "menu" | "list";

export type SectionId =
  | "announcement"
  | "hero"
  | "highlights"
  | "catalog"
  | "promo_banner"
  | "testimonials"
  | "faq"
  | "store_info";

export type HighlightIconId =
  | "sparkles"
  | "clock"
  | "shield"
  | "truck"
  | "heart"
  | "award"
  | "star";

export interface HighlightItem {
  icon: HighlightIconId;
  title: string;
  description: string;
}

export interface TestimonialItem {
  name: string;
  role: string;
  quote: string;
  rating: number;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface StorefrontCmsConfig {
  template_type: string;
  theme_preset: ThemePresetId;
  primary_color: string;
  accent_color: string;
  background_color: string;
  surface_color: string;
  text_color: string;
  muted_color: string;
  border_color: string;
  font_family: FontFamilyId;
  corner_radius: CornerRadiusId;
  card_style: CardStyleId;
  hero_layout: HeroLayoutId;
  hero_badge: string;
  hero_title: string;
  hero_subtitle: string;
  hero_image_url: string | null;
  hero_cta_text: string;
  show_wa_cta: boolean;
  catalog_layout: CatalogLayoutId;
  catalog_title: string;
  catalog_subtitle: string;
  show_search: boolean;
  show_categories: boolean;
  show_stock: boolean;
  section_order: SectionId[];
  sections_enabled: Record<SectionId, boolean>;
  announcement: {
    text: string;
    bg_color: string;
  };
  highlights: HighlightItem[];
  promo_banner: {
    badge: string;
    title: string;
    description: string;
    cta_text: string;
  };
  testimonials: TestimonialItem[];
  faqs: FaqItem[];
  footer_note: string;
  instagram_url: string;
  tiktok_url: string;
}

export const DEFAULT_SECTION_ORDER: SectionId[] = [
  "announcement",
  "hero",
  "highlights",
  "catalog",
  "promo_banner",
  "testimonials",
  "faq",
  "store_info",
];

export const SECTION_META: Record<SectionId, { label: string; description: string }> = {
  announcement: {
    label: "Bar Pengumuman",
    description: "Pita info singkat di bagian paling atas halaman toko.",
  },
  hero: {
    label: "Bagian Hero",
    description: "Judul utama, subjudul, gambar sampul, dan tombol ajakan.",
  },
  highlights: {
    label: "Keunggulan Usaha",
    description: "Sorotan nilai jual utama toko dalam bentuk kartu ringkas.",
  },
  catalog: {
    label: "Katalog / Menu",
    description: "Daftar produk, menu, atau layanan aktif beserta pencarian.",
  },
  promo_banner: {
    label: "Banner Promo",
    description: "Blok ajakan khusus untuk promo atau konsultasi cepat.",
  },
  testimonials: {
    label: "Ulasan Pelanggan",
    description: "Testimoni pembeli untuk menambah kepercayaan pengunjung.",
  },
  faq: {
    label: "Pertanyaan Umum",
    description: "Daftar tanya jawab singkat agar pembeli cepat paham.",
  },
  store_info: {
    label: "Info & Jam Buka",
    description: "Lokasi, jadwal operasional, pembayaran, dan pengiriman toko.",
  },
};

export interface ThemePresetDefinition {
  id: ThemePresetId;
  name: string;
  description: string;
  colors: {
    primary_color: string;
    accent_color: string;
    background_color: string;
    surface_color: string;
    text_color: string;
    muted_color: string;
    border_color: string;
  };
}

export const CMS_THEME_PRESETS: ThemePresetDefinition[] = [
  {
    id: "solarized",
    name: "Hangat Lokal",
    description: "Nuansa krem hangat yang ramah dan nyaman dibaca.",
    colors: {
      primary_color: "#073642",
      accent_color: "#b54012",
      background_color: "#fdf6e3",
      surface_color: "#fefbf3",
      text_color: "#073642",
      muted_color: "#586e75",
      border_color: "#dcd4be",
    },
  },
  {
    id: "modern_light",
    name: "Bersih Modern",
    description: "Putih minimalis dengan aksen gelap tegas.",
    colors: {
      primary_color: "#111827",
      accent_color: "#0f766e",
      background_color: "#f8fafc",
      surface_color: "#ffffff",
      text_color: "#0f172a",
      muted_color: "#475569",
      border_color: "#e2e8f0",
    },
  },
  {
    id: "espresso_dark",
    name: "Kafe Gelap",
    description: "Latar gelap elegan dengan sentuhan warna amber.",
    colors: {
      primary_color: "#1c1917",
      accent_color: "#d97706",
      background_color: "#141210",
      surface_color: "#1f1b18",
      text_color: "#faf5ef",
      muted_color: "#c7bbb0",
      border_color: "#362f2a",
    },
  },
  {
    id: "sage_cream",
    name: "Pastel Lembut",
    description: "Hijau sage alami yang segar untuk kuliner atau kriya.",
    colors: {
      primary_color: "#2f4f46",
      accent_color: "#b45309",
      background_color: "#f4f6f1",
      surface_color: "#fbfcf9",
      text_color: "#1d2d28",
      muted_color: "#52665f",
      border_color: "#d3ddd6",
    },
  },
  {
    id: "editorial",
    name: "Editorial Butik",
    description: "Kontras tajam ala katalog butik berkelas.",
    colors: {
      primary_color: "#7c2d12",
      accent_color: "#1d4ed8",
      background_color: "#faf7f2",
      surface_color: "#ffffff",
      text_color: "#18181b",
      muted_color: "#52525b",
      border_color: "#d4d4d8",
    },
  },
];

export function getPresetById(id: string | undefined): ThemePresetDefinition {
  return CMS_THEME_PRESETS.find((p) => p.id === id) || CMS_THEME_PRESETS[0];
}

function readHex(raw: unknown, fallback: string): string {
  if (typeof raw === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return fallback;
}

function readText(raw: unknown, fallback: string): string {
  return typeof raw === "string" ? raw : fallback;
}

export function getContrastTextColor(hexColor: string): string {
  const clean = hexColor.replace("#", "");
  if (clean.length !== 6) return "#fdf6e3";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#111827" : "#fdf6e3";
}

export function getDefaultCatalogLayout(sector: string): CatalogLayoutId {
  if (sector === "kuliner") return "menu";
  if (sector === "jasa") return "list";
  return "grid";
}

export function getDefaultCatalogHeading(sector: string): string {
  if (sector === "kuliner") return "Daftar Menu";
  if (sector === "jasa") return "Daftar Layanan";
  return "Katalog Produk";
}

export function normalizeCmsConfig(
  rawConfig: Record<string, unknown> | null | undefined,
  store: Pick<PublicStoreProfile, "name" | "sector" | "description">
): StorefrontCmsConfig {
  const raw = rawConfig && typeof rawConfig === "object" ? rawConfig : {};
  const preset = getPresetById(typeof raw.theme_preset === "string" ? raw.theme_preset : "solarized");

  const defaultPrimary =
    typeof raw.primary_color === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.primary_color)
      ? raw.primary_color.toLowerCase()
      : preset.colors.primary_color;

  const fontRaw = typeof raw.font_family === "string" ? raw.font_family : "poppins";
  const fontFamily: FontFamilyId =
    fontRaw === "serif_classic" || fontRaw === "mono_studio" ? fontRaw : "poppins";

  const radiusRaw = typeof raw.corner_radius === "string" ? raw.corner_radius : "medium";
  const cornerRadius: CornerRadiusId =
    radiusRaw === "sharp" || radiusRaw === "rounded" ? radiusRaw : "medium";

  const cardRaw = typeof raw.card_style === "string" ? raw.card_style : "bordered";
  const cardStyle: CardStyleId =
    cardRaw === "elevated" || cardRaw === "flat" ? cardRaw : "bordered";

  const heroRaw = typeof raw.hero_layout === "string" ? raw.hero_layout : "banner";
  const heroLayout: HeroLayoutId =
    heroRaw === "split" || heroRaw === "centered" || heroRaw === "minimal" ? heroRaw : "banner";

  const catRaw =
    typeof raw.catalog_layout === "string"
      ? raw.catalog_layout
      : getDefaultCatalogLayout(store.sector);
  const catalogLayout: CatalogLayoutId =
    catRaw === "grid" || catRaw === "menu" || catRaw === "list"
      ? catRaw
      : getDefaultCatalogLayout(store.sector);

  const rawOrder = Array.isArray(raw.section_order) ? raw.section_order : [];
  const sectionOrder: SectionId[] = [];
  for (const item of rawOrder) {
    if (
      typeof item === "string" &&
      (DEFAULT_SECTION_ORDER as string[]).includes(item) &&
      !sectionOrder.includes(item as SectionId)
    ) {
      sectionOrder.push(item as SectionId);
    }
  }
  for (const fallbackSection of DEFAULT_SECTION_ORDER) {
    if (!sectionOrder.includes(fallbackSection)) {
      sectionOrder.push(fallbackSection);
    }
  }

  const rawEnabled =
    raw.sections_enabled && typeof raw.sections_enabled === "object"
      ? (raw.sections_enabled as Record<string, unknown>)
      : {};
  const sectionsEnabled: Record<SectionId, boolean> = {
    announcement: typeof rawEnabled.announcement === "boolean" ? rawEnabled.announcement : false,
    hero: typeof rawEnabled.hero === "boolean" ? rawEnabled.hero : true,
    highlights: typeof rawEnabled.highlights === "boolean" ? rawEnabled.highlights : false,
    catalog: typeof rawEnabled.catalog === "boolean" ? rawEnabled.catalog : true,
    promo_banner: typeof rawEnabled.promo_banner === "boolean" ? rawEnabled.promo_banner : false,
    testimonials: typeof rawEnabled.testimonials === "boolean" ? rawEnabled.testimonials : false,
    faq: typeof rawEnabled.faq === "boolean" ? rawEnabled.faq : false,
    store_info: typeof rawEnabled.store_info === "boolean" ? rawEnabled.store_info : true,
  };

  const rawAnn =
    raw.announcement && typeof raw.announcement === "object"
      ? (raw.announcement as Record<string, unknown>)
      : {};
  const accentColor = readHex(raw.accent_color, preset.colors.accent_color);

  const defaultHighlights: HighlightItem[] = [
    {
      icon: "sparkles",
      title: "Kualitas Terjaga",
      description: `Setiap pesanan di ${store.name} disiapkan dengan teliti.`,
    },
    {
      icon: "clock",
      title: "Respon Cepat",
      description: "Pesanan langsung kami konfirmasi pada jam operasional.",
    },
    {
      icon: "shield",
      title: "Transaksi Langsung",
      description: "Terhubung langsung dengan pemilik usaha tanpa perantara.",
    },
  ];

  const highlights: HighlightItem[] = Array.isArray(raw.highlights) && raw.highlights.length > 0
    ? raw.highlights
        .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === "object"))
        .slice(0, 4)
        .map((h) => ({
          icon:
            typeof h.icon === "string" &&
            ["sparkles", "clock", "shield", "truck", "heart", "award", "star"].includes(h.icon)
              ? (h.icon as HighlightIconId)
              : "sparkles",
          title: readText(h.title, "Keunggulan"),
          description: readText(h.description, ""),
        }))
    : defaultHighlights;

  const rawPromo =
    raw.promo_banner && typeof raw.promo_banner === "object"
      ? (raw.promo_banner as Record<string, unknown>)
      : {};

  const defaultTestimonials: TestimonialItem[] = [
    {
      name: "Rina W.",
      role: "Pelanggan Tetap",
      quote: `Pelayanan ${store.name} ramah sekali dan kualitasnya selalu konsisten.`,
      rating: 5,
    },
    {
      name: "Budi S.",
      role: "Pembeli Lokal",
      quote: "Pemesanan lewat halaman toko web praktis, cepat direspon via WhatsApp.",
      rating: 5,
    },
  ];
  const testimonials: TestimonialItem[] =
    Array.isArray(raw.testimonials) && raw.testimonials.length > 0
      ? raw.testimonials
          .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
          .slice(0, 4)
          .map((t) => ({
            name: readText(t.name, "Pelanggan"),
            role: readText(t.role, "Pembeli"),
            quote: readText(t.quote, ""),
            rating:
              typeof t.rating === "number" ? Math.max(1, Math.min(5, Math.round(t.rating))) : 5,
          }))
      : defaultTestimonials;

  const defaultFaqs: FaqItem[] = [
    {
      question: `Bagaimana cara memesan di ${store.name}?`,
      answer:
        "Pilih item yang diinginkan, tambahkan ke keranjang, lalu lengkapi nama dan konfirmasi pesanan Anda.",
    },
    {
      question: "Apakah stok di halaman toko selalu terbaru?",
      answer:
        "Ya, ketersediaan dan harga terhubung langsung dengan katalog aktif kami.",
    },
  ];
  const faqs: FaqItem[] =
    Array.isArray(raw.faqs) && raw.faqs.length > 0
      ? raw.faqs
          .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === "object"))
          .slice(0, 6)
          .map((f) => ({
            question: readText(f.question, ""),
            answer: readText(f.answer, ""),
          }))
          .filter((f) => f.question.trim().length > 0)
      : defaultFaqs;

  const defaultCatalogHeading = getDefaultCatalogHeading(store.sector);

  return {
    template_type: store.sector,
    theme_preset: preset.id,
    primary_color: defaultPrimary,
    accent_color: accentColor,
    background_color: readHex(raw.background_color, preset.colors.background_color),
    surface_color: readHex(raw.surface_color, preset.colors.surface_color),
    text_color: readHex(raw.text_color, preset.colors.text_color),
    muted_color: readHex(raw.muted_color, preset.colors.muted_color),
    border_color: readHex(raw.border_color, preset.colors.border_color),
    font_family: fontFamily,
    corner_radius: cornerRadius,
    card_style: cardStyle,
    hero_layout: heroLayout,
    hero_badge: readText(raw.hero_badge, ""),
    hero_title:
      readText(raw.hero_title, "").trim() || `Selamat Datang di ${store.name}`,
    hero_subtitle:
      readText(raw.hero_subtitle, "").trim() ||
      readText(raw.tagline, "").trim() ||
      store.description ||
      "Produk dan layanan pilihan terbaik dari usaha kami.",
    hero_image_url:
      typeof raw.hero_image_url === "string" && raw.hero_image_url.trim()
        ? raw.hero_image_url.trim()
        : null,
    hero_cta_text:
      readText(raw.hero_cta_text, "").trim() || `Lihat ${defaultCatalogHeading}`,
    show_wa_cta: typeof raw.show_wa_cta === "boolean" ? raw.show_wa_cta : true,
    catalog_layout: catalogLayout,
    catalog_title: readText(raw.catalog_title, "").trim() || defaultCatalogHeading,
    catalog_subtitle: readText(raw.catalog_subtitle, ""),
    show_search: typeof raw.show_search === "boolean" ? raw.show_search : true,
    show_categories: typeof raw.show_categories === "boolean" ? raw.show_categories : true,
    show_stock: typeof raw.show_stock === "boolean" ? raw.show_stock : true,
    section_order: sectionOrder,
    sections_enabled: sectionsEnabled,
    announcement: {
      text:
        readText(rawAnn.text, "").trim() ||
        `Selamat datang di toko web resmi ${store.name}. Pesan praktis langsung dari sini!`,
      bg_color: readHex(rawAnn.bg_color, accentColor),
    },
    highlights,
    promo_banner: {
      badge: readText(rawPromo.badge, "Penawaran Spesial"),
      title: readText(rawPromo.title, `Pesan Mudah di ${store.name}`),
      description: readText(
        rawPromo.description,
        "Butuh pesanan khusus atau tanya stok terbaru? Hubungi kami langsung lewat WhatsApp."
      ),
      cta_text: readText(rawPromo.cta_text, "Hubungi WhatsApp"),
    },
    testimonials,
    faqs,
    footer_note: readText(raw.footer_note, ""),
    instagram_url: readText(raw.instagram_url, ""),
    tiktok_url: readText(raw.tiktok_url, ""),
  };
}
