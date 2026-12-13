"use client";

import { useState } from "react";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  Package,
  Search,
  SlidersHorizontal,
  Store,
  X,
} from "lucide-react";
import { ApprovalCard } from "@/components/shared/ApprovalCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

export default function DesignSystemPage() {
  const [segment, setSegment] = useState<"harian" | "mingguan" | "bulanan">("harian");
  const [demoStatus, setDemoStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [lastAction, setLastAction] = useState("Belum ada aksi.");

  return (
    <div className="min-h-screen bg-[#fdf6e3] text-[#073642] py-12 px-4 md:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Centered Editorial Header */}
        <header className="text-center space-y-2 pb-4">
          <Badge className="rounded-full bg-[#eee8d5] text-[#586e75] border-[#e2dcc8] px-3 py-1">
            Solarized Light • Poppins
          </Badge>
          <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">Design System</h1>
          <p className="text-sm text-[#586e75] max-w-xl mx-auto">
            Sistem desain Pranatara dengan palet Solarized Light yang hangat, nyaman dibaca UMKM, dan konsisten di semua perangkat.
          </p>
        </header>

        {/* Bento Grid Row 1: Buttons + Tags & Badges */}
        <div className="grid gap-5 md:grid-cols-2">
          <Card className="rounded-xl border-[#e2dcc8] bg-[#fefbf3] shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-[#586e75]">
                Buttons
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button className="rounded-full px-6 bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90">
                  Simpan Toko
                </Button>
                <Button
                  variant="outline"
                  className="rounded-full px-6 border-[#073642]/30 bg-transparent hover:bg-[#eee8d5]"
                >
                  Pratinjau
                </Button>
                <Button
                  size="icon"
                  variant="outline"
                  className="rounded-full border-[#e2dcc8] bg-[#eee8d5]/60"
                >
                  <ChevronDown className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="outline"
                  className="rounded-full border-[#e2dcc8] bg-[#eee8d5]/60"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button className="rounded-full px-6 bg-[#eee8d5] text-[#073642] hover:bg-[#e2dcc8]">
                  Draft
                </Button>
                <Button size="sm" className="rounded-full bg-[#cb4b16] text-[#fdf6e3] hover:bg-[#cb4b16]/90">
                  Terbitkan
                </Button>
                <Button size="icon" className="rounded-full bg-[#eee8d5] text-[#073642] hover:bg-[#e2dcc8]">
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-xl border-[#e2dcc8] bg-[#fefbf3] shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-[#586e75]">
                Tags & Badges
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="rounded-full bg-[#cb4b16] text-[#fdf6e3] px-3 py-1">SEMUA</Badge>
                <Badge className="rounded-full bg-[#eee8d5] text-[#073642] px-3 py-1">KULINER</Badge>
                <Badge className="rounded-full bg-[#eee8d5] text-[#073642] px-3 py-1">
                  Stok Menipis <ChevronDown className="h-3 w-3 ml-1 inline" />
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="rounded-full border-[#e2dcc8] text-[#586e75] px-3 py-1">
                  Reset Filter <X className="h-3 w-3 ml-1 inline" />
                </Badge>
                <Badge className="rounded-full bg-[#859900]/15 text-[#859900] border-[#859900]/30" variant="outline">
                  Approved
                </Badge>
                <Badge className="rounded-full bg-[#b58900]/15 text-[#b58900] border-[#b58900]/30" variant="outline">
                  Pending
                </Badge>
                <Badge className="rounded-full bg-[#dc322f]/15 text-[#dc322f] border-[#dc322f]/30" variant="outline">
                  Rejected
                </Badge>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Bento Grid Row 2: Search & Inputs + Segmented Controls & Info Block */}
        <div className="grid gap-5 md:grid-cols-3">
          <Card className="md:col-span-2 rounded-xl border-[#e2dcc8] bg-[#fefbf3] shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-[#586e75]">
                Inputs & Search
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="relative flex items-center">
                <Search className="h-4 w-4 text-[#586e75] absolute left-3.5" />
                <Input
                  placeholder="Cari produk atau riwayat aksi agen..."
                  className="rounded-lg pl-10 pr-20 bg-[#fdf6e3] border-[#e2dcc8]"
                />
                <span className="absolute right-2 rounded-md bg-[#eee8d5] text-[#073642] text-xs font-medium px-2.5 py-1">
                  Filter
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs text-[#586e75]">Sektor UMKM</Label>
                  <Select defaultValue="kuliner">
                    <SelectTrigger className="rounded-xl bg-[#fdf6e3] border-[#e2dcc8]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="kuliner">Kuliner</SelectItem>
                      <SelectItem value="ritel">Ritel</SelectItem>
                      <SelectItem value="jasa">Jasa</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-[#586e75]">Catatan</Label>
                  <Textarea
                    rows={1}
                    placeholder="Instruksi singkat untuk agen..."
                    className="rounded-xl bg-[#fdf6e3] border-[#e2dcc8] min-h-9"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-5">
            <Card className="rounded-xl border-[#e2dcc8] bg-[#fefbf3] shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-[#586e75]">
                  Segmented Control
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="inline-flex rounded-full border border-[#e2dcc8] bg-[#fdf6e3] p-1 w-full">
                  {(["harian", "mingguan", "bulanan"] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setSegment(item)}
                      className={`flex-1 rounded-full py-1.5 text-xs font-medium capitalize transition-colors ${
                        segment === item
                          ? "bg-[#073642] text-[#fdf6e3]"
                          : "text-[#586e75] hover:text-[#073642]"
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-xl border-[#e2dcc8] bg-[#eee8d5]/60 shadow-none">
              <CardContent className="pt-5 flex items-start gap-2.5 text-xs text-[#586e75]">
                <CheckCircle2 className="h-4 w-4 text-[#2aa198] shrink-0 mt-0.5" />
                <p>
                  Setiap aksi kritis agen (publikasi toko, diskon, auto-post) wajib melewati persetujuan pemilik UMKM.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Bento Grid Row 3: Dashboard KPIs */}
        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="rounded-xl border-[#e2dcc8] bg-[#fefbf3] shadow-none">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium text-[#586e75]">Total Produk</CardTitle>
              <Package className="h-4 w-4 text-[#2aa198]" />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">24</p>
              <p className="text-xs text-[#cb4b16]">3 stok menipis</p>
            </CardContent>
          </Card>
          <Card className="rounded-xl border-[#e2dcc8] bg-[#fefbf3] shadow-none">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium text-[#586e75]">Toko Publik</CardTitle>
              <Store className="h-4 w-4 text-[#268bd2]" />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">Aktif</p>
              <p className="text-xs text-[#586e75]">/toko/kopi-nusantara</p>
            </CardContent>
          </Card>
          <Card className="rounded-xl border-[#e2dcc8] bg-[#fefbf3] shadow-none">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium text-[#586e75]">Persetujuan Agen</CardTitle>
              <Bot className="h-4 w-4 text-[#cb4b16]" />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">1 Pending</p>
              <p className="text-xs text-[#586e75]">Menunggu review Anda</p>
            </CardContent>
          </Card>
        </div>

        {/* Bento Grid Row 4: HITL Approval Card */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#586e75]">
              Human-in-the-Loop Approval Card
            </h2>
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full text-xs"
              onClick={() => {
                setDemoStatus("pending");
                setLastAction("Reset ke pending.");
              }}
            >
              Reset Demo
            </Button>
          </div>
          <ApprovalCard
            approvalId={1}
            status={demoStatus}
            proposal={{
              action_type: "promo_post",
              summary: "Usulan promo diskon 15% untuk 'Kopi Susu Gula Aren' dan auto-post ke Telegram.",
              reasoning:
                "Produk ini memiliki penjualan terendah minggu ini (2 terjual) namun stok masih 40 pcs. Diskon 15% menjaga margin tetap aman.",
            }}
            onApprove={() => {
              setDemoStatus("approved");
              setLastAction("Disetujui: Agen mengeksekusi promo & auto-post.");
            }}
            onReject={(_, reason) => {
              setDemoStatus("rejected");
              setLastAction(`Ditolak dengan alasan: "${reason}" → Agen akan merevisi.`);
            }}
          />
          <p className="text-xs text-[#586e75]">Status interaksi: {lastAction}</p>
        </section>
      </div>
    </div>
  );
}
