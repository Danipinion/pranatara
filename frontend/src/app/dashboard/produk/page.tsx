"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowDownUp,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  ImagePlus,
  Layers,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
import { CategoryCombobox } from "@/components/products/CategoryCombobox";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NumberedPagination } from "@/components/ui/pagination";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  apiFetch,
  type CategorySummaryItem,
  type ImportCommitResult,
  type ImportPreviewResult,
  type ProductItem,
  type ProductPaginatedResult,
  type ProductVariantItem,
  type StockAdjustmentResult,
  type StockMovementItem,
  type StockReasonType,
} from "@/lib/api";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const REASON_OPTIONS: Array<{ value: StockReasonType; label: string; hint: string }> = [
  { value: "restock", label: "Restok", hint: "Penambahan barang dari pemasok atau produksi" },
  { value: "offline_sale", label: "Penjualan Offline", hint: "Pengurangan karena terjual langsung di toko" },
  { value: "damaged", label: "Rusak", hint: "Barang kedaluwarsa, cacat, atau tidak layak jual" },
  { value: "correction", label: "Koreksi", hint: "Penyesuaian hasil hitung fisik stok" },
];

const REASON_LABEL_MAP: Record<string, string> = {
  restock: "Restok",
  offline_sale: "Penjualan Offline",
  online_sale: "Penjualan Online",
  damaged: "Rusak",
  correction: "Koreksi",
};

const SORT_OPTIONS = [
  { value: "newest", label: "Terbaru" },
  { value: "name_asc", label: "Nama (A ke Z)" },
  { value: "price_asc", label: "Harga Terendah" },
  { value: "price_desc", label: "Harga Tertinggi" },
  { value: "stock_asc", label: "Stok Terendah" },
  { value: "stock_desc", label: "Stok Tertinggi" },
];

const CSV_TEMPLATE_CONTENT = [
  "name,category,sku,price,stock,min_stock,description",
  "Kopi Tubruk 250g,Minuman,KOP-001,35000,25,5,Biji kopi sangrai halus kemasan 250 gram",
  "Keripik Pisang Manis,Makanan Ringan,SNK-002,18000,40,10,Kemasan ekonomis siap saji",
].join("\n");

function formatRupiah(value: number): string {
  return `Rp${value.toLocaleString("id-ID")}`;
}

function formatDateTimeWIB(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return `${new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)} WIB`;
}

function getStockBadge(item: ProductItem) {
  if (!item.is_active) {
    return {
      label: "Diarsipkan",
      className: "rounded-md bg-[#eee8d5] text-[#586e75] border-[#dcd4be]",
    };
  }
  if (item.stock <= 0) {
    return {
      label: "Stok Habis",
      className: "rounded-md bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30",
    };
  }
  if (item.stock <= item.min_stock) {
    return {
      label: "Stok Menipis",
      className: "rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30",
    };
  }
  return {
    label: "Aman",
    className: "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
  };
}

interface ProductFormState {
  name: string;
  category: string;
  sku: string;
  price: string;
  promo_discount_pct: string;
  stock: string;
  min_stock: string;
  description: string;
  image_url: string;
}

