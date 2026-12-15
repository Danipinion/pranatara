import copy
import json
import logging
import re
import time
from typing import Any

from sqlalchemy.orm import Session

from app.models.models import Product, Store
from app.services.agent_guardrails import (
    moderate_text_output,
    sanitize_context_for_prompt,
    whitelist_theme_config,
)
from app.services.agent_telemetry import estimate_tokens, record_agent_trace
from app.services.ai_provider import build_store_llm

logger = logging.getLogger(__name__)

VALID_SECTIONS = [
    "announcement",
    "hero",
    "highlights",
    "catalog",
    "promo_banner",
    "testimonials",
    "faq",
    "store_info",
]

THEME_PRESETS: dict[str, dict[str, str]] = {
    "solarized": {
        "theme_preset": "solarized",
        "primary_color": "#073642",
        "accent_color": "#b54012",
        "background_color": "#fdf6e3",
        "surface_color": "#fefbf3",
        "text_color": "#073642",
        "muted_color": "#586e75",
        "border_color": "#dcd4be",
    },
    "modern_light": {
        "theme_preset": "modern_light",
        "primary_color": "#111827",
        "accent_color": "#0f766e",
        "background_color": "#f8fafc",
        "surface_color": "#ffffff",
        "text_color": "#0f172a",
        "muted_color": "#475569",
        "border_color": "#e2e8f0",
    },
    "espresso_dark": {
        "theme_preset": "espresso_dark",
        "primary_color": "#1c1917",
        "accent_color": "#d97706",
        "background_color": "#141210",
        "surface_color": "#1f1b18",
        "text_color": "#faf5ef",
        "muted_color": "#c7bbb0",
        "border_color": "#362f2a",
    },
    "sage_cream": {
        "theme_preset": "sage_cream",
        "primary_color": "#2f4f46",
        "accent_color": "#b45309",
        "background_color": "#f4f6f1",
        "surface_color": "#fbfcf9",
        "text_color": "#1d2d28",
        "muted_color": "#52665f",
        "border_color": "#d3ddd6",
    },
    "editorial": {
        "theme_preset": "editorial",
        "primary_color": "#7c2d12",
        "accent_color": "#1d4ed8",
        "background_color": "#faf7f2",
        "surface_color": "#ffffff",
        "text_color": "#18181b",
        "muted_color": "#52525b",
        "border_color": "#d4d4d8",
    },
}

SECTION_LABELS_ID = {
    "announcement": "Bar Pengumuman",
    "hero": "Bagian Hero",
    "highlights": "Blok Keunggulan",
    "catalog": "Blok Katalog",
    "promo_banner": "Banner Promo",
    "testimonials": "Blok Ulasan",
    "faq": "Blok FAQ",
    "store_info": "Blok Info Toko",
    "theme": "Tema & Warna",
}


def _clean_text(value: str) -> str:
    return value.replace("\u2014", ", ").replace("\u2013", "-").strip()


def _sanitize_hex(value: Any, fallback: str) -> str:
    if isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value.strip()):
        return value.strip().lower()
    return fallback


