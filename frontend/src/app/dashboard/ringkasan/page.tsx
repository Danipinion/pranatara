"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bot, ExternalLink, Package, Settings, Store } from "lucide-react";
import { useDashboard } from "@/components/providers/DashboardContext";
import { ChannelMetricCard, SparklineMetricCard } from "@/components/shared/MetricCards";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { apiFetch, type AgentApprovalItem, type ProductItem } from "@/lib/api";

export default function RingkasanPage() {
  const { user, store } = useDashboard();
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [approvals, setApprovals] = useState<AgentApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function fetchStats() {
      if (!store) {
        setLoading(false);
        return;
      }
      try {
        const [prodData, appData] = await Promise.all([
          apiFetch<ProductItem[]>("/api/v1/products", {}, true),
          apiFetch<AgentApprovalItem[]>("/api/v1/agent/approvals", {}, true),
        ]);
        if (!active) return;
        setProducts(prodData);
        setApprovals(appData);
      } finally {
        if (active) setLoading(false);
      }
    }
    fetchStats();
    return () => {
      active = false;
    };
  }, [store]);

  if (loading) {
    return (
      <div className="py-16 flex justify-center">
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

  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#dcd4be] pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {store ? store.name : `Halo, ${user.username}`}
          </h1>
          <p className="text-sm text-[#586e75]">
            {store
              ? `${store.city || ""}, ${store.province || ""} • Sektor ${store.sector}`
              : "Ringkasan aktivitas akun Anda."}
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

      {store ? (
        <>
          <section aria-label="Metrik utama" className="grid gap-5 md:grid-cols-3">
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
          </section>

          {pendingApprovals.length > 0 && (
            <Alert
              variant="warning"
              title={`${pendingApprovals.length} usulan agen menunggu persetujuan Anda`}
              description="Buka menu Agen AI untuk meninjau, menyetujui, atau meminta revisi usulan."
            />
          )}

          {/* Quick Navigation Cards */}
          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Langkah Cepat</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                {
                  href: "/dashboard/agen",
                  title: "Jalankan Agen AI",
                  desc: "Terbitkan toko web atau buat promosi otomatis ke Telegram.",
                  icon: Bot,
                },
                {
                  href: "/dashboard/produk",
                  title: "Kelola Produk & Stok",
                  desc: "Tambah produk, unggah foto ke MinIO, dan pantau stok menipis.",
                  icon: Package,
                },
                {
                  href: "/dashboard/pengaturan",
                  title: "Pengaturan Usaha",
                  desc: "Perbarui alamat toko, nomor WhatsApp, dan gaya bahasa agen.",
                  icon: Settings,
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <Link
                    key={card.href}
                    href={card.href}
                    className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 hover:border-[#073642] transition-colors flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <Icon className="h-5 w-5 text-[#b54012]" />
                      <p className="text-sm font-semibold text-[#073642]">{card.title}</p>
                      <p className="text-xs text-[#586e75] leading-relaxed">{card.desc}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#073642]">
                      Buka <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        </>
      ) : (
        <Alert
          variant="info"
          title="Akun Pembeli"
          description="Anda masuk dengan peran pembeli. Kelola keamanan sesi perangkat melalui menu Keamanan."
        />
      )}
    </div>
  );
}