function ProdukTableSkeleton() {
  return (
    <div
      className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] divide-y divide-[#dcd4be] animate-pulse"
      aria-busy="true"
      aria-label="Memuat daftar produk"
    >
      {[1, 2, 3, 4, 5].map((idx) => (
        <div key={idx} className="p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="h-11 w-11 rounded-md bg-[#eee8d5] shrink-0" />
            <div className="space-y-2 flex-1">
              <div className="h-4 w-44 rounded bg-[#eee8d5]" />
              <div className="h-3 w-28 rounded bg-[#eee8d5]" />
            </div>
          </div>
          <div className="h-4 w-20 rounded bg-[#eee8d5] hidden sm:block" />
          <div className="h-6 w-20 rounded bg-[#eee8d5]" />
          <div className="h-9 w-28 rounded bg-[#eee8d5]" />
        </div>
      ))}
    </div>
  );
}

function ProdukPageContent() {
  const { store } = useDashboard();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialQuery = searchParams.get("query") || "";
  const initialStockStatus = searchParams.get("stock_status") || "all";
  const initialCategory = searchParams.get("category") || "";
  const initialIncludeArchived = searchParams.get("include_archived") === "true";
  const initialSort = searchParams.get("sort") || "newest";
  const initialPage = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
  const initialAction = searchParams.get("action");

  const [products, setProducts] = useState<ProductItem[]>([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(10);
  const [knownCategories, setKnownCategories] = useState<string[]>([]);
  const [categoriesSummary, setCategoriesSummary] = useState<CategorySummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [stockStatus, setStockStatus] = useState(
    ["all", "critical", "low", "safe"].includes(initialStockStatus) ? initialStockStatus : "all"
  );
  const [categoryFilter, setCategoryFilter] = useState(initialCategory);
  const [includeArchived, setIncludeArchived] = useState(initialIncludeArchived);
  const [sortBy, setSortBy] = useState(
    SORT_OPTIONS.some((o) => o.value === initialSort) ? initialSort : "newest"
  );

  // Add / Edit product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const defaultMinStock = String(store?.default_min_stock ?? 5);

  const [formState, setFormState] = useState<ProductFormState>({
    name: "",
    category: "",
    sku: "",
    price: "",
    promo_discount_pct: "",
    stock: "0",
    min_stock: defaultMinStock,
    description: "",
    image_url: "",
  });

  // Stock adjustment & movement modal state
  const [stockModalProduct, setStockModalProduct] = useState<ProductItem | null>(null);
  const [stockModalTab, setStockModalTab] = useState<"adjust" | "history">("adjust");
  const [stockDirection, setStockDirection] = useState<"add" | "subtract">("add");
  const [stockQty, setStockQty] = useState("");
  const [stockReason, setStockReason] = useState<StockReasonType>("restock");
  const [stockNote, setStockNote] = useState("");
  const [submittingStock, setSubmittingStock] = useState(false);
  const [movements, setMovements] = useState<StockMovementItem[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);
  const [movementsError, setMovementsError] = useState<string | null>(null);

  // Import CSV modal state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreviewResult | null>(null);
  const [previewingImport, setPreviewingImport] = useState(false);
  const [committingImport, setCommittingImport] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  // Confirm Archive / Hard Delete modal state
  const [confirmTarget, setConfirmTarget] = useState<{
    product: ProductItem;
    mode: "archive" | "hard_delete";
  } | null>(null);
  const [processingDelete, setProcessingDelete] = useState(false);

  // Product Variants modal state
  const [variantModalProduct, setVariantModalProduct] = useState<ProductItem | null>(null);
  const [variantsList, setVariantsList] = useState<ProductVariantItem[]>([]);
  const [loadingVariants, setLoadingVariants] = useState(false);
  const [variantsError, setVariantsError] = useState<string | null>(null);
  const [editingVariant, setEditingVariant] = useState<ProductVariantItem | null>(null);
  const [variantName, setVariantName] = useState("");
  const [variantSku, setVariantSku] = useState("");
  const [variantPriceDelta, setVariantPriceDelta] = useState("0");
  const [variantStock, setVariantStock] = useState("0");
  const [variantIsActive, setVariantIsActive] = useState(true);
  const [variantFormError, setVariantFormError] = useState<string | null>(null);
  const [savingVariant, setSavingVariant] = useState(false);
  const [deletingVariantId, setDeletingVariantId] = useState<number | null>(null);
  const [confirmDeleteVariantId, setConfirmDeleteVariantId] = useState<number | null>(null);

  const handledInitialAction = useRef(false);

  // Debounce search input
  useEffect(() => {
    const nextTrimmed = searchInput.trim();
    const timer = setTimeout(() => {
      if (nextTrimmed !== debouncedQuery) {
        setDebouncedQuery(nextTrimmed);
        setPage(1);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput, debouncedQuery]);

  // Sync filters & page to URL
  useEffect(() => {
    const params = new URLSearchParams();
    if (debouncedQuery) params.set("query", debouncedQuery);
    if (stockStatus !== "all") params.set("stock_status", stockStatus);
    if (categoryFilter) params.set("category", categoryFilter);
    if (includeArchived) params.set("include_archived", "true");
    if (sortBy !== "newest") params.set("sort", sortBy);
    if (page > 1) params.set("page", String(page));

    const qs = params.toString();
    const nextUrl = qs ? `${pathname}?${qs}` : pathname;
    router.replace(nextUrl, { scroll: false });
  }, [debouncedQuery, stockStatus, categoryFilter, includeArchived, sortBy, page, pathname, router]);

  const openAddModal = useCallback(() => {
    setEditingProduct(null);
    setFormError(null);
    setFormState({
      name: "",
      category: "",
      sku: "",
      price: "",
      promo_discount_pct: "",
      stock: "0",
      min_stock: String(store?.default_min_stock ?? 5),
      description: "",
      image_url: "",
    });
    setProductModalOpen(true);
  }, [store?.default_min_stock]);

  const openEditModal = useCallback((item: ProductItem) => {
    setEditingProduct(item);
    setFormError(null);
    let initialPct = "";
    if (
      item.promo_price !== null &&
      item.promo_price !== undefined &&
      item.price > 0 &&
      item.promo_price < item.price
    ) {
      const pct = Math.round(((item.price - item.promo_price) / item.price) * 100);
      if (pct > 0) initialPct = String(pct);
    }
    setFormState({
      name: item.name,
      category: item.category || "",
      sku: item.sku || "",
      price: String(item.price),
      promo_discount_pct: initialPct,
      stock: String(item.stock),
      min_stock: String(item.min_stock),
      description: item.description || "",
      image_url: item.image_url || "",
    });
    setProductModalOpen(true);
  }, []);

  const openImportModal = useCallback(() => {
    setImportCsvText("");
    setImportFile(null);
    setImportPreview(null);
    setImportError(null);
    setImportModalOpen(true);
  }, []);

  // Handle ?action=add or ?action=import from Ringkasan shortcuts
  useEffect(() => {
    if (handledInitialAction.current || !store) return;
    if (initialAction === "add") {
      handledInitialAction.current = true;
      openAddModal();
    } else if (initialAction === "import") {
      handledInitialAction.current = true;
      openImportModal();
    }
  }, [initialAction, store, openAddModal, openImportModal]);

  const loadProducts = useCallback(async () => {
    if (!store) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("page_size", String(pageSize));
      if (debouncedQuery) params.set("query", debouncedQuery);
      if (stockStatus !== "all") params.set("stock_status", stockStatus);
      if (categoryFilter) params.set("category", categoryFilter);
      if (includeArchived) params.set("include_archived", "true");
      if (sortBy) params.set("sort", sortBy);

      const qs = params.toString();
      const data = await apiFetch<ProductPaginatedResult>(
        `/api/v1/products/paginated${qs ? `?${qs}` : ""}`,
        {},
        true
      );
      setProducts(data.items);
      setTotalProducts(data.total);
      setTotalPages(data.total_pages);
      if (data.page !== page) {
        setPage(data.page);
      }

      // Accumulate known categories so filter dropdown remains helpful even when filtered
      setKnownCategories((prev) => {
        const merged = new Set(prev);
        for (const item of data.items) {
          if (item.category && item.category.trim()) {
            merged.add(item.category.trim());
          }
        }
        return Array.from(merged).sort((a, b) => a.localeCompare(b, "id"));
      });
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Gagal memuat daftar produk. Silakan coba lagi."
      );
    } finally {
      setLoading(false);
    }
  }, [store, page, pageSize, debouncedQuery, stockStatus, categoryFilter, includeArchived, sortBy]);

  const loadCategoriesSummary = useCallback(async () => {
    if (!store) return;
    try {
      const data = await apiFetch<CategorySummaryItem[]>(
        "/api/v1/products/categories",
        {},
        true
      );
      setCategoriesSummary(data);
      setKnownCategories((prev) => {
        const merged = new Set(prev);
        for (const cat of data) {
          if (cat.name && cat.name.trim()) {
            merged.add(cat.name.trim());
          }
        }
        return Array.from(merged).sort((a, b) => a.localeCompare(b, "id"));
      });
    } catch {
      // Keep previous category summary silently if endpoint fails
    }
  }, [store]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    loadCategoriesSummary();
  }, [loadCategoriesSummary]);

  const refreshCatalogAndCategories = useCallback(async () => {
    await Promise.all([loadProducts(), loadCategoriesSummary()]);
  }, [loadProducts, loadCategoriesSummary]);

  // Product Variants handlers
  const loadProductVariants = useCallback(async (productId: number) => {
    setLoadingVariants(true);
    setVariantsError(null);
    try {
      const data = await apiFetch<ProductVariantItem[]>(
        `/api/v1/products/${productId}/variants`,
        {},
        true
      );
      setVariantsList(data);
    } catch (err) {
      setVariantsError(
        err instanceof Error ? err.message : "Gagal memuat daftar varian produk."
      );
    } finally {
      setLoadingVariants(false);
    }
  }, []);

  const resetVariantForm = () => {
    setEditingVariant(null);
    setVariantName("");
    setVariantSku("");
    setVariantPriceDelta("0");
    setVariantStock("0");
    setVariantIsActive(true);
    setVariantFormError(null);
  };

  const openVariantModal = (item: ProductItem) => {
    setVariantModalProduct(item);
    setVariantsList(item.variants ?? []);
    setConfirmDeleteVariantId(null);
    resetVariantForm();
    loadProductVariants(item.id);
  };

  const startEditVariant = (variant: ProductVariantItem) => {
    setEditingVariant(variant);
    setVariantName(variant.name);
    setVariantSku(variant.sku || "");
    setVariantPriceDelta(String(variant.price_delta));
    setVariantStock(String(variant.stock));
    setVariantIsActive(variant.is_active);
    setVariantFormError(null);
    setConfirmDeleteVariantId(null);
  };

  const handleSaveVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!variantModalProduct) return;
    setVariantFormError(null);

    const trimmedName = variantName.trim();
    const parsedDelta = Number(variantPriceDelta || 0);
    const parsedStock = Number(variantStock || 0);

    if (!trimmedName) {
      setVariantFormError("Nama varian wajib diisi (contoh: Ukuran L atau Rasa Cokelat).");
      return;
    }
    if (!Number.isInteger(parsedDelta)) {
      setVariantFormError("Selisih harga harus berupa angka bulat (boleh 0, positif, atau negatif).");
      return;
    }
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      setVariantFormError("Stok varian harus berupa angka bulat 0 atau lebih.");
      return;
    }

    setSavingVariant(true);
    try {
      if (editingVariant) {
        await apiFetch<ProductVariantItem>(
          `/api/v1/products/${variantModalProduct.id}/variants/${editingVariant.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              name: trimmedName,
              sku: variantSku.trim() || null,
              price_delta: parsedDelta,
              stock: parsedStock,
              is_active: variantIsActive,
            }),
          },
          true
        );
        toast.success(`Varian "${trimmedName}" berhasil diperbarui.`);
      } else {
        await apiFetch<ProductVariantItem>(
          `/api/v1/products/${variantModalProduct.id}/variants`,
          {
            method: "POST",
            body: JSON.stringify({
              name: trimmedName,
              sku: variantSku.trim() || null,
              price_delta: parsedDelta,
              stock: parsedStock,
              is_active: true,
            }),
          },
          true
        );
        toast.success(`Varian "${trimmedName}" berhasil ditambahkan.`);
      }

      resetVariantForm();
      await Promise.all([loadProductVariants(variantModalProduct.id), refreshCatalogAndCategories()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menyimpan varian produk.";
      setVariantFormError(msg);
      toast.error(msg);
    } finally {
      setSavingVariant(false);
    }
  };

  const handleDeleteVariant = async (variant: ProductVariantItem) => {
    if (!variantModalProduct) return;
    setDeletingVariantId(variant.id);
    try {
      await apiFetch(
        `/api/v1/products/${variantModalProduct.id}/variants/${variant.id}`,
        { method: "DELETE" },
        true
      );
      toast.success(`Varian "${variant.name}" berhasil dihapus.`);
      if (editingVariant?.id === variant.id) {
        resetVariantForm();
      }
      setConfirmDeleteVariantId(null);
      await Promise.all([loadProductVariants(variantModalProduct.id), refreshCatalogAndCategories()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus varian.");
    } finally {
      setDeletingVariantId(null);
    }
  };

  const notifyShellRefresh = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("pranatara:refresh-shell"));
    }
  };

  const hasActiveFilters = useMemo(
    () =>
      Boolean(debouncedQuery) ||
      stockStatus !== "all" ||
      Boolean(categoryFilter) ||
      includeArchived,
    [debouncedQuery, stockStatus, categoryFilter, includeArchived]
  );

  const resetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setStockStatus("all");
    setCategoryFilter("");
    setIncludeArchived(false);
    setSortBy("newest");
    setPage(1);
  };

  // Image upload with client-side MIME + 5MB check
  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      const msg = "Format gambar harus JPG, PNG, atau WebP.";
      setFormError(msg);
      toast.error(msg);
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      const msg = "Ukuran foto maksimal 5 MB. Pilih gambar yang lebih kecil.";
      setFormError(msg);
      toast.error(msg);
      return;
    }

    setFormError(null);
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiFetch<{ image_url: string }>(
        "/api/v1/products/upload-image",
        {
          method: "POST",
          body: formData,
        },
        true
      );
      setFormState((prev) => ({ ...prev, image_url: res.image_url }));
      toast.success("Foto produk berhasil diunggah.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengunggah foto produk.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setUploadingImage(false);
    }
  };

  // Submit Add or Edit Product
  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = formState.name.trim();
    const parsedPrice = Number(formState.price);
    const parsedDiscountPct = formState.promo_discount_pct.trim()
      ? Number(formState.promo_discount_pct)
      : null;
    const parsedStock = Number(formState.stock || 0);
    const parsedMinStock = Number(formState.min_stock || 0);

    if (!trimmedName) {
      setFormError("Nama produk wajib diisi.");
      return;
    }
    if (!formState.price.trim() || !Number.isInteger(parsedPrice) || parsedPrice < 0) {
      setFormError("Harga normal harus berupa angka bulat nonnegatif.");
      return;
    }
    if (
      parsedDiscountPct !== null &&
      (!Number.isInteger(parsedDiscountPct) || parsedDiscountPct < 0 || parsedDiscountPct > 99)
    ) {
      setFormError("Persentase diskon promo harus antara 0% sampai 99%.");
      return;
    }
    if (parsedDiscountPct !== null && parsedDiscountPct > 0 && parsedPrice <= 0) {
      setFormError("Isi harga normal lebih dari Rp0 untuk menerapkan diskon promo.");
      return;
    }
    const parsedPromo =
      parsedDiscountPct !== null && parsedDiscountPct > 0
        ? Math.round((parsedPrice * (100 - parsedDiscountPct)) / 100)
        : null;
    if (!editingProduct && (!Number.isInteger(parsedStock) || parsedStock < 0)) {
      setFormError("Stok awal harus berupa angka bulat 0 atau lebih.");
      return;
    }
    if (!Number.isInteger(parsedMinStock) || parsedMinStock < 0) {
      setFormError("Batas stok minimum harus berupa angka bulat 0 atau lebih.");
      return;
    }

    setSavingProduct(true);
    try {
      if (editingProduct) {
        await apiFetch<ProductItem>(
          `/api/v1/products/${editingProduct.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              name: trimmedName,
              category: formState.category.trim() || null,
              sku: formState.sku.trim() || null,
              price: parsedPrice,
              promo_price: parsedPromo,
              min_stock: parsedMinStock,
              description: formState.description.trim() || null,
              image_url: formState.image_url || null,
            }),
          },
          true
        );
        toast.success("Perubahan produk berhasil disimpan.");
      } else {
        await apiFetch<ProductItem>(
          "/api/v1/products",
          {
            method: "POST",
            body: JSON.stringify({
              name: trimmedName,
              category: formState.category.trim() || null,
              sku: formState.sku.trim() || null,
              price: parsedPrice,
              promo_price: parsedPromo,
              stock: parsedStock,
              min_stock: parsedMinStock,
              description: formState.description.trim() || null,
              image_url: formState.image_url || null,
            }),
          },
          true
        );
        toast.success("Produk baru berhasil ditambahkan.");
      }
      setProductModalOpen(false);
      await refreshCatalogAndCategories();
      notifyShellRefresh();
    } catch (err) {
      // Keep form state intact on failure (Spec 12)
      const msg = err instanceof Error ? err.message : "Gagal menyimpan produk.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSavingProduct(false);
    }
  };

  // Load Stock Movements
  const loadStockMovements = useCallback(async (productId: number) => {
    setLoadingMovements(true);
    setMovementsError(null);
    try {
      const data = await apiFetch<StockMovementItem[]>(
        `/api/v1/products/${productId}/stock-movements`,
        {},
        true
      );
      setMovements(data);
    } catch (err) {
      setMovementsError(
        err instanceof Error ? err.message : "Gagal memuat riwayat mutasi stok."
      );
    } finally {
      setLoadingMovements(false);
    }
  }, []);

  const openStockModal = (item: ProductItem, initialTab: "adjust" | "history" = "adjust") => {
    setStockModalProduct(item);
    setStockModalTab(initialTab);
    setStockDirection("add");
    setStockQty("");
    setStockReason("restock");
    setStockNote("");
    setMovements([]);
    setMovementsError(null);
    if (initialTab === "history") {
      loadStockMovements(item.id);
    }
  };

  const handleStockTabChange = (tabId: string) => {
    const nextTab = tabId === "history" ? "history" : "adjust";
    setStockModalTab(nextTab);
    if (nextTab === "history" && stockModalProduct) {
      loadStockMovements(stockModalProduct.id);
    }
  };

  const handleDirectionChange = (dir: "add" | "subtract") => {
    setStockDirection(dir);
    if (dir === "add" && (stockReason === "offline_sale" || stockReason === "damaged")) {
      setStockReason("restock");
    } else if (dir === "subtract" && stockReason === "restock") {
      setStockReason("offline_sale");
    }
  };

  const computedDelta = useMemo(() => {
    const qty = Number(stockQty);
    if (!stockQty.trim() || !Number.isInteger(qty) || qty <= 0) return 0;
    return stockDirection === "add" ? qty : -qty;
  }, [stockQty, stockDirection]);

  const projectedStock = stockModalProduct ? stockModalProduct.stock + computedDelta : 0;

  const handleSubmitStockAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockModalProduct) return;

    if (computedDelta === 0) {
      toast.error("Masukkan jumlah perubahan stok minimal 1.");
      return;
    }
    if (projectedStock < 0) {
      toast.error("Stok hasil pengurangan tidak boleh kurang dari 0.");
      return;
    }

    setSubmittingStock(true);
    try {
      const res = await apiFetch<StockAdjustmentResult>(
        `/api/v1/products/${stockModalProduct.id}/stock-adjustments`,
        {
          method: "POST",
          body: JSON.stringify({
            delta: computedDelta,
            reason_type: stockReason,
            note: stockNote.trim() || null,
          }),
        },
        true
      );
      setStockModalProduct(res.product);
      setStockQty("");
      setStockNote("");
      toast.success(`Stok diperbarui menjadi ${res.product.stock} pcs.`);
      await refreshCatalogAndCategories();
      notifyShellRefresh();
      setStockModalTab("history");
      await loadStockMovements(res.product.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memperbarui stok.");
    } finally {
      setSubmittingStock(false);
    }
  };

  // Archive / Restore / Hard Delete
  const handleConfirmDeleteOrArchive = async () => {
    if (!confirmTarget) return;
    setProcessingDelete(true);
    try {
      const hard = confirmTarget.mode === "hard_delete";
      await apiFetch(
        `/api/v1/products/${confirmTarget.product.id}?hard=${hard ? "true" : "false"}`,
        { method: "DELETE" },
        true
      );
      toast.success(
        hard
          ? `Produk "${confirmTarget.product.name}" dihapus permanen.`
          : `Produk "${confirmTarget.product.name}" berhasil diarsipkan.`
      );
      setConfirmTarget(null);
      await refreshCatalogAndCategories();
      notifyShellRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memproses tindakan.");
    } finally {
      setProcessingDelete(false);
    }
  };

  const handleRestoreProduct = async (item: ProductItem) => {
    try {
      await apiFetch(
        `/api/v1/products/${item.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_active: true }),
        },
        true
      );
      toast.success(`Produk "${item.name}" diaktifkan kembali.`);
      await refreshCatalogAndCategories();
      notifyShellRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengaktifkan kembali produk.");
    }
  };

  // CSV Import handlers
  const handleDownloadTemplate = () => {
    const blob = new Blob([CSV_TEMPLATE_CONTENT], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "template-produk-pranatara.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSelectCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setImportError("Ukuran file CSV maksimal 2 MB.");
      return;
    }
    setImportError(null);
    setImportFile(file);
    setImportPreview(null);
  };

  const handlePreviewImport = async () => {
    setImportError(null);
    if (!importFile && !importCsvText.trim()) {
      setImportError("Unggah file CSV atau tempel isi CSV terlebih dahulu.");
      return;
    }

    setPreviewingImport(true);
    try {
      let data: ImportPreviewResult;
      if (importFile) {
        const formData = new FormData();
        formData.append("file", importFile);
        data = await apiFetch<ImportPreviewResult>(
          "/api/v1/products/import/preview",
          {
            method: "POST",
            body: formData,
          },
          true
        );
      } else {
        data = await apiFetch<ImportPreviewResult>(
          "/api/v1/products/import/preview",
          {
            method: "POST",
            body: JSON.stringify({ csv_text: importCsvText }),
          },
          true
        );
      }
      setImportPreview(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal memvalidasi data CSV.";
      setImportError(msg);
      toast.error(msg);
    } finally {
      setPreviewingImport(false);
    }
  };

  const handleCommitImport = async () => {
    if (!importPreview || importPreview.valid_count === 0) return;
    setCommittingImport(true);
    setImportError(null);
    try {
      const res = await apiFetch<ImportCommitResult>(
        "/api/v1/products/import/commit",
        {
          method: "POST",
          body: JSON.stringify({ valid_rows: importPreview.valid_rows }),
        },
        true
      );
      toast.success(`Berhasil mengimpor ${res.imported_count} produk ke katalog.`);
      setImportModalOpen(false);
      await refreshCatalogAndCategories();
      notifyShellRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menyimpan hasil impor.";
      setImportError(msg);
      toast.error(msg);
    } finally {
      setCommittingImport(false);
    }
  };

  if (!store) {
    return (
      <Alert
        variant="info"
        title="Khusus Pemilik UMKM"
        description="Manajemen produk hanya tersedia untuk akun merchant."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#dcd4be] pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#073642]">
            Produk & Stok
          </h1>
          <p className="text-sm text-[#586e75]">
            Kelola katalog, harga, mutasi stok, dan impor CSV untuk toko web serta agen AI Anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={openImportModal}
            className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fefbf3] text-[#073642] hover:bg-[#eee8d5]"
          >
            <Upload className="h-4 w-4 mr-2" />
            Impor CSV
          </Button>
          <Button
            type="button"
            onClick={openAddModal}
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
          >
            <Plus className="h-4 w-4 mr-2" />
            Tambah Produk
          </Button>
        </div>
      </header>

      {/* Ringkasan Kategori Filter Pills */}
      {categoriesSummary.length > 0 && (
        <section
          aria-label="Ringkasan kategori produk"
          className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
              Ringkasan Kategori
            </h2>
            <span className="text-[11px] text-[#586e75] tabular-nums">
              {categoriesSummary.length} kategori aktif
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Pilih kategori">
            <button
              type="button"
              onClick={() => {
                setCategoryFilter("");
                setPage(1);
              }}
              className={
                !categoryFilter
                  ? "min-h-10 px-3 rounded-md text-xs font-semibold bg-[#073642] text-[#fdf6e3] transition-colors"
                  : "min-h-10 px-3 rounded-md text-xs font-medium border border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] transition-colors"
              }
            >
              Semua Kategori
            </button>
            {categoriesSummary.map((cat) => {
              const active = categoryFilter === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(active ? "" : cat.name);
                    setPage(1);
                  }}
                  className={
                    active
                      ? "min-h-10 px-3 rounded-md text-xs font-semibold bg-[#1b6e68] text-[#fdf6e3] inline-flex items-center gap-2 transition-colors"
                      : "min-h-10 px-3 rounded-md text-xs font-medium border border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-2 transition-colors"
                  }
                >
                  <span>{cat.name}</span>
                  <span
                    className={
                      active
                        ? "rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#fdf6e3]/20 text-[#fdf6e3] tabular-nums"
                        : "rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#eee8d5] text-[#586e75] tabular-nums"
                    }
                  >
                    {cat.product_count}
                  </span>
                  {cat.low_stock_count > 0 && (
                    <span
                      title={`${cat.low_stock_count} produk stok kritis atau menipis`}
                      className={
                        active
                          ? "rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#fdf6e3] text-[#b54012] tabular-nums"
                          : "rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#856400]/15 text-[#856400] tabular-nums"
                      }
                    >
                      {cat.low_stock_count} cek stok
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Filters Toolbar */}
      <section
        aria-label="Filter dan pencarian produk"
        className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 space-y-3"
      >
        <div className="grid gap-3 md:grid-cols-12">
          {/* Search */}
          <div className="relative md:col-span-5">
            <Search className="h-4 w-4 text-[#586e75] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama produk atau SKU..."
              aria-label="Cari nama produk atau SKU"
              className="h-11 rounded-md pl-10 pr-9 bg-[#fdf6e3] border-[#dcd4be]"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setSearchInput("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#586e75] hover:text-[#073642]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Category filter */}
          <div className="md:col-span-3">
            <label htmlFor="filter-category" className="sr-only">
              Filter kategori
            </label>
            <select
              id="filter-category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="h-11 w-full rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3 text-sm text-[#073642] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
            >
              <option value="">Semua Kategori</option>
              {knownCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Sort dropdown */}
          <div className="md:col-span-4">
            <label htmlFor="sort-products" className="sr-only">
              Urutkan produk
            </label>
            <select
              id="sort-products"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              className="h-11 w-full rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3 text-sm text-[#073642] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  Urutkan: {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Stock Status Chips + Archive Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter status stok">
            {[
              { id: "all", label: "Semua Stok" },
              { id: "critical", label: "Kritis (Habis)" },
              { id: "low", label: "Menipis" },
              { id: "safe", label: "Aman" },
            ].map((chip) => {
              const active = stockStatus === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setStockStatus(chip.id);
                    setPage(1);
                  }}
                  className={
                    active
                      ? "min-h-9 px-3 rounded-md text-xs font-semibold bg-[#073642] text-[#fdf6e3] transition-colors"
                      : "min-h-9 px-3 rounded-md text-xs font-medium border border-[#dcd4be] bg-[#fdf6e3] text-[#586e75] hover:bg-[#eee8d5] hover:text-[#073642] transition-colors"
                  }
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <label className="min-h-9 inline-flex items-center gap-2 text-xs font-medium text-[#073642] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => {
                  setIncludeArchived(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-[#dcd4be] accent-[#073642]"
              />
              <span>Tampilkan Arsip</span>
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-9 px-2.5 rounded-md text-xs font-semibold text-[#b54012] hover:bg-[#b54012]/10 inline-flex items-center gap-1"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Main List States */}
      {loading ? (
        <ProdukTableSkeleton />
      ) : loadError ? (
        <div className="rounded-lg border border-[#be2523]/30 bg-[#fefbf3] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-[#be2523] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-base font-semibold text-[#073642]">
                Daftar produk gagal dimuat
              </p>
              <p className="text-sm text-[#586e75]">{loadError}</p>
            </div>
          </div>
          <Button
            type="button"
            onClick={loadProducts}
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3]"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Coba Lagi
          </Button>
        </div>
      ) : products.length > 0 ? (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Produk</TableHead>
                  <TableHead>Kategori & SKU</TableHead>
                  <TableHead>Harga</TableHead>
                  <TableHead>Stok</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((item) => {
                  const badge = getStockBadge(item);
                  return (
                    <TableRow key={item.id} className={!item.is_active ? "opacity-75" : undefined}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-3">
                          {item.image_url ? (
                            <img
                              src={item.image_url}
                              alt={item.name}
                              className="h-11 w-11 rounded-md object-cover border border-[#dcd4be] shrink-0"
                            />
                          ) : (
                            <div className="h-11 w-11 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0">
                              <Package className="h-4 w-4 text-[#586e75]" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="truncate font-semibold text-[#073642]">{item.name}</p>
                              {(item.variants?.length ?? 0) > 0 && (
                                <span className="rounded bg-[#1b6e68]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#1b6e68] shrink-0 tabular-nums">
                                  {item.variants?.length} varian
                                </span>
                              )}
                            </div>
                            {item.description && (
                              <p className="text-xs text-[#586e75] line-clamp-1">
                                {item.description}
                              </p>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-0.5 text-xs">
                          <p className="text-[#073642] font-medium">
                            {item.category || "Tanpa kategori"}
                          </p>
                          {item.sku && (
                            <p className="text-[#586e75] font-mono text-[11px]">SKU: {item.sku}</p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {item.promo_price !== null && item.promo_price !== undefined ? (
                          <div className="flex flex-col">
                            <span className="font-semibold text-[#b54012]">
                              {formatRupiah(item.promo_price)}
                            </span>
                            <span className="text-xs text-[#586e75] line-through">
                              {formatRupiah(item.price)}
                            </span>
                          </div>
                        ) : (
                          formatRupiah(item.price)
                        )}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        <p className="font-semibold text-[#073642]">{item.stock} pcs</p>
                        <p className="text-[11px] text-[#586e75]">Min. {item.min_stock}</p>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={badge.className}>
                          {badge.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openVariantModal(item)}
                            title="Kelola varian produk"
                            className="min-h-10 px-2.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-1.5"
                          >
                            <Layers className="h-3.5 w-3.5 text-[#b54012]" />
                            <span>Varian</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openStockModal(item, "adjust")}
                            title="Atur stok & riwayat"
                            className="min-h-10 px-2.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-1.5"
                          >
                            <ArrowDownUp className="h-3.5 w-3.5 text-[#1b6e68]" />
                            <span>Stok</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit ${item.name}`}
                            onClick={() => openEditModal(item)}
                            className="min-h-10 w-10 rounded-md text-[#073642] hover:bg-[#eee8d5] inline-flex items-center justify-center"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          {item.is_active ? (
                            <button
                              type="button"
                              aria-label={`Arsipkan atau hapus ${item.name}`}
                              onClick={() =>
                                setConfirmTarget({ product: item, mode: "archive" })
                              }
                              className="min-h-10 w-10 rounded-md text-[#be2523] hover:bg-[#be2523]/10 inline-flex items-center justify-center"
                            >
                              <Archive className="h-4 w-4" />
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-label={`Aktifkan kembali ${item.name}`}
                                onClick={() => handleRestoreProduct(item)}
                                className="min-h-10 w-10 rounded-md text-[#596b00] hover:bg-[#596b00]/10 inline-flex items-center justify-center"
                              >
                                <ArchiveRestore className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Hapus permanen ${item.name}`}
                                onClick={() =>
                                  setConfirmTarget({ product: item, mode: "hard_delete" })
                                }
                                className="min-h-10 w-10 rounded-md text-[#be2523] hover:bg-[#be2523]/10 inline-flex items-center justify-center"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {products.map((item) => {
              const badge = getStockBadge(item);
              return (
                <article
                  key={item.id}
                  className={`rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-4 space-y-3 ${
                    !item.is_active ? "opacity-75" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={item.name}
                          className="h-12 w-12 rounded-md object-cover border border-[#dcd4be] shrink-0"
                        />
                      ) : (
                        <div className="h-12 w-12 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0">
                          <Package className="h-5 w-5 text-[#586e75]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#073642] truncate">{item.name}</p>
                        <p className="text-xs text-[#586e75] truncate">
                          {item.category || "Tanpa kategori"}
                          {item.sku ? ` · ${item.sku}` : ""}
                          {(item.variants?.length ?? 0) > 0
                            ? ` · ${item.variants?.length} varian`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" className={`${badge.className} shrink-0`}>
                      {badge.label}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-sm border-t border-[#dcd4be] pt-3">
                    <div className="tabular-nums">
                      {item.promo_price !== null && item.promo_price !== undefined ? (
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-semibold text-[#b54012]">
                            {formatRupiah(item.promo_price)}
                          </span>
                          <span className="text-xs text-[#586e75] line-through">
                            {formatRupiah(item.price)}
                          </span>
                        </div>
                      ) : (
                        <span className="font-semibold text-[#073642]">
                          {formatRupiah(item.price)}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-[#586e75] tabular-nums">
                      Stok: <strong className="text-[#073642]">{item.stock}</strong> (min {item.min_stock})
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openStockModal(item, "adjust")}
                      className="min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] inline-flex items-center justify-center gap-1"
                    >
                      <ArrowDownUp className="h-3.5 w-3.5 text-[#1b6e68]" />
                      <span>Stok</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openVariantModal(item)}
                      className="min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] inline-flex items-center justify-center gap-1"
                    >
                      <Layers className="h-3.5 w-3.5 text-[#b54012]" />
                      <span>Varian</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] inline-flex items-center justify-center gap-1"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                    {item.is_active ? (
                      <button
                        type="button"
                        onClick={() => setConfirmTarget({ product: item, mode: "archive" })}
                        className="min-h-11 rounded-md border border-[#be2523]/30 bg-[#be2523]/5 text-xs font-medium text-[#be2523] inline-flex items-center justify-center gap-1"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        <span>Arsip</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRestoreProduct(item)}
                        className="min-h-11 rounded-md border border-[#596b00]/30 bg-[#596b00]/5 text-xs font-medium text-[#596b00] inline-flex items-center justify-center gap-1"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        <span>Aktifkan</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <NumberedPagination
            page={page}
            totalPages={totalPages}
            total={totalProducts}
            pageSize={pageSize}
            itemLabel="produk"
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </>
      ) : hasActiveFilters ? (
        <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3] py-12 px-6 text-center space-y-4">
          <Search className="h-8 w-8 text-[#586e75] mx-auto" />
          <div className="space-y-1">
            <p className="text-base font-semibold text-[#073642]">
              Tidak ada produk yang cocok dengan filter
            </p>
            <p className="text-sm text-[#586e75] max-w-md mx-auto">
              Coba ubah kata kunci pencarian, kategori, atau filter status stok Anda.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={resetFilters}
            className="min-h-11 px-5 rounded-md border-[#dcd4be] bg-[#fdf6e3]"
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            Reset Semua Filter
          </Button>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3] py-12 px-6 text-center space-y-4">
          <Package className="h-9 w-9 text-[#586e75] mx-auto" />
          <div className="space-y-1">
            <p className="text-base font-semibold text-[#073642]">Belum ada produk di katalog</p>
            <p className="text-sm text-[#586e75] max-w-md mx-auto">
              Tambahkan produk pertama Anda atau impor daftar produk dari file CSV agar toko web dan agen AI siap bekerja.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Button
              type="button"
              onClick={openAddModal}
              className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3]"
            >
              <Plus className="h-4 w-4 mr-2" />
              Tambah Produk Pertama
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={openImportModal}
              className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3]"
            >
              <Upload className="h-4 w-4 mr-2" />
              Impor dari CSV
            </Button>
          </div>
        </div>
      )}

      {/* Modal 1: Add / Edit Product */}
      <Dialog open={productModalOpen} onOpenChange={setProductModalOpen}>
        <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6 sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingProduct ? "Edit Informasi Produk" : "Tambah Produk Baru"}
            </DialogTitle>
            <DialogDescription className="text-[#586e75]">
              {editingProduct
                ? "Perbarui rincian produk. Untuk mengubah jumlah stok dengan alasan tercatat, gunakan tombol Stok."
                : "Lengkapi rincian produk, harga, stok awal, dan foto untuk katalog Anda."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitProduct} className="space-y-4 pt-2">
            {formError && <Alert variant="error" title="Periksa isian formulir" description={formError} />}

            <div className="space-y-1.5">
              <Label htmlFor="prod-name">Nama Produk *</Label>
              <Input
                id="prod-name"
                required
                value={formState.name}
                onChange={(e) => setFormState((p) => ({ ...p, name: e.target.value }))}
                placeholder="Nama produk"
                className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="prod-category">Kategori (Opsional)</Label>
                <CategoryCombobox
                  id="prod-category"
                  value={formState.category}
                  categories={knownCategories}
                  placeholder="Nama kategori"
                  onChange={(nextCat) => setFormState((p) => ({ ...p, category: nextCat }))}
                  onCreateCategory={(newCat) =>
                    setKnownCategories((prev) =>
                      prev.some((c) => c.toLowerCase() === newCat.toLowerCase())
                        ? prev
                        : [...prev, newCat].sort((a, b) => a.localeCompare(b, "id"))
                    )
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prod-sku">Kode SKU (Opsional)</Label>
                <Input
                  id="prod-sku"
                  value={formState.sku}
                  onChange={(e) => setFormState((p) => ({ ...p, sku: e.target.value }))}
                  placeholder="PRD-001"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="prod-price">Harga Normal (Rp) *</Label>
                <Input
                  id="prod-price"
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={formState.price}
                  onChange={(e) => setFormState((p) => ({ ...p, price: e.target.value }))}
                  placeholder="15000"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prod-promo">Diskon Promo (%) (Opsional)</Label>
                <Input
                  id="prod-promo"
                  type="number"
                  min={0}
                  max={99}
                  step={1}
                  value={formState.promo_discount_pct}
                  onChange={(e) =>
                    setFormState((p) => ({ ...p, promo_discount_pct: e.target.value }))
                  }
                  placeholder="0"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
                {(() => {
                  const basePrice = Number(formState.price);
                  const pct = Number(formState.promo_discount_pct);
                  if (
                    formState.promo_discount_pct.trim() &&
                    Number.isFinite(basePrice) &&
                    basePrice > 0 &&
                    Number.isInteger(pct) &&
                    pct > 0 &&
                    pct <= 99
                  ) {
                    const promoVal = Math.round((basePrice * (100 - pct)) / 100);
                    return (
                      <p className="text-xs font-medium text-[#596b00]">
                        Harga promo: Rp{promoVal.toLocaleString("id-ID")}
                      </p>
                    );
                  }
                  return null;
                })()}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {!editingProduct ? (
                <div className="space-y-1.5">
                  <Label htmlFor="prod-stock">Stok Awal</Label>
                  <Input
                    id="prod-stock"
                    type="number"
                    min={0}
                    step={1}
                    value={formState.stock}
                    onChange={(e) => setFormState((p) => ({ ...p, stock: e.target.value }))}
                    placeholder="20"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label>Stok Saat Ini</Label>
                  <div className="h-11 rounded-md border border-[#dcd4be] bg-[#eee8d5]/70 px-3 flex items-center justify-between text-sm">
                    <span className="font-semibold tabular-nums">{editingProduct.stock} pcs</span>
                    <button
                      type="button"
                      onClick={() => {
                        setProductModalOpen(false);
                        openStockModal(editingProduct, "adjust");
                      }}
                      className="text-xs font-semibold text-[#1b6e68] hover:underline"
                    >
                      Atur Stok
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="prod-min">Batas Stok Minimum</Label>
                <Input
                  id="prod-min"
                  type="number"
                  min={0}
                  step={1}
                  value={formState.min_stock}
                  onChange={(e) => setFormState((p) => ({ ...p, min_stock: e.target.value }))}
                  placeholder="5"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>
            </div>

            {/* Image Upload with Preview & 5MB Limit */}
            <div className="space-y-2">
              <Label htmlFor="prod-img">Foto Produk (Maks. 5 MB, JPG/PNG/WebP)</Label>
              <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                {formState.image_url ? (
                  <img
                    src={formState.image_url}
                    alt="Pratinjau foto produk"
                    className="h-16 w-16 rounded-md object-cover border border-[#dcd4be] shrink-0"
                  />
                ) : (
                  <div className="h-16 w-16 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0">
                    <ImagePlus className="h-5 w-5 text-[#586e75]" />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-11 px-4 rounded-md border border-[#dcd4be] bg-[#fefbf3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-2 cursor-pointer">
                    <ImagePlus className="h-4 w-4" />
                    <span>
                      {uploadingImage
                        ? "Mengunggah..."
                        : formState.image_url
                        ? "Ganti Foto"
                        : "Pilih Gambar"}
                    </span>
                    <input
                      id="prod-img"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={handleUploadImage}
                    />
                  </label>
                  {formState.image_url && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setFormState((p) => ({ ...p, image_url: "" }))}
                      className="min-h-11 px-3 rounded-md border-[#dcd4be] text-xs text-[#be2523]"
                    >
                      Hapus Foto
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-desc">Deskripsi (Opsional)</Label>
              <Textarea
                id="prod-desc"
                rows={3}
                value={formState.description}
                onChange={(e) => setFormState((p) => ({ ...p, description: e.target.value }))}
                placeholder="Keterangan singkat ukuran, rasa, atau keunggulan produk..."
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
              />
            </div>

            <DialogFooter className="pt-2 gap-2 bg-transparent border-t-0 mx-0 mb-0 p-0">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-md border-[#dcd4be]"
                onClick={() => setProductModalOpen(false)}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={savingProduct || uploadingImage}
                className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3]"
              >
                {savingProduct
                  ? "Menyimpan..."
                  : editingProduct
                  ? "Simpan Perubahan"
                  : "Simpan Produk"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal 2: Atur Stok & Riwayat Mutasi */}
      <Dialog
        open={Boolean(stockModalProduct)}
        onOpenChange={(open) => {
          if (!open) setStockModalProduct(null);
        }}
      >
        <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6 sm:max-w-xl max-h-[90vh] overflow-y-auto">
          {stockModalProduct && (
            <>
              <DialogHeader>
                <DialogTitle>Kelola Stok: {stockModalProduct.name}</DialogTitle>
                <DialogDescription className="text-[#586e75]">
                  Stok saat ini{" "}
                  <strong className="text-[#073642]">{stockModalProduct.stock} pcs</strong> (batas
                  minimum {stockModalProduct.min_stock} pcs). Setiap perubahan tercatat dengan alasan.
                </DialogDescription>
              </DialogHeader>

              <Tabs
                items={[
                  { id: "adjust", label: "Atur Stok" },
                  { id: "history", label: "Riwayat Mutasi" },
                ]}
                activeId={stockModalTab}
                onChange={handleStockTabChange}
              />

              {stockModalTab === "adjust" ? (
                <form onSubmit={handleSubmitStockAdjustment} className="space-y-4 pt-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleDirectionChange("add")}
                      className={
                        stockDirection === "add"
                          ? "min-h-11 rounded-md bg-[#596b00] text-[#fdf6e3] text-sm font-semibold transition-colors"
                          : "min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-[#073642] text-sm font-medium hover:bg-[#eee8d5]"
                      }
                    >
                      + Tambah Stok
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDirectionChange("subtract")}
                      className={
                        stockDirection === "subtract"
                          ? "min-h-11 rounded-md bg-[#b54012] text-[#fdf6e3] text-sm font-semibold transition-colors"
                          : "min-h-11 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-[#073642] text-sm font-medium hover:bg-[#eee8d5]"
                      }
                    >
                      - Kurangi Stok
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="stock-qty">Jumlah Perubahan (pcs) *</Label>
                    <Input
                      id="stock-qty"
                      type="number"
                      min={1}
                      step={1}
                      required
                      value={stockQty}
                      onChange={(e) => setStockQty(e.target.value)}
                      placeholder="Contoh: 10"
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                    {computedDelta !== 0 && (
                      <p
                        className={`text-xs font-medium ${
                          projectedStock < 0 ? "text-[#be2523]" : "text-[#586e75]"
                        }`}
                      >
                        {projectedStock < 0
                          ? `Stok tidak mencukupi (hasil ${projectedStock} pcs). Maksimal pengurangan ${stockModalProduct.stock} pcs.`
                          : `Perkiraan stok setelah disimpan: ${stockModalProduct.stock} -> ${projectedStock} pcs`}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="stock-reason">Alasan Perubahan *</Label>
                    <select
                      id="stock-reason"
                      value={stockReason}
                      onChange={(e) => setStockReason(e.target.value as StockReasonType)}
                      className="h-11 w-full rounded-md border border-[#dcd4be] bg-[#fdf6e3] px-3 text-sm text-[#073642] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]"
                    >
                      {REASON_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-[#586e75]">
                      {REASON_OPTIONS.find((o) => o.value === stockReason)?.hint}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="stock-note">Catatan Tambahan (Opsional)</Label>
                    <Textarea
                      id="stock-note"
                      rows={2}
                      value={stockNote}
                      onChange={(e) => setStockNote(e.target.value)}
                      placeholder="Contoh: Tambahan stok kiriman pagi"
                      className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
                    />
                  </div>

                  <DialogFooter className="pt-2 gap-2 bg-transparent border-t-0 mx-0 mb-0 p-0">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 rounded-md border-[#dcd4be]"
                      onClick={() => setStockModalProduct(null)}
                    >
                      Tutup
                    </Button>
                    <Button
                      type="submit"
                      disabled={submittingStock || computedDelta === 0 || projectedStock < 0}
                      className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3]"
                    >
                      {submittingStock ? "Menyimpan..." : "Simpan Mutasi Stok"}
                    </Button>
                  </DialogFooter>
                </form>
              ) : (
                <div className="space-y-3 pt-2">
                  {loadingMovements ? (
                    <div className="space-y-2.5 animate-pulse">
                      {[1, 2, 3].map((idx) => (
                        <div key={idx} className="h-16 rounded-md bg-[#eee8d5]" />
                      ))}
                    </div>
                  ) : movementsError ? (
                    <div className="rounded-md border border-[#be2523]/30 bg-[#be2523]/5 p-4 space-y-3">
                      <p className="text-sm text-[#be2523]">{movementsError}</p>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => loadStockMovements(stockModalProduct.id)}
                        className="min-h-10 rounded-md border-[#dcd4be]"
                      >
                        <RefreshCw className="h-3.5 w-3.5 mr-2" />
                        Coba Lagi
                      </Button>
                    </div>
                  ) : movements.length > 0 ? (
                    <ul className="divide-y divide-[#dcd4be] max-h-80 overflow-y-auto pr-1">
                      {movements.map((m) => {
                        const isPositive = m.delta > 0;
                        return (
                          <li key={m.id} className="py-3 first:pt-0 flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge
                                  variant="outline"
                                  className={
                                    isPositive
                                      ? "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 tabular-nums"
                                      : "rounded-md bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30 tabular-nums"
                                  }
                                >
                                  {isPositive ? `+${m.delta}` : m.delta} pcs
                                </Badge>
                                <span className="text-xs font-semibold text-[#073642]">
                                  {REASON_LABEL_MAP[m.reason_type] || m.reason_type}
                                </span>
                                <span className="text-xs text-[#586e75] tabular-nums">
                                  ({m.stock_before} -&gt; {m.stock_after})
                                </span>
                              </div>
                              {m.note && (
                                <p className="text-xs text-[#073642] leading-relaxed">{m.note}</p>
                              )}
                              {m.actor_name && (
                                <p className="text-[11px] text-[#586e75]">Oleh: {m.actor_name}</p>
                              )}
                            </div>
                            <time className="text-[11px] text-[#586e75] whitespace-nowrap shrink-0 tabular-nums">
                              {formatDateTimeWIB(m.created_at)}
                            </time>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="rounded-md border border-dashed border-[#dcd4be] bg-[#fdf6e3] p-6 text-center space-y-1">
                      <History className="h-6 w-6 text-[#586e75] mx-auto" />
                      <p className="text-sm font-medium text-[#073642]">
                        Belum ada riwayat mutasi stok
                      </p>
                      <p className="text-xs text-[#586e75]">
                        Setiap penambahan atau pengurangan stok akan tercatat di sini.
                      </p>
                    </div>
                  )}

                  <DialogFooter className="pt-2 bg-transparent border-t-0 mx-0 mb-0 p-0">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 rounded-md border-[#dcd4be]"
                      onClick={() => setStockModalProduct(null)}
                    >
                      Tutup
                    </Button>
                  </DialogFooter>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal 3: Impor CSV */}
      <Dialog open={importModalOpen} onOpenChange={setImportModalOpen}>
        <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6 sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Impor Katalog Produk dari CSV</DialogTitle>
            <DialogDescription className="text-[#586e75]">
              Unggah file CSV atau tempel datanya. Sistem akan memeriksa setiap baris terlebih dahulu sebelum menyimpan ke katalog Anda.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-[#586e75]">
                <FileSpreadsheet className="h-4 w-4 text-[#1b6e68] shrink-0" />
                <span>
                  Kolom didukung: <strong className="text-[#073642]">name, category, sku, price, stock, min_stock, description</strong>
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadTemplate}
                className="min-h-10 rounded-md border-[#dcd4be] bg-[#fefbf3] text-xs shrink-0"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Unduh Contoh CSV
              </Button>
            </div>

            {importError && <Alert variant="error" title="Impor gagal" description={importError} />}

            {/* File upload */}
            <div className="space-y-1.5">
              <Label htmlFor="csv-file-input">Pilih File CSV (Maks. 2 MB)</Label>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="min-h-11 px-4 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="h-4 w-4" />
                  <span>{importFile ? "Ganti File CSV" : "Unggah File CSV"}</span>
                  <input
                    ref={csvFileInputRef}
                    id="csv-file-input"
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={handleSelectCsvFile}
                  />
                </label>
                {importFile && (
                  <div className="inline-flex items-center gap-2 rounded-md bg-[#eee8d5] px-3 py-1.5 text-xs text-[#073642]">
                    <span className="truncate max-w-[200px]">{importFile.name}</span>
                    <button
                      type="button"
                      aria-label="Hapus file CSV"
                      onClick={() => {
                        setImportFile(null);
                        setImportPreview(null);
                        if (csvFileInputRef.current) csvFileInputRef.current.value = "";
                      }}
                      className="text-[#586e75] hover:text-[#be2523]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Or paste CSV */}
            {!importFile && (
              <div className="space-y-1.5">
                <Label htmlFor="csv-paste">Atau Tempel Teks CSV Langsung</Label>
                <Textarea
                  id="csv-paste"
                  rows={5}
                  value={importCsvText}
                  onChange={(e) => {
                    setImportCsvText(e.target.value);
                    setImportPreview(null);
                  }}
                  placeholder={"name,category,sku,price,stock,min_stock\nKopi Bubuk 250g,Minuman,KOP-01,35000,20,5"}
                  className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3 font-mono text-xs"
                />
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={previewingImport || (!importFile && !importCsvText.trim())}
                onClick={handlePreviewImport}
                className="min-h-11 px-5 rounded-md border-[#073642] text-[#073642] hover:bg-[#eee8d5]"
              >
                {previewingImport ? "Memeriksa Data..." : "Pratinjau & Validasi"}
              </Button>
            </div>

            {/* Validation Preview Result */}
            {importPreview && (
              <div className="space-y-4 border-t border-[#dcd4be] pt-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3 text-center">
                    <p className="text-xs text-[#586e75]">Total Baris</p>
                    <p className="text-lg font-semibold text-[#073642] tabular-nums">
                      {importPreview.total_rows}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#596b00]/30 bg-[#596b00]/10 p-3 text-center">
                    <p className="text-xs text-[#596b00]">Siap Diimpor</p>
                    <p className="text-lg font-semibold text-[#596b00] tabular-nums">
                      {importPreview.valid_count}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#be2523]/30 bg-[#be2523]/10 p-3 text-center">
                    <p className="text-xs text-[#be2523]">Baris Error</p>
                    <p className="text-lg font-semibold text-[#be2523] tabular-nums">
                      {importPreview.error_count}
                    </p>
                  </div>
                </div>

                {importPreview.errors.length > 0 && (
                  <div className="rounded-md border border-[#be2523]/30 bg-[#be2523]/5 p-3.5 space-y-2 max-h-40 overflow-y-auto">
                    <p className="text-xs font-semibold text-[#be2523]">
                      Baris bermasalah (tidak akan diimpor):
                    </p>
                    <ul className="space-y-1 text-xs text-[#073642]">
                      {importPreview.errors.map((errRow, idx) => (
                        <li key={`${errRow.row_number}-${idx}`}>
                          <strong>Baris #{errRow.row_number}</strong>
                          {errRow.name ? ` (${errRow.name})` : ""}: {errRow.errors.join(" ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {importPreview.valid_rows.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#596b00] inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>
                        Pratinjau produk valid ({importPreview.valid_rows.length} baris):
                      </span>
                    </p>
                    <div className="rounded-md border border-[#dcd4be] overflow-x-auto max-h-48 overflow-y-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#eee8d5] text-[#073642]">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Baris</th>
                            <th className="px-3 py-2 font-semibold">Nama</th>
                            <th className="px-3 py-2 font-semibold">Kategori</th>
                            <th className="px-3 py-2 font-semibold">Harga</th>
                            <th className="px-3 py-2 font-semibold">Stok</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#dcd4be] bg-[#fdf6e3]">
                          {importPreview.valid_rows.slice(0, 20).map((row) => (
                            <tr key={row.row_number}>
                              <td className="px-3 py-2 tabular-nums">#{row.row_number}</td>
                              <td className="px-3 py-2 font-medium">{row.name}</td>
                              <td className="px-3 py-2 text-[#586e75]">{row.category || "-"}</td>
                              <td className="px-3 py-2 tabular-nums">{formatRupiah(row.price)}</td>
                              <td className="px-3 py-2 tabular-nums">{row.stock}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            <DialogFooter className="pt-2 gap-2 bg-transparent border-t-0 mx-0 mb-0 p-0">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-md border-[#dcd4be]"
                onClick={() => setImportModalOpen(false)}
              >
                Batal
              </Button>
              <Button
                type="button"
                disabled={committingImport || !importPreview || importPreview.valid_count === 0}
                onClick={handleCommitImport}
                className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3]"
              >
                {committingImport
                  ? "Mengimpor..."
                  : importPreview && importPreview.valid_count > 0
                  ? `Konfirmasi Impor (${importPreview.valid_count} Produk)`
                  : "Konfirmasi Impor"}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal 4: Konfirmasi Arsip / Hapus Permanen */}
      <Dialog
        open={Boolean(confirmTarget)}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null);
        }}
      >
        <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6 sm:max-w-md">
          {confirmTarget && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {confirmTarget.mode === "archive"
                    ? "Arsipkan atau Hapus Produk?"
                    : "Hapus Produk Secara Permanen?"}
                </DialogTitle>
                <DialogDescription className="text-[#586e75] leading-relaxed">
                  {confirmTarget.mode === "archive" ? (
                    <>
                      Produk <strong className="text-[#073642]">{confirmTarget.product.name}</strong>{" "}
                      akan disembunyikan dari toko web dan daftar aktif, tetapi riwayat mutasi stok tetap tersimpan aman. Anda dapat mengaktifkannya kembali kapan saja.
                    </>
                  ) : (
                    <>
                      Produk <strong className="text-[#073642]">{confirmTarget.product.name}</strong>{" "}
                      akan dihapus permanen dari sistem dan tidak dapat dikembalikan lagi.
                    </>
                  )}
                </DialogDescription>
              </DialogHeader>

              {confirmTarget.mode === "archive" && (
                <div className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#586e75]">Ingin menghapus permanen saja?</span>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmTarget({ product: confirmTarget.product, mode: "hard_delete" })
                    }
                    className="font-semibold text-[#be2523] hover:underline"
                  >
                    Pilih Hapus Permanen
                  </button>
                </div>
              )}

              <DialogFooter className="pt-2 gap-2 bg-transparent border-t-0 mx-0 mb-0 p-0">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 rounded-md border-[#dcd4be]"
                  onClick={() => setConfirmTarget(null)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  disabled={processingDelete}
                  onClick={handleConfirmDeleteOrArchive}
                  className={
                    confirmTarget.mode === "archive"
                      ? "min-h-11 px-5 rounded-md bg-[#856400] text-[#fdf6e3] hover:bg-[#856400]/90"
                      : "min-h-11 px-5 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90"
                  }
                >
                  {processingDelete
                    ? "Memproses..."
                    : confirmTarget.mode === "archive"
                    ? "Ya, Arsipkan Produk"
                    : "Ya, Hapus Permanen"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal 5: Kelola Varian Produk */}
      <Dialog
        open={Boolean(variantModalProduct)}
        onOpenChange={(open) => {
          if (!open) {
            setVariantModalProduct(null);
            setConfirmDeleteVariantId(null);
          }
        }}
      >
        <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6 sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          {variantModalProduct && (
            <>
              <DialogHeader>
                <DialogTitle>Varian Produk: {variantModalProduct.name}</DialogTitle>
                <DialogDescription className="text-[#586e75]">
                  Harga dasar{" "}
                  <strong className="text-[#073642]">
                    {formatRupiah(variantModalProduct.promo_price ?? variantModalProduct.price)}
                  </strong>
                  . Tambah pilihan seperti ukuran, rasa, atau kemasan beserta selisih harga dan stok per varian.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5 pt-2">
                {/* Existing Variants List */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
                      Daftar Varian ({variantsList.length})
                    </h3>
                    {editingVariant && (
                      <button
                        type="button"
                        onClick={resetVariantForm}
                        className="text-xs font-semibold text-[#1b6e68] hover:underline"
                      >
                        + Tambah Varian Baru
                      </button>
                    )}
                  </div>

                  {loadingVariants ? (
                    <div className="space-y-2 animate-pulse">
                      <div className="h-14 rounded-md bg-[#eee8d5]" />
                      <div className="h-14 rounded-md bg-[#eee8d5]" />
                    </div>
                  ) : variantsError ? (
                    <div className="rounded-md border border-[#be2523]/30 bg-[#be2523]/5 p-4 space-y-2.5">
                      <p className="text-xs text-[#be2523]">{variantsError}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => loadProductVariants(variantModalProduct.id)}
                        className="min-h-10 rounded-md border-[#dcd4be]"
                      >
                        <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                        Coba Lagi
                      </Button>
                    </div>
                  ) : variantsList.length > 0 ? (
                    <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {variantsList.map((v) => {
                        const basePrice =
                          variantModalProduct.promo_price ?? variantModalProduct.price;
                        const finalPrice = Math.max(0, basePrice + v.price_delta);
                        const isConfirming = confirmDeleteVariantId === v.id;

                        return (
                          <li
                            key={v.id}
                            className={`rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-3 space-y-2 ${
                              !v.is_active ? "opacity-70" : ""
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold text-[#073642]">
                                    {v.name}
                                  </span>
                                  {v.sku && (
                                    <span className="font-mono text-[11px] text-[#586e75]">
                                      SKU: {v.sku}
                                    </span>
                                  )}
                                  {!v.is_active && (
                                    <Badge
                                      variant="outline"
                                      className="rounded text-[10px] bg-[#eee8d5] text-[#586e75] border-[#dcd4be]"
                                    >
                                      Nonaktif
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-[#586e75] tabular-nums">
                                  <span className="font-semibold text-[#073642]">
                                    {formatRupiah(finalPrice)}
                                  </span>
                                  <span>
                                    (
                                    {v.price_delta === 0
                                      ? "Harga standar"
                                      : v.price_delta > 0
                                      ? `+${formatRupiah(v.price_delta)}`
                                      : `-${formatRupiah(Math.abs(v.price_delta))}`}
                                    )
                                  </span>
                                  <span>·</span>
                                  <span
                                    className={
                                      v.stock <= 0
                                        ? "font-semibold text-[#be2523]"
                                        : v.stock <= variantModalProduct.min_stock
                                        ? "font-semibold text-[#856400]"
                                        : "font-semibold text-[#596b00]"
                                    }
                                  >
                                    Stok {v.stock} pcs
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditVariant(v)}
                                  aria-label={`Edit varian ${v.name}`}
                                  className="min-h-10 px-2.5 rounded-md border border-[#dcd4be] bg-[#fefbf3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-1"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDeleteVariantId(isConfirming ? null : v.id)
                                  }
                                  aria-label={`Hapus varian ${v.name}`}
                                  className="min-h-10 w-10 rounded-md border border-[#be2523]/30 bg-[#be2523]/5 text-[#be2523] hover:bg-[#be2523]/15 inline-flex items-center justify-center"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {isConfirming && (
                              <div className="rounded border border-[#be2523]/30 bg-[#be2523]/5 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="text-[#073642]">
                                  Hapus varian <strong>{v.name}</strong> secara permanen?
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteVariantId(null)}
                                    className="min-h-8 px-2.5 rounded border border-[#dcd4be] bg-[#fefbf3] text-[#073642]"
                                  >
                                    Batal
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingVariantId === v.id}
                                    onClick={() => handleDeleteVariant(v)}
                                    className="min-h-8 px-3 rounded bg-[#be2523] text-[#fdf6e3] font-semibold"
                                  >
                                    {deletingVariantId === v.id ? "Menghapus..." : "Ya, Hapus"}
                                  </button>
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="rounded-md border border-dashed border-[#dcd4be] bg-[#fdf6e3] p-5 text-center space-y-1">
                      <Layers className="h-5 w-5 text-[#586e75] mx-auto" />
                      <p className="text-xs font-medium text-[#073642]">
                        Belum ada varian untuk produk ini
                      </p>
                      <p className="text-[11px] text-[#586e75]">
                        Tambahkan varian di bawah jika produk memiliki ukuran, rasa, atau kemasan berbeda.
                      </p>
                    </div>
                  )}
                </div>

                {/* Add / Edit Variant Form */}
                <form
                  onSubmit={handleSaveVariant}
                  className="rounded-md border border-[#dcd4be] bg-[#fdf6e3] p-4 space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#073642]">
                      {editingVariant
                        ? `Edit Varian: ${editingVariant.name}`
                        : "Tambah Varian Baru"}
                    </h3>
                    {editingVariant && (
                      <button
                        type="button"
                        onClick={resetVariantForm}
                        className="text-xs font-medium text-[#586e75] hover:text-[#073642]"
                      >
                        Batal Edit
                      </button>
                    )}
                  </div>

                  {variantFormError && (
                    <Alert
                      variant="error"
                      title="Periksa data varian"
                      description={variantFormError}
                    />
                  )}

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="var-name">Nama Varian *</Label>
                      <Input
                        id="var-name"
                        required
                        value={variantName}
                        onChange={(e) => setVariantName(e.target.value)}
                        placeholder="Ukuran Besar atau Rasa Pedas"
                        className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be]"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="var-sku">SKU Varian (Opsional)</Label>
                      <Input
                        id="var-sku"
                        value={variantSku}
                        onChange={(e) => setVariantSku(e.target.value)}
                        placeholder="Contoh: PRD-001-L"
                        className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be]"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="var-delta">Selisih Harga (Rp)</Label>
                      <Input
                        id="var-delta"
                        type="number"
                        step={1}
                        value={variantPriceDelta}
                        onChange={(e) => setVariantPriceDelta(e.target.value)}
                        placeholder="0"
                        className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be]"
                      />
                      <p className="text-[11px] text-[#586e75] tabular-nums">
                        Harga varian:{" "}
                        <strong className="text-[#073642]">
                          {formatRupiah(
                            Math.max(
                              0,
                              (variantModalProduct.promo_price ?? variantModalProduct.price) +
                                (Number.isFinite(Number(variantPriceDelta))
                                  ? Number(variantPriceDelta)
                                  : 0)
                            )
                          )}
                        </strong>
                      </p>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="var-stock">Stok Varian (pcs) *</Label>
                      <Input
                        id="var-stock"
                        type="number"
                        min={0}
                        step={1}
                        required
                        value={variantStock}
                        onChange={(e) => setVariantStock(e.target.value)}
                        placeholder="10"
                        className="h-11 rounded-md bg-[#fefbf3] border-[#dcd4be]"
                      />
                    </div>
                  </div>

                  {editingVariant && (
                    <label className="min-h-9 inline-flex items-center gap-2 text-xs font-medium text-[#073642] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={variantIsActive}
                        onChange={(e) => setVariantIsActive(e.target.checked)}
                        className="h-4 w-4 rounded border-[#dcd4be] accent-[#073642]"
                      />
                      <span>Varian aktif dan dapat dipilih saat transaksi</span>
                    </label>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setVariantModalProduct(null)}
                      className="min-h-11 rounded-md border-[#dcd4be] bg-[#fefbf3]"
                    >
                      Tutup
                    </Button>
                    <Button
                      type="submit"
                      disabled={savingVariant}
                      className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3]"
                    >
                      {savingVariant
                        ? "Menyimpan..."
                        : editingVariant
                        ? "Simpan Perubahan Varian"
                        : "Tambah Varian"}
                    </Button>
                  </div>
                </form>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ProdukPage() {
  return (
    <Suspense fallback={<ProdukTableSkeleton />}>
      <ProdukPageContent />
    </Suspense>
  );
}