def _merge_and_sanitize_config(
    base_config: dict[str, Any],
    patch: dict[str, Any],
    store_sector: str,
) -> dict[str, Any]:
    merged = copy.deepcopy(base_config or {})

    if not isinstance(patch, dict):
        merged["template_type"] = store_sector
        return merged

    # If patch selects a known preset, seed its palette before applying explicit color overrides
    preset_key = patch.get("theme_preset")
    if isinstance(preset_key, str) and preset_key in THEME_PRESETS:
        merged.update(THEME_PRESETS[preset_key])

    color_fields = (
        "primary_color",
        "accent_color",
        "background_color",
        "surface_color",
        "text_color",
        "muted_color",
        "border_color",
    )
    for cf in color_fields:
        if cf in patch:
            merged[cf] = _sanitize_hex(patch[cf], str(merged.get(cf) or "#073642"))

    enum_fields = {
        "font_family": {"poppins", "serif_classic", "mono_studio"},
        "corner_radius": {"sharp", "medium", "rounded"},
        "card_style": {"bordered", "elevated", "flat"},
        "hero_layout": {"banner", "split", "centered", "minimal"},
        "catalog_layout": {"grid", "menu", "list"},
    }
    for ef, allowed in enum_fields.items():
        val = patch.get(ef)
        if isinstance(val, str) and val in allowed:
            merged[ef] = val

    str_fields = (
        "hero_badge",
        "hero_title",
        "hero_subtitle",
        "hero_cta_text",
        "catalog_title",
        "catalog_subtitle",
        "footer_note",
        "instagram_url",
        "tiktok_url",
    )
    for sf in str_fields:
        if sf in patch and isinstance(patch[sf], str):
            merged[sf] = _clean_text(patch[sf])[:300]

    bool_fields = ("show_wa_cta", "show_search", "show_categories", "show_stock")
    for bf in bool_fields:
        if bf in patch and isinstance(patch[bf], bool):
            merged[bf] = patch[bf]

    if isinstance(patch.get("section_order"), list):
        order = [s for s in patch["section_order"] if isinstance(s, str) and s in VALID_SECTIONS]
        for s in VALID_SECTIONS:
            if s not in order:
                order.append(s)
        merged["section_order"] = order

    if isinstance(patch.get("sections_enabled"), dict):
        cur_enabled = dict(merged.get("sections_enabled") or {})
        for k, v in patch["sections_enabled"].items():
            if k in VALID_SECTIONS and isinstance(v, bool):
                cur_enabled[k] = v
        merged["sections_enabled"] = cur_enabled

    if isinstance(patch.get("announcement"), dict):
        cur_ann = dict(merged.get("announcement") or {})
        if isinstance(patch["announcement"].get("text"), str):
            cur_ann["text"] = _clean_text(patch["announcement"]["text"])[:200]
        if "bg_color" in patch["announcement"]:
            cur_ann["bg_color"] = _sanitize_hex(
                patch["announcement"]["bg_color"],
                str(cur_ann.get("bg_color") or merged.get("accent_color") or "#b54012"),
            )
        merged["announcement"] = cur_ann

    if isinstance(patch.get("promo_banner"), dict):
        cur_pb = dict(merged.get("promo_banner") or {})
        for key in ("badge", "title", "description", "cta_text"):
            if isinstance(patch["promo_banner"].get(key), str):
                cur_pb[key] = _clean_text(patch["promo_banner"][key])[:240]
        merged["promo_banner"] = cur_pb

    if isinstance(patch.get("highlights"), list):
        cleaned_hl: list[dict[str, str]] = []
        allowed_icons = {"sparkles", "clock", "shield", "truck", "heart", "award", "star"}
        for item in patch["highlights"][:4]:
            if not isinstance(item, dict):
                continue
            title = _clean_text(str(item.get("title") or ""))[:80]
            desc = _clean_text(str(item.get("description") or ""))[:180]
            icon = str(item.get("icon") or "sparkles").strip().lower()
            if icon not in allowed_icons:
                icon = "sparkles"
            if title:
                cleaned_hl.append({"icon": icon, "title": title, "description": desc})
        if cleaned_hl:
            merged["highlights"] = cleaned_hl

    if isinstance(patch.get("testimonials"), list):
        cleaned_t: list[dict[str, Any]] = []
        for item in patch["testimonials"][:4]:
            if not isinstance(item, dict):
                continue
            name = _clean_text(str(item.get("name") or ""))[:60]
            role = _clean_text(str(item.get("role") or "Pelanggan"))[:60]
            quote = _clean_text(str(item.get("quote") or ""))[:260]
            try:
                rating = max(1, min(5, int(item.get("rating", 5))))
            except (TypeError, ValueError):
                rating = 5
            if name and quote:
                cleaned_t.append({"name": name, "role": role, "quote": quote, "rating": rating})
        if cleaned_t:
            merged["testimonials"] = cleaned_t

    if isinstance(patch.get("faqs"), list):
        cleaned_faq: list[dict[str, str]] = []
        for item in patch["faqs"][:6]:
            if not isinstance(item, dict):
                continue
            q = _clean_text(str(item.get("question") or ""))[:180]
            a = _clean_text(str(item.get("answer") or ""))[:360]
            if q and a:
                cleaned_faq.append({"question": q, "answer": a})
        if cleaned_faq:
            merged["faqs"] = cleaned_faq

    # Sector template is always locked to store.sector
    merged["template_type"] = store_sector
    return merged


