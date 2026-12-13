"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui/spinner";

export default function DashboardIndexPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/dashboard/ringkasan");
  }, [router]);

  return (
    <div className="py-20 flex items-center justify-center">
      <Spinner size="lg" />
    </div>
  );
}
