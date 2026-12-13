"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  ExternalLink,
  Laptop,
  Package,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Store,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/shared/AppShell";
import { ApprovalCard } from "@/components/shared/ApprovalCard";
import { ChannelMetricCard, SparklineMetricCard } from "@/components/shared/MetricCards";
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
import { Tabs } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  apiFetch,
  clearTokens,
  getAccessToken,
  type AgentApprovalItem,
  type ProductItem,
  type SessionItem,
  type StoreProfile,
  type UserProfile,
} from "@/lib/api";

function formatRupiah(value: number): string {
  return `Rp${value.toLocaleString("id-ID")}`;
}

export default function DashboardPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [store, setStore] = useState<StoreProfile | null>(null);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [approvals, setApprovals] = useState<AgentApprovalItem[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);

  // Agent Runner state
  const [agentGoal, setAgentGoal] = useState("");
  const [runningAgent, setRunningAgent] = useState(false);
  const [decidingId, setDecidingId] = useState<number | null>(null);
  const [approvalTab, setApprovalTab] = useState("pending");

  // Product Search & Quick Add modal
  const [search, setSearch] = useState("");
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addingProduct, setAddingProduct] = useState(false);
  const [newProduct, setNewProduct] = useState({
    name: "",
    price: "",
    stock: "",
    min_stock: "5",
    description: "",
  });

  const loadWorkspace = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    try {
      const me = await apiFetch<UserProfile>("/api/v1/auth/me", {}, true);
      if (me.role === "merchant" && !me.has_store) {
        router.replace("/onboarding");
        return;
      }
      setUser(me);

      const sessionData = await apiFetch<SessionItem[]>("/api/v1/auth/sessions", {}, true);
      setSessions(sessionData);

      if (me.role === "merchant") {
        const [storeData, productData, approvalData] = await Promise.all([
          apiFetch<StoreProfile>("/api/v1/stores/me", {}, true),
          apiFetch<ProductItem[]>("/api/v1/products", {}, true),
          apiFetch<AgentApprovalItem[]>("/api/v1/agent/approvals", {}, true),
        ]);
        setStore(storeData);
        setProducts(productData);
        setApprovals(approvalData);
      }
      setLoading(false);
    } catch {
      clearTokens();
      router.replace("/login");
    }
  }, [router]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleRunAgent = async (goalOverride?: string) => {
    const goal = (goalOverride ?? agentGoal).trim();
    if (goal.length < 3) {
      toast.error("Masukkan instruksi minimal 3 karakter.");
      return;
    }
    setRunningAgent(true);
    try {
      await apiFetch(
        "/api/v1/agent/run",
        {
          method: "POST",
          body: JSON.stringify({ goal }),
        },
        true
      );
      setAgentGoal("");
      setApprovalTab("pending");
      toast.success("Agen selesai menganalisis dan mengajukan usulan persetujuan.");
      await loadWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menjalankan agen AI.");
    } finally {
      setRunningAgent(false);
    }
  };

  const handleDecision = async (approvalId: number, decision: "approve" | "reject", reason?: string) => {
    setDecidingId(approvalId);
    try {
      await apiFetch(
        `/api/v1/agent/approvals/${approvalId}/decide`,
        {
          method: "POST",
          body: JSON.stringify({ decision, reason: reason || null }),
        },
        true
      );
      if (decision === "approve") {
        toast.success("Usulan disetujui dan langsung dieksekusi oleh agen.");
      } else {
        toast.info("Alasan penolakan dikirim. Agen telah menyiapkan revisi baru.");
      }
      await loadWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memproses keputusan.");
    } finally {
      setDecidingId(null);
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
          }),
        },
        true
      );
      setNewProduct({ name: "", price: "", stock: "", min_stock: "5", description: "" });
      setAddModalOpen(false);
      toast.success("Produk berhasil ditambahkan.");
      await loadWorkspace();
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
      await loadWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus produk.");
    }
  };

  const handleRevokeSession = async (sessionId: number, isCurrent: boolean) => {
    try {
      await apiFetch(`/api/v1/auth/sessions/${sessionId}`, { method: "DELETE" }, true);
      if (isCurrent) {
        clearTokens();
        router.replace("/login");
        return;
      }
      toast.success("Sesi perangkat berhasil di-logout.");
      await loadWorkspace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengakhiri sesi.");
    }
  };

  const handleLogoutAll = async () => {
    try {
      await apiFetch("/api/v1/auth/logout-all", { method: "POST" }, true);
      clearTokens();
      toast.success("Semua perangkat berhasil di-logout.");
      router.replace("/login");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal logout semua sesi.");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fdf6e3] text-[#073642] flex items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  const lowStockCount = products.filter((p) => p.stock <= p.min_stock).length;
  const healthyStockPct =
    products.length > 0
      ? Math.round(((products.length - lowStockCount) / products.length) * 100)
      : 100;
  const pendingApprovals = approvals.filter((a) => a.status === "pending");
  const approvedCount = approvals.filter((a) => a.status === "approved").length;
  const visibleApprovals =
    approvalTab === "pending"
      ? pendingApprovals
      : approvals.filter((a) => a.status !== "pending");

  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <AppShell
      storeName={store?.name}
      storeSector={store?.sector}
      username={user?.username}
    >
      <div className="space-y-10">
        {/* Header Row */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#dcd4be] pb-6">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              {store ? store.name : `Halo, ${user?.username}`}
            </h1>
            <p className="text-sm text-[#586e75]">
              {store
                ? `${store.city || ""}, ${store.province || ""} • Sektor ${store.sector}`
                : "Kelola akun dan aktivitas Anda di Pranatara."}
            </p>
          </div>
          {store && (
            <div className="flex flex-wrap items-center gap-3">
              <Badge
                variant="outline"
                className={
                  store.is_published
                    ? "rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 px-3 py-1.5"
                    : "rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30 px-3 py-1.5"
                }
              >
                {store.is_published ? "Toko Publik Aktif" : "Toko Belum Tayang"}
              </Badge>
              {store.is_published && (
                <a
                  href={`/toko/${store.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-10 px-4 rounded-md border border-[#dcd4be] bg-[#fefbf3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] inline-flex items-center gap-1.5"
                >
                  <span>Buka /toko/{store.slug}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}
        </header>

        {/* Merchant KPIs */}
        {store && (
          <section aria-label="Ringkasan metrik" className="space-y-5">
            <div className="grid gap-5 md:grid-cols-3">
              <SparklineMetricCard
                title="Total Produk"
                period="Katalog"
                value={`${products.length} SKU`}
                delta={lowStockCount > 0 ? `${lowStockCount} tipis` : "Aman"}
                deltaLabel="status stok"
                positive={lowStockCount === 0}
                points={[
                  Math.max(products.length - 3, 0),
                  Math.max(products.length - 2, 0),
                  Math.max(products.length - 1, 0),
                  products.length,
                ]}
                peakLabel={`${healthyStockPct}%`}
                strokeColor="#1b6e68"
              />
              <ChannelMetricCard
                icon={<Store className="h-5 w-5 text-[#fdf6e3]" />}
                iconBg="bg-[#073642]"
                name="Toko Web Publik"
                subtitle={`/toko/${store.slug}`}
                primaryValue={store.is_published ? "Aktif" : "Draf"}
                delta={store.sector}
                positive={store.is_published}
                primaryCaption="Template adaptif sektor"
                score={store.is_published ? 100 : 50}
                scoreCaption="Kesiapan"
              />
              <ChannelMetricCard
                icon={<Bot className="h-5 w-5 text-[#fdf6e3]" />}
                iconBg="bg-[#b54012]"
                name="Asisten Agen AI"
                subtitle="Human-in-the-Loop"
                primaryValue={`${pendingApprovals.length} Pending`}
                delta={`${approvedCount} selesai`}
                positive={pendingApprovals.length === 0}
                primaryCaption="Antrean persetujuan"
                score={
                  approvals.length > 0
                    ? Math.round((approvedCount / approvals.length) * 100)
                    : 100
                }
                scoreCaption="Disetujui"
              />
            </div>
          </section>
        )}

        {/* Agentic AI & HITL Section */}
        {store && (
          <section id="agen-ai" className="scroll-mt-20 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-semibold">Asisten Agen AI & Persetujuan</h2>
                <p className="text-sm text-[#586e75]">
                  Beri instruksi singkat. Agen akan menganalisis data toko dan berhenti di kartu persetujuan sebelum mengeksekusi aksi.
                </p>
              </div>
            </div>

            {/* Agent Command Box */}
            <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <Input
                  value={agentGoal}
                  onChange={(e) => setAgentGoal(e.target.value)}
                  placeholder="Instruksi untuk agen..."
                  className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be] flex-1"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleRunAgent();
                    }
                  }}
                />
                <Button
                  type="button"
                  disabled={runningAgent}
                  onClick={() => handleRunAgent()}
                  className="min-h-11 px-6 rounded-md bg-[#b54012] text-[#fdf6e3] hover:bg-[#b54012]/90 shrink-0"
                >
                  {runningAgent ? (
                    <>
                      <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                      Menganalisis...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4 mr-2" />
                      Jalankan Agen
                    </>
                  )}
                </Button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={runningAgent}
                  onClick={() => handleRunAgent("Buatkan konfigurasi dan terbitkan toko web publik")}
                  className="min-h-9 px-3.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] transition-colors"
                >
                  + Terbitkan Toko Web
                </button>
                <button
                  type="button"
                  disabled={runningAgent}
                  onClick={() =>
                    handleRunAgent("Analisis stok produk dan buat promo untuk produk sepi ke Telegram")
                  }
                  className="min-h-9 px-3.5 rounded-md border border-[#dcd4be] bg-[#fdf6e3] text-xs font-medium text-[#073642] hover:bg-[#eee8d5] transition-colors"
                >
                  + Analisis Stok & Promo Telegram
                </button>
              </div>
            </div>

            {/* Approvals Tabs & List */}
            <Tabs
              activeId={approvalTab}
              onChange={setApprovalTab}
              items={[
                { id: "pending", label: "Menunggu Persetujuan", count: pendingApprovals.length },
                { id: "history", label: "Riwayat Keputusan", count: approvals.length - pendingApprovals.length },
              ]}
            />

            {visibleApprovals.length > 0 ? (
              <div className="space-y-4">
                {visibleApprovals.map((item) => (
                  <ApprovalCard
                    key={item.id}
                    approvalId={item.id}
                    status={item.status}
                    isSubmitting={decidingId === item.id}
                    proposal={{
                      action_type: item.action_type,
                      summary:
                        item.payload?.summary ||
                        `Usulan aksi ${item.action_type.replace("_", " ")}`,
                      reasoning: item.payload?.reasoning,
                      payload: item.payload?.payload,
                    }}
                    onApprove={(id) => handleDecision(id, "approve")}
                    onReject={(id, reason) => handleDecision(id, "reject", reason)}
                  />
                ))}
              </div>
            ) : (
              <Alert
                variant="info"
                title={
                  approvalTab === "pending"
                    ? "Belum ada usulan menunggu persetujuan"
                    : "Belum ada riwayat keputusan agen"
                }
                description="Pilih salah satu aksi cepat di atas atau ketik instruksi agar agen menganalisis data toko Anda."
              />
            )}
          </section>
        )}

        {/* Products Management Section */}
        {store && (
          <section id="produk" className="scroll-mt-20 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Daftar Produk & Stok</h2>
                <p className="text-sm text-[#586e75]">
                  Data produk di sini menjadi sumber analisis agen dan katalog toko web Anda.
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
                      Masukkan detail produk agar tampil di toko web dan dipantau agen AI.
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
                          onChange={(e) =>
                            setNewProduct((p) => ({ ...p, min_stock: e.target.value }))
                          }
                          placeholder="5"
                          className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="prod-desc">Deskripsi (Opsional)</Label>
                      <Textarea
                        id="prod-desc"
                        rows={2}
                        value={newProduct.description}
                        onChange={(e) =>
                          setNewProduct((p) => ({ ...p, description: e.target.value }))
                        }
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
                        disabled={addingProduct}
                        className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3]"
                      >
                        {addingProduct ? "Menyimpan..." : "Simpan Produk"}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </div>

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

            {filteredProducts.length > 0 ? (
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
                          <p>{item.name}</p>
                          {item.description && (
                            <p className="text-xs text-[#586e75] line-clamp-1">{item.description}</p>
                          )}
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
          </section>
        )}

        {/* Active Sessions & Security Section */}
        <section id="sesi" className="scroll-mt-20 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#1b6e68]" />
              <h2 className="text-xl font-semibold">Sesi Perangkat Aktif</h2>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleLogoutAll}
              className="min-h-10 px-4 rounded-md border-[#be2523]/40 text-[#be2523] hover:bg-[#be2523]/10 self-start"
            >
              Logout Semua Perangkat
            </Button>
          </div>

          <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] divide-y divide-[#dcd4be]">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <Laptop className="h-5 w-5 text-[#586e75] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-medium truncate max-w-md">{s.device_info}</p>
                      {s.is_current && (
                        <Badge
                          variant="outline"
                          className="rounded-md bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30 text-[11px]"
                        >
                          Perangkat Ini
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-[#586e75] mt-0.5">
                      IP: {s.ip_address} • Login:{" "}
                      {new Date(s.login_at).toLocaleString("id-ID")}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRevokeSession(s.id, s.is_current)}
                  className="min-h-9 px-3 rounded-md text-xs text-[#be2523] hover:bg-[#be2523]/10 self-start sm:self-center"
                >
                  Keluar
                </Button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