def _rule_based_cms_patch(
    store: Store,
    products: list[Product],
    current_config: dict[str, Any],
    instruction: str,
) -> tuple[dict[str, Any], str, list[str]]:
    q = instruction.lower()
    patch: dict[str, Any] = {}
    sections_enabled = dict(current_config.get("sections_enabled") or {})
    changed: list[str] = []
    notes: list[str] = []

    # 1. Theme preset detection
    if any(k in q for k in ("gelap", "dark", "hitam", "espresso", "malam", "mewah")):
        patch["theme_preset"] = "espresso_dark"
        changed.append("theme")
        notes.append("mengubah tema ke gaya Kafe Gelap")
    elif any(k in q for k in ("putih", "minimalis", "bersih", "clean", "modern")):
        patch["theme_preset"] = "modern_light"
        changed.append("theme")
        notes.append("mengubah tema ke gaya Bersih Modern")
    elif any(k in q for k in ("pastel", "hijau", "sage", "lembut", "alami", "natural")):
        patch["theme_preset"] = "sage_cream"
        changed.append("theme")
        notes.append("mengubah tema ke gaya Pastel Lembut")
    elif any(k in q for k in ("editorial", "butik", "klasik", "majalah", "elegan")):
        patch["theme_preset"] = "editorial"
        patch["font_family"] = "serif_classic"
        changed.append("theme")
        notes.append("mengubah tema ke gaya Editorial Elegan dengan huruf serif")
    elif any(k in q for k in ("hangat", "solarized", "krem")):
        patch["theme_preset"] = "solarized"
        changed.append("theme")
        notes.append("mengubah tema ke gaya Hangat Lokal")

    # 2. Hero layout
    if "split" in q or "kiri kanan" in q or "dua kolom" in q:
        patch["hero_layout"] = "split"
        changed.append("hero")
        notes.append("mengatur layout hero menjadi Split")
    elif "tengah" in q or "center" in q or "simetris" in q:
        patch["hero_layout"] = "centered"
        changed.append("hero")
        notes.append("mengatur layout hero menjadi Tengah")
    elif "minimal" in q and "hero" in q:
        patch["hero_layout"] = "minimal"
        changed.append("hero")
        notes.append("mengatur layout hero menjadi Minimal")

    # 3. Catalog layout
    if "grid" in q or "kotak" in q:
        patch["catalog_layout"] = "grid"
        changed.append("catalog")
        notes.append("mengubah tata letak katalog menjadi Grid")
    elif "daftar" in q or "list" in q:
        patch["catalog_layout"] = "list"
        changed.append("catalog")
        notes.append("mengubah tata letak katalog menjadi Daftar")
    elif "menu" in q and ("tata letak" in q or "layout" in q or "kartu" in q):
        patch["catalog_layout"] = "menu"
        changed.append("catalog")
        notes.append("mengubah tata letak katalog menjadi Kartu Menu")

    # 4. Corner radius & typography
    if any(k in q for k in ("bulat", "rounded", "lengkung")):
        patch["corner_radius"] = "rounded"
        changed.append("theme")
        notes.append("membuat sudut kartu lebih membulat")
    elif any(k in q for k in ("tajam", "kotak tegas", "sharp")):
        patch["corner_radius"] = "sharp"
        changed.append("theme")
        notes.append("membuat sudut kartu lebih tegas")

    if any(k in q for k in ("serif", "elegan", "klasik")):
        patch["font_family"] = "serif_classic"
        changed.append("theme")

    # 5. Announcement bar
    if any(k in q for k in ("pengumuman", "announcement", "bar atas", "diskon", "ongkir")):
        if any(k in q for k in ("hapus", "matikan", "sembunyi", "nonaktif")):
            sections_enabled["announcement"] = False
            notes.append("menonaktifkan bar pengumuman")
        else:
            sections_enabled["announcement"] = True
            promo_prod = next((p for p in products if p.promo_price and p.promo_price < p.price), None)
            ann_text = (
                f"Promo spesial {promo_prod.name} sekarang Rp{promo_prod.promo_price:,}!"
                if promo_prod and promo_prod.promo_price
                else f"Pesan langsung di toko web {store.name}, cepat dan praktis!"
            ).replace(",", ".")
            patch["announcement"] = {"text": ann_text}
            notes.append("mengaktifkan bar pengumuman atas")
        changed.append("announcement")

    # 6. Highlights
    if any(k in q for k in ("keunggulan", "highlight", "fitur", "nilai jual")):
        if any(k in q for k in ("hapus", "matikan", "sembunyi", "nonaktif")):
            sections_enabled["highlights"] = False
            notes.append("menyembunyikan blok keunggulan")
        else:
            sections_enabled["highlights"] = True
            sector_hl = {
                "kuliner": [
                    {"icon": "sparkles", "title": "Bahan Segar Harian", "description": f"Setiap sajian di {store.name} dibuat segar setiap hari."},
                    {"icon": "clock", "title": "Penyajian Cepat", "description": "Pesanan langsung diproses tanpa menunggu lama."},
                    {"icon": "heart", "title": "Rasa Konsisten", "description": "Resep pilihan yang disukai pelanggan sekitar."},
                ],
                "jasa": [
                    {"icon": "award", "title": "Tim Berpengalaman", "description": f"Ditangani langsung oleh tenaga terampil {store.name}."},
                    {"icon": "clock", "title": "Tepat Waktu", "description": "Jadwal pengerjaan jelas dan transparan."},
                    {"icon": "shield", "title": "Bergaransi Rapi", "description": "Kepuasan pelanggan menjadi prioritas utama kami."},
                ],
            }.get(
                store.sector,
                [
                    {"icon": "sparkles", "title": "Produk Pilihan", "description": f"Kurasi produk terbaik dari {store.name}."},
                    {"icon": "truck", "title": "Pengiriman Fleksibel", "description": "Bisa ambil di toko atau diantar sesuai kebutuhan."},
                    {"icon": "shield", "title": "Belanja Aman", "description": "Stok tercatat rapi dan konfirmasi cepat via WhatsApp."},
                ],
            )
            patch["highlights"] = sector_hl
            notes.append("mengaktifkan blok keunggulan sesuai usaha Anda")
        changed.append("highlights")

    # 7. Promo banner
    if any(k in q for k in ("banner promo", "ajakan", "cta", "spanduk")):
        if any(k in q for k in ("hapus", "matikan", "sembunyi", "nonaktif")):
            sections_enabled["promo_banner"] = False
            notes.append("menonaktifkan banner promo")
        else:
            sections_enabled["promo_banner"] = True
            patch["promo_banner"] = {
                "badge": "Promo Toko Web",
                "title": f"Butuh Bantuan Memilih di {store.name}?",
                "description": "Hubungi kami langsung lewat WhatsApp untuk rekomendasi dan pesanan khusus.",
                "cta_text": "Chat WhatsApp Sekarang",
            }
            notes.append("mengaktifkan banner promo ajakan")
        changed.append("promo_banner")

    # 8. Testimonials
    if any(k in q for k in ("testimoni", "ulasan", "review")):
        if any(k in q for k in ("hapus", "matikan", "sembunyi", "nonaktif")):
            sections_enabled["testimonials"] = False
            notes.append("menyembunyikan blok ulasan pelanggan")
        else:
            sections_enabled["testimonials"] = True
            patch["testimonials"] = [
                {
                    "name": "Nadia P.",
                    "role": "Pelanggan Tetap",
                    "quote": f"Sangat puas belanja di {store.name}. Kualitas terjaga dan responnya cepat.",
                    "rating": 5,
                },
                {
                    "name": "Dimas R.",
                    "role": store.city or "Pelanggan Lokal",
                    "quote": "Pemesanan dari halaman toko web mudah sekali, tinggal klik lalu konfirmasi WhatsApp.",
                    "rating": 5,
                },
            ]
            notes.append("mengaktifkan blok ulasan pelanggan")
        changed.append("testimonials")

    # 9. FAQ
    if any(k in q for k in ("faq", "pertanyaan", "tanya jawab")):
        if any(k in q for k in ("hapus", "matikan", "sembunyi", "nonaktif")):
            sections_enabled["faq"] = False
            notes.append("menyembunyikan blok FAQ")
        else:
            sections_enabled["faq"] = True
            payments_text = ", ".join(store.ai_payment_methods or []) or "Tunai maupun transfer sesuai konfirmasi toko"
            deliveries_text = ", ".join(store.ai_delivery_options or []) or "Ambil di toko atau pengiriman sesuai kesepakatan"
            patch["faqs"] = [
                {
                    "question": f"Bagaimana cara memesan di {store.name}?",
                    "answer": "Pilih produk yang diinginkan, tambahkan ke keranjang, lalu lengkapi formulir pesanan dan konfirmasi ke WhatsApp kami.",
                },
                {
                    "question": "Metode pembayaran apa saja yang diterima?",
                    "answer": f"Kami menerima pembayaran melalui: {payments_text}.",
                },
                {
                    "question": "Bagaimana pilihan pengiriman atau pengambilannya?",
                    "answer": f"Pilihan layanan kami meliputi: {deliveries_text}.",
                },
            ]
            notes.append("mengaktifkan blok FAQ berdasarkan data toko Anda")
        changed.append("faq")

    # Default creative refresh if instruction was general (e.g. "buat lebih menarik")
    if not changed:
        patch["theme_preset"] = "sage_cream" if current_config.get("theme_preset") != "sage_cream" else "modern_light"
        patch["hero_layout"] = "split" if current_config.get("hero_layout") != "split" else "centered"
        patch["hero_badge"] = f"Toko Resmi {store.name}"
        patch["hero_title"] = f"Pilihan Terbaik dari {store.name}"
        patch["hero_subtitle"] = store.description or f"Temukan katalog terbaru dari {store.name} dengan pemesanan mudah langsung dari toko web."
        sections_enabled["highlights"] = True
        sections_enabled["promo_banner"] = True
        changed = ["theme", "hero", "highlights", "promo_banner"]
        notes.append("menyegarkan tema, layout hero, keunggulan, dan banner promo agar tampilan lebih menonjol")

    if sections_enabled:
        patch["sections_enabled"] = sections_enabled

    dedup_changed = list(dict.fromkeys(changed))
    summary = "AI telah " + ", ".join(notes) + "."
    return patch, summary, dedup_changed


