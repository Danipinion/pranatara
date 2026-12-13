"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, RotateCcw, Save, ShieldCheck, Trash2, User as UserIcon } from "lucide-react";
import { toast } from "sonner";
import { SecuritySettingsSection } from "@/components/settings/SecuritySettingsSection";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { apiFetch, type UserProfile } from "@/lib/api";
import { cn } from "@/lib/utils";

export type ProfileCategory = "profil" | "keamanan";

interface UserProfileTabProps {
  user: UserProfile;
  activeCategory: ProfileCategory;
  onCategoryChange: (category: ProfileCategory) => void;
  onUpdated: () => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}

interface ProfileFormState {
  username: string;
  phone_number: string;
}

const PROFILE_CATEGORIES: Array<{
  id: ProfileCategory;
  label: string;
  description: string;
  Icon: typeof UserIcon;
}> = [
  {
    id: "profil",
    label: "Profil Pengguna",
    description: "Identitas & kontak akun",
    Icon: UserIcon,
  },
  {
    id: "keamanan",
    label: "Keamanan",
    description: "Sesi perangkat & audit",
    Icon: ShieldCheck,
  },
];

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return "PR";
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function formatJoinedDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

export function UserProfileTab({
  user,
  activeCategory,
  onCategoryChange,
  onUpdated,
  onDirtyChange,
}: UserProfileTabProps) {
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [deletingAvatar, setDeletingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const initialForm = useMemo<ProfileFormState>(
    () => ({
      username: user.username || "",
      phone_number: user.phone_number || "",
    }),
    [user.username, user.phone_number]
  );

  const [form, setForm] = useState<ProfileFormState>(initialForm);

  useEffect(() => {
    setForm(initialForm);
  }, [initialForm]);

  const isDirty = useMemo(
    () =>
      form.username !== initialForm.username ||
      form.phone_number !== initialForm.phone_number,
    [form, initialForm]
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const handleReset = () => {
    setForm(initialForm);
    toast.info("Perubahan profil yang belum disimpan dibatalkan.");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedUsername = form.username.trim();
    if (cleanedUsername.length < 3) {
      toast.error("Nama pengguna minimal 3 karakter.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch<UserProfile>(
        "/api/v1/auth/me",
        {
          method: "PATCH",
          body: JSON.stringify({
            username: cleanedUsername,
            phone_number: form.phone_number.trim() || "",
          }),
        },
        true
      );
      await onUpdated();
      toast.success("Profil akun pengguna berhasil disimpan.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan profil akun.");
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!allowed.has(file.type)) {
      toast.error("Format foto profil harus JPG, PNG, atau WebP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ukuran foto profil maksimal 5 MB.");
      return;
    }

    setUploadingAvatar(true);
    try {
      const body = new FormData();
      body.append("file", file);
      await apiFetch<UserProfile>(
        "/api/v1/auth/me/avatar",
        { method: "POST", body },
        true
      );
      await onUpdated();
      toast.success("Foto profil berhasil diperbarui.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengunggah foto profil.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleDeleteAvatar = async () => {
    if (!user.avatar_url || deletingAvatar) return;
    setDeletingAvatar(true);
    try {
      await apiFetch<UserProfile>(
        "/api/v1/auth/me/avatar",
        { method: "DELETE" },
        true
      );
      await onUpdated();
      toast.success("Foto profil berhasil dihapus.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus foto profil.");
    } finally {
      setDeletingAvatar(false);
    }
  };

  const roleLabel = user.role === "merchant" ? "Pemilik UMKM" : "Pembeli";
  const isVerified = user.is_verified !== false;

  return (
    <div className="flex flex-col lg:flex-row gap-6 items-start w-full">
      {/* Category Sidebar */}
      <aside
        aria-label="Kategori Pengaturan Akun"
        className="w-full lg:w-64 shrink-0 lg:sticky lg:top-6"
      >
        <nav className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-2 grid grid-cols-2 lg:grid-cols-1 gap-1.5">
          {PROFILE_CATEGORIES.map(({ id, label, description, Icon }) => {
            const active = activeCategory === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onCategoryChange(id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "min-h-11 w-full flex items-center gap-3 px-3.5 py-2.5 rounded-md text-left transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
                  active
                    ? "bg-[#eee8d5] text-[#073642] border border-[#dcd4be]"
                    : "text-[#586e75] border border-transparent hover:bg-[#eee8d5]/60 hover:text-[#073642]"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-[#b54012]" : "text-[#586e75]"
                  )}
                />
                <div className="min-w-0">
                  <p className={cn("text-sm truncate", active ? "font-semibold" : "font-medium")}>
                    {label}
                  </p>
                  <p className="hidden lg:block text-xs text-[#586e75] truncate">
                    {description}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 w-full space-y-6">
        {activeCategory === "keamanan" ? (
          <SecuritySettingsSection />
        ) : (
          <>
            {/* Ringkasan Akun */}
            <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <Avatar
                    initials={getInitials(user.username)}
                    src={user.avatar_url || undefined}
                    size="lg"
                    tone="primary"
                    status="online"
                    alt={user.username}
                  />
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-[#073642] truncate">
                        {user.username}
                      </h2>
                      <Badge
                        variant="outline"
                        className="rounded-md bg-[#eee8d5] text-[#073642] border-[#dcd4be] text-xs"
                      >
                        {roleLabel}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`rounded-md text-xs ${
                          isVerified
                            ? "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30"
                            : "bg-[#856400]/15 text-[#856400] border-[#856400]/30"
                        }`}
                      >
                        {isVerified ? "Email Terverifikasi" : "Belum Terverifikasi"}
                      </Badge>
                    </div>
                    <p className="text-sm text-[#586e75] truncate">{user.email}</p>
                    <p className="text-xs text-[#586e75]">
                      Bergabung sejak {formatJoinedDate(user.created_at)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handleAvatarSelected}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={uploadingAvatar || deletingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                    >
                      {uploadingAvatar ? (
                        <>
                          <Spinner size="sm" className="mr-2" />
                          Mengunggah...
                        </>
                      ) : (
                        <>
                          <Camera className="h-4 w-4 mr-2" />
                          {user.avatar_url ? "Ubah Foto" : "Unggah Foto"}
                        </>
                      )}
                    </Button>

                    {user.avatar_url && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={uploadingAvatar || deletingAvatar}
                        onClick={handleDeleteAvatar}
                        className="min-h-11 px-3.5 rounded-md border-[#be2523]/40 bg-[#fdf6e3] text-[#be2523] hover:bg-[#be2523]/10"
                      >
                        {deletingAvatar ? (
                          <Spinner size="sm" />
                        ) : (
                          <>
                            <Trash2 className="h-4 w-4 mr-1.5" />
                            Hapus Foto
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#586e75]">
                    JPG, PNG, atau WebP, maksimal 5 MB.
                  </p>
                </div>
              </div>
            </section>

            {/* Form Edit Profil */}
            <form onSubmit={handleSave} className="space-y-6">
              <section className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 sm:p-6 space-y-5">
                <div className="flex items-center gap-2.5 border-b border-[#dcd4be] pb-3">
                  <UserIcon className="h-5 w-5 text-[#b54012]" />
                  <div>
                    <h2 className="text-base font-semibold text-[#073642]">Informasi Akun</h2>
                    <p className="text-xs text-[#586e75]">
                      Kelola nama pengguna dan nomor kontak pribadi Anda di Pranatara.
                    </p>
                  </div>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="prof-username">Nama Pengguna</Label>
                    <Input
                      id="prof-username"
                      required
                      minLength={3}
                      maxLength={100}
                      value={form.username}
                      onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
                      placeholder="username"
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="prof-phone">Nomor HP / WhatsApp (Opsional)</Label>
                    <Input
                      id="prof-phone"
                      type="tel"
                      maxLength={30}
                      value={form.phone_number}
                      onChange={(e) => setForm((p) => ({ ...p, phone_number: e.target.value }))}
                      placeholder="08xxxxxxxxxx"
                      className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
                    />
                    <p className="text-xs text-[#586e75]">
                      Digunakan sebagai kontak akun atau pemberitahuan ke depannya.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="prof-email">Email Terdaftar</Label>
                    <Input
                      id="prof-email"
                      type="email"
                      value={user.email}
                      disabled
                      className="h-11 rounded-md bg-[#eee8d5]/70 border-[#dcd4be] text-[#586e75]"
                    />
                    <p className="text-xs text-[#586e75]">
                      Email akun dipakai untuk verifikasi kode OTP dan akses masuk.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="prof-role">Peran Akun</Label>
                    <Input
                      id="prof-role"
                      value={roleLabel}
                      disabled
                      className="h-11 rounded-md bg-[#eee8d5]/70 border-[#dcd4be] text-[#586e75]"
                    />
                  </div>
                </div>
              </section>

              <div className="rounded-lg border border-[#dcd4be] bg-[#eee8d5]/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs sm:text-sm text-[#073642]">
                  {isDirty
                    ? "Anda memiliki perubahan profil yang belum disimpan."
                    : "Data profil pengguna sudah tersimpan."}
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!isDirty || saving}
                    onClick={handleReset}
                    className="min-h-11 px-4 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                  >
                    <RotateCcw className="h-4 w-4 mr-2" />
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    disabled={!isDirty || saving}
                    className="min-h-11 px-6 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
                  >
                    {saving ? (
                      <>
                        <Spinner size="sm" className="mr-2 border-[#fdf6e3]/40 border-t-[#fdf6e3]" />
                        Menyimpan...
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4 mr-2" />
                        Simpan Profil
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
