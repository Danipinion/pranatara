"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui/spinner";

export default function KeamananRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/dashboard/pengaturan?tab=profil&kategori=keamanan");
  }, [router]);

  return (
    <div className="min-h-[40vh] flex items-center justify-center gap-3 text-sm text-[#586e75]">
      <Spinner size="sm" />
      Mengalihkan ke Pengaturan Keamanan...
    </div>
  );
}
