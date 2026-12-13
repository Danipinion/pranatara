"use client";

import { useEffect, useMemo, useState } from "react";
import { useDashboard } from "@/components/providers/DashboardContext";
import {
  StoreSettingsTab,
  type StoreCategory,
} from "@/components/settings/StoreSettingsTab";
import {
  UserProfileTab,
  type ProfileCategory,
} from "@/components/settings/UserProfileTab";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Tabs, type TabItem } from "@/components/ui/tabs";

type SettingsTab = "usaha" | "profil";

const STORE_CATEGORY_SET = new Set<StoreCategory>([
  "profil",
  "lokasi",
  "agen",
  "notifikasi",
  "integrasi",
]);

export default function PengaturanPage() {
  const { user, store, refreshWorkspace } = useDashboard();
  const [activeTab, setActiveTab] = useState<SettingsTab>(store ? "usaha" : "profil");
  const [storeCategory, setStoreCategory] = useState<StoreCategory>("profil");
  const [profileCategory, setProfileCategory] = useState<ProfileCategory>("profil");
  const [storeDirty, setStoreDirty] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    const catParam = params.get("kategori");

    if (tabParam === "profil" || tabParam === "usaha") {
      setActiveTab(tabParam);
    } else if (!store) {
      setActiveTab("profil");
    }

    if (tabParam === "usaha") {
      if (catParam && STORE_CATEGORY_SET.has(catParam as StoreCategory)) {
        setStoreCategory(catParam as StoreCategory);
      }
    } else if (catParam === "keamanan" || catParam === "profil") {
      setProfileCategory(catParam);
      if (catParam === "keamanan" && tabParam !== "usaha") {
        setActiveTab("profil");
      }
    } else if (!tabParam && catParam && STORE_CATEGORY_SET.has(catParam as StoreCategory)) {
      setStoreCategory(catParam as StoreCategory);
    }
  }, [store]);

  const syncUrl = (tab: SettingsTab, category: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    url.searchParams.set("kategori", category);
    window.history.replaceState({}, "", url.toString());
  };

  const handleTabChange = (id: string) => {
    const nextTab: SettingsTab = id === "profil" ? "profil" : "usaha";
    setActiveTab(nextTab);
    syncUrl(nextTab, nextTab === "profil" ? profileCategory : storeCategory);
  };

  const handleStoreCategoryChange = (cat: StoreCategory) => {
    setStoreCategory(cat);
    syncUrl("usaha", cat);
  };

  const handleProfileCategoryChange = (cat: ProfileCategory) => {
    setProfileCategory(cat);
    syncUrl("profil", cat);
  };

  const tabItems: TabItem[] = useMemo(
    () => [
      { id: "usaha", label: "Pengaturan Usaha" },
      { id: "profil", label: "Profil Pengguna" },
    ],
    []
  );

  const hasUnsavedChanges = (store ? storeDirty : false) || profileDirty;

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges]);

  return (
    <div className="space-y-6 w-full">
      <header className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#073642]">
              Pengaturan
            </h1>
            <p className="text-sm text-[#586e75]">
              Kelola pengaturan usaha, preferensi agen AI, sambungan kanal, dan profil akun pengguna Anda.
            </p>
          </div>
          {hasUnsavedChanges && (
            <Badge
              variant="outline"
              className="rounded-md bg-[#856400]/15 text-[#856400] border-[#856400]/30 px-3 py-1 text-xs self-start"
            >
              Ada perubahan belum disimpan
            </Badge>
          )}
        </div>

        <Tabs
          items={tabItems}
          activeId={activeTab}
          onChange={handleTabChange}
        />
      </header>

      {activeTab === "profil" ? (
        <UserProfileTab
          user={user}
          activeCategory={profileCategory}
          onCategoryChange={handleProfileCategoryChange}
          onUpdated={refreshWorkspace}
          onDirtyChange={setProfileDirty}
        />
      ) : !store ? (
        <Alert
          variant="info"
          title="Pengaturan Toko Tidak Tersedia"
          description="Tab pengaturan usaha khusus untuk akun pemilik UMKM yang sudah membuat toko."
        />
      ) : (
        <StoreSettingsTab
          store={store}
          activeCategory={storeCategory}
          onCategoryChange={handleStoreCategoryChange}
          onUpdated={refreshWorkspace}
          onDirtyChange={setStoreDirty}
        />
      )}
    </div>
  );
}
