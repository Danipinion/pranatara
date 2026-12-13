"use client";

import { useCallback, useEffect, useState } from "react";
import { ImagePlus, Package, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/DashboardContext";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, type ProductItem } from "@/lib/api";

function formatRupiah(value: number): string {
  return `Rp${value.toLocaleString("id-ID")}`;
}

export default function ProdukPage() {
  const { store } = useDashboard();
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addingProduct, setAddingProduct] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [newProduct, setNewProduct] = useState({
    name: "",
    price: "",
    stock: "",
    min_stock: "5",
    description: "",
    image_url: "",
  });

  const loadProducts = useCallback(async () => {
    if (!store) {
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<ProductItem[]>("/api/v1/products", {}, true);
      setProducts(data);
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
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
      setNewProduct((prev) => ({ ...prev, image_url: res.image_url }));
      toast.success("Foto produk berhasil diunggah.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengunggah foto.");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProduct.name.trim() || !newProduct.price) {
      toast.error("Nama dan harga produk wajib diisi.");
      return;
    }
    setAddingProduct(true);
    try {
      await apiFetch(
        "/api/v1/products",
        {
          method: "POST",
          body: JSON.stringify({
            name: newProduct.name.trim(),
            price: Number(newProduct.price),
            stock: Number(newProduct.stock || 0),
            min_stock: Number(newProduct.min_stock || 5),
            description: newProduct.description.trim() || null,
            image_url: newProduct.image_url || null,
          }),
        },
        true
      );
      setNewProduct({
        name: "",
        price: "",
        stock: "",
        min_stock: "5",
        description: "",
        image_url: "",
      });
      setAddModalOpen(false);
      toast.success("Produk berhasil ditambahkan.");
      await loadProducts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menambah produk.");
    } finally {
      setAddingProduct(false);
    }
  };

  const handleDeleteProduct = async (id: number) => {
    try {
      await apiFetch(`/api/v1/products/${id}`, { method: "DELETE" }, true);
      toast.success("Produk dihapus.");
      await loadProducts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus produk.");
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

  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#dcd4be] pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Produk & Stok</h1>
          <p className="text-sm text-[#586e75]">
            Kelola katalog produk yang tampil di toko web dan dipantau agen AI.
          </p>
        </div>

        <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
          <DialogTrigger className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] text-sm font-medium inline-flex items-center justify-center hover:bg-[#073642]/90 transition-colors self-start">
            <Plus className="h-4 w-4 mr-2" />
            Tambah Produk
          </DialogTrigger>
          <DialogContent className="rounded-lg border-[#dcd4be] bg-[#fefbf3] p-6">
            <DialogHeader>
              <DialogTitle>Tambah Produk Baru</DialogTitle>
              <DialogDescription className="text-[#586e75]">
                Lengkapi informasi produk dan foto (opsional) untuk katalog Anda.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAddProduct} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="prod-name">Nama Produk</Label>
                <Input
                  id="prod-name"
                  required
                  value={newProduct.name}
                  onChange={(e) => setNewProduct((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Nama produk"
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="prod-price">Harga (Rp)</Label>
                  <Input
                    id="prod-price"
                    type="number"
                    min={0}
                    required
                    value={newProduct.price}
                    onChange={(e) => setNewProduct((p) => ({ ...p, price: e.target.value }))}
                    placeholder="15000"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prod-stock">Stok</Label>
                  <Input
                    id="prod-stock"
                    type="number"
                    min={0}
                    value={newProduct.stock}
                    onChange={(e) => setNewProduct((p) => ({ ...p, stock: e.target.value }))}
                    placeholder="20"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prod-min">Stok Min.</Label>
                  <Input
                    id="prod-min"
                    type="number"
                    min={0}
                    value={newProduct.min_stock}
                    onChange={(e) => setNewProduct((p) => ({ ...p, min_stock: e.target.value }))}
                    placeholder="5"
                    className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prod-img">Foto Produk (MinIO)</Label>
                <div className="flex items-center gap-3">
                  <label className="min-h-10 px-4 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-2 cursor-pointer">
                    <ImagePlus className="h-4 w-4" />
                    <span>{uploadingImage ? "Mengunggah..." : "Pilih Gambar"}</span>
                    <input
                      id="prod-img"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={handleUploadImage}
                    />
                  </label>
                  {newProduct.image_url && (
                    <span className="text-xs text-[#596b00] font-medium truncate">
                      Gambar siap dipakai
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prod-desc">Deskripsi (Opsional)</Label>
                <Textarea
                  id="prod-desc"
                  rows={2}
                  value={newProduct.description}
                  onChange={(e) => setNewProduct((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Deskripsi produk..."
                  className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
                />
              </div>

              <DialogFooter className="pt-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 rounded-md border-[#dcd4be]"
                  onClick={() => setAddModalOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={addingProduct || uploadingImage}
                  className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3]"
                >
                  {addingProduct ? "Menyimpan..." : "Simpan Produk"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </header>

      {products.length > 0 && (
        <div className="relative flex items-center max-w-md">
          <Search className="h-4 w-4 text-[#586e75] absolute left-3.5 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari produk..."
            className="h-11 rounded-md pl-10 bg-[#fefbf3] border-[#dcd4be]"
          />
        </div>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Spinner size="md" />
        </div>
      ) : filteredProducts.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Produk</TableHead>
              <TableHead>Harga</TableHead>
              <TableHead>Stok</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredProducts.map((item) => {
              const isLow = item.stock <= item.min_stock;
              return (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-3">
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={item.name}
                          className="h-10 w-10 rounded-md object-cover border border-[#dcd4be] shrink-0"
                        />
                      ) : (
                        <div className="h-10 w-10 rounded-md bg-[#eee8d5] flex items-center justify-center shrink-0">
                          <Package className="h-4 w-4 text-[#586e75]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate">{item.name}</p>
                        {item.description && (
                          <p className="text-xs text-[#586e75] line-clamp-1">{item.description}</p>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {item.promo_price ? (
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
                  <TableCell className="tabular-nums">{item.stock} pcs</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={
                        isLow
                          ? "rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30"
                          : "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30"
                      }
                    >
                      {isLow ? "Stok Menipis" : "Aman"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <button
                      type="button"
                      aria-label={`Hapus ${item.name}`}
                      onClick={() => handleDeleteProduct(item.id)}
                      className="min-h-9 px-2.5 rounded-md text-[#be2523] hover:bg-[#be2523]/10 inline-flex items-center"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <div className="rounded-lg border border-dashed border-[#dcd4be] bg-[#fefbf3] py-12 px-6 text-center space-y-3">
          <Package className="h-8 w-8 text-[#586e75] mx-auto" />
          <p className="text-base font-semibold">Belum ada produk di katalog</p>
          <p className="text-sm text-[#586e75] max-w-md mx-auto">
            Tambahkan produk pertama Anda agar agen AI dapat menyusun toko web dan memantau stok secara otomatis.
          </p>
        </div>
      )}
    </div>
  );
}
