"use client";

import { useState } from "react";
import { Bot, CheckCircle2, Package, Sparkles, Store } from "lucide-react";
import { ApprovalCard } from "@/components/shared/ApprovalCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
  const [demoStatus, setDemoStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [lastAction, setLastAction] = useState<string>("Belum ada aksi.");

  return (
    <div className="min-h-screen bg-muted/30 py-10 px-4 md:px-8">
      <div className="max-w-5xl mx-auto space-y-10">
        {/* Header */}
        <header className="space-y-2 border-b pb-6">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">Pranatara UI Kit</Badge>
            <Badge variant="outline">v0.1.0</Badge>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Design System Pranatara</h1>
          <p className="text-muted-foreground">
            Kumpulan komponen, tipografi, warna, dan pola interaksi standar untuk seluruh halaman aplikasi.
          </p>
        </header>

        {/* 1. Colors & Typography */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">1. Warna & Tipografi</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="rounded-lg border bg-background p-3 space-y-2">
              <div className="h-12 rounded-md bg-primary" />
              <p className="text-xs font-medium">Primary</p>
            </div>
            <div className="rounded-lg border bg-background p-3 space-y-2">
              <div className="h-12 rounded-md bg-secondary" />
              <p className="text-xs font-medium">Secondary</p>
            </div>
            <div className="rounded-lg border bg-background p-3 space-y-2">
              <div className="h-12 rounded-md bg-muted" />
              <p className="text-xs font-medium">Muted</p>
            </div>
            <div className="rounded-lg border bg-background p-3 space-y-2">
              <div className="h-12 rounded-md bg-destructive" />
              <p className="text-xs font-medium">Destructive</p>
            </div>
          </div>

          <Card>
            <CardContent className="pt-6 space-y-2">
              <h1 className="text-3xl font-bold">Heading 1 — Judul Halaman</h1>
              <h2 className="text-2xl font-semibold">Heading 2 — Judul Bagian</h2>
              <h3 className="text-lg font-medium">Heading 3 — Judul Kartu</h3>
              <p className="text-sm text-muted-foreground">
                Body text — Digunakan untuk deskripsi produk, ringkasan analisis agen, dan panduan user awam.
              </p>
            </CardContent>
          </Card>
        </section>

        {/* 2. Buttons & Badges */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">2. Tombol & Badge Status</h2>
          <Card>
            <CardContent className="pt-6 space-y-6">
              <div className="flex flex-wrap gap-3">
                <Button>Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="destructive">Destructive</Button>
                <Button size="sm">Small</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge>Default</Badge>
                <Badge variant="secondary">Secondary</Badge>
                <Badge variant="outline">Outline</Badge>
                <Badge className="bg-amber-100 text-amber-800 border-amber-200" variant="outline">
                  Pending Approval
                </Badge>
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200" variant="outline">
                  Approved
                </Badge>
                <Badge className="bg-rose-100 text-rose-800 border-rose-200" variant="outline">
                  Rejected
                </Badge>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* 3. Form Controls */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">3. Komponen Form</h2>
          <Card>
            <CardContent className="pt-6 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="ds-name">Nama Toko / Produk</Label>
                <Input id="ds-name" placeholder="Contoh: Kopi Susu Gula Aren" />
              </div>
              <div className="space-y-2">
                <Label>Sektor Usaha</Label>
                <Select defaultValue="kuliner">
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih sektor" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="kuliner">Kuliner</SelectItem>
                    <SelectItem value="ritel">Ritel / Toko</SelectItem>
                    <SelectItem value="jasa">Jasa</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="ds-desc">Deskripsi Singkat</Label>
                <Textarea id="ds-desc" placeholder="Tulis deskripsi produk atau catatan..." rows={2} />
              </div>
            </CardContent>
          </Card>
        </section>

        {/* 4. Stat Cards & Dialog */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">4. Kartu Ringkasan & Dialog</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Total Produk</CardTitle>
                <Package className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">24</p>
                <p className="text-xs text-muted-foreground">3 stok menipis</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Status Toko</CardTitle>
                <Store className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">Aktif</p>
                <p className="text-xs text-muted-foreground">/toko/kopi-nusantara</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Aksi Agen AI</CardTitle>
                <Bot className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">1 Pending</p>
                <p className="text-xs text-muted-foreground">Menunggu persetujuan</p>
              </CardContent>
            </Card>
          </div>

          <Dialog>
            <DialogTrigger className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium shadow-xs hover:bg-accent hover:text-accent-foreground">
              <Sparkles className="h-4 w-4 mr-2" />
              Buka Contoh Dialog
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Pratinjau Dialog Pranatara</DialogTitle>
                <DialogDescription>
                  Digunakan untuk form tambah produk, pratinjau toko, atau detail aktivitas agen.
                </DialogDescription>
              </DialogHeader>
              <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 p-3 rounded-md">
                <CheckCircle2 className="h-4 w-4" />
                Komponen dialog siap digunakan di seluruh halaman.
              </div>
            </DialogContent>
          </Dialog>
        </section>

        {/* 5. Pranatara HITL ApprovalCard */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">5. Kartu Persetujuan Agen (Human-in-the-Loop)</h2>
            <Button
              variant="ghost"
              size="sm"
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
          <p className="text-xs text-muted-foreground">Status interaksi: {lastAction}</p>
        </section>
      </div>
    </div>
  );
}