def generate_storefront_cms_update(
    store: Store,
    products: list[Product],
    current_config: dict[str, Any],
    instruction: str,
    db: Session | None = None,
) -> tuple[dict[str, Any], str, list[str], str]:
    clean_instruction = instruction.strip()
    t0 = time.time()

    llm = build_store_llm(store_id=store.id, db=db, temperature=0.35, timeout=20)
    if llm is not None:
        try:
            product_names = [p.name for p in products[:10]]
            system_prompt = (
                "Anda adalah desainer web CMS (seperti WordPress) untuk toko UMKM Indonesia.\n"
                "Tugas Anda: ubah konfigurasi JSON tampilan toko berdasarkan instruksi pemilik usaha.\n"
                "Aturan PENTING:\n"
                "1. Balas HANYA dengan JSON valid tanpa markdown fence.\n"
                "2. Format JSON harus memiliki kunci: {\"patch\": {...}, \"summary\": \"...\", \"changed_sections\": [...]}.\n"
                "3. Jangan pernah mengubah 'template_type' (sektor terkunci) dan jangan mengubah jam operasional.\n"
                "4. Nilai yang valid:\n"
                "   - theme_preset: solarized | modern_light | espresso_dark | sage_cream | editorial\n"
                "   - primary_color, accent_color, background_color, surface_color, text_color, muted_color, border_color: hex 6 digit (#xxxxxx) dengan kontras terbaca (AA)\n"
                "   - font_family: poppins | serif_classic | mono_studio\n"
                "   - corner_radius: sharp | medium | rounded\n"
                "   - card_style: bordered | elevated | flat\n"
                "   - hero_layout: banner | split | centered | minimal\n"
                "   - catalog_layout: grid | menu | list\n"
                "   - section_order: urutan dari [announcement, hero, highlights, catalog, promo_banner, testimonials, faq, store_info]\n"
                "   - sections_enabled: map boolean untuk section di atas\n"
                "   - hero_badge, hero_title, hero_subtitle, hero_cta_text, catalog_title, catalog_subtitle, footer_note\n"
                "   - announcement: {text, bg_color}\n"
                "   - highlights: array max 4 {icon: sparkles|clock|shield|truck|heart|award|star, title, description}\n"
                "   - promo_banner: {badge, title, description, cta_text}\n"
                "   - testimonials: array max 4 {name, role, quote, rating}\n"
                "   - faqs: array max 6 {question, answer}\n"
                "5. Gunakan bahasa Indonesia yang ramah, alami, tanpa istilah teknis developer dan tanpa em dash.\n"
            )
            user_prompt = json.dumps(
                {
                    "store": {
                        "name": sanitize_context_for_prompt(store.name, max_len=100),
                        "sector": store.sector,
                        "description": sanitize_context_for_prompt(store.description, max_len=250),
                        "city": store.city,
                        "payments": store.ai_payment_methods,
                        "deliveries": store.ai_delivery_options,
                        "sample_products": product_names,
                    },
                    "current_config": current_config,
                    "instruction": sanitize_context_for_prompt(clean_instruction, max_len=600),
                },
                ensure_ascii=False,
            )

            resp = llm.invoke([("system", system_prompt), ("human", user_prompt)])
            raw = str(getattr(resp, "content", "") or "").strip()
            raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.S).strip()
            parsed = json.loads(raw)

            if isinstance(parsed, dict) and isinstance(parsed.get("patch"), dict):
                clean_patch, dropped = whitelist_theme_config(parsed["patch"])
                merged = _merge_and_sanitize_config(current_config, clean_patch, store.sector)
                raw_summary = str(parsed.get("summary") or "Desain toko berhasil diperbarui sesuai arahan Anda.")
                _, sum_issues, clean_summary = moderate_text_output(raw_summary)
                raw_changed = parsed.get("changed_sections")
                changed_sections = (
                    [str(s) for s in raw_changed if isinstance(s, str)]
                    if isinstance(raw_changed, list)
                    else ["theme"]
                )
                notes = list(sum_issues) + ([f"dropped_keys:{','.join(dropped[:3])}"] if dropped else [])
                if db is not None and hasattr(db, "add"):
                    record_agent_trace(
                        db,
                        store_id=store.id,
                        workflow="cms_ai",
                        provider=type(llm).__name__,
                        model=getattr(llm, "model", None),
                        latency_ms=int((time.time() - t0) * 1000),
                        input_tokens_est=estimate_tokens(system_prompt) + estimate_tokens(user_prompt),
                        output_tokens_est=estimate_tokens(raw),
                        guardrail_status="repaired" if notes else "passed",
                        guardrail_notes=notes,
                        success=True,
                    )
                return merged, _clean_text(clean_summary), changed_sections, "ai"
        except Exception as exc:
            logger.warning("Storefront CMS AI fallback triggered for store %s: %s", store.id, exc)
            if db is not None and hasattr(db, "add"):
                record_agent_trace(
                    db,
                    store_id=store.id,
                    workflow="cms_ai",
                    provider=type(llm).__name__,
                    model=getattr(llm, "model", None),
                    latency_ms=int((time.time() - t0) * 1000),
                    guardrail_status="fallback",
                    success=False,
                    error_summary=str(exc),
                )

    patch, summary, changed_sections = _rule_based_cms_patch(
        store, products, current_config, clean_instruction
    )
    merged = _merge_and_sanitize_config(current_config, patch, store.sector)
    return merged, _clean_text(summary), changed_sections, "smart_preset"
