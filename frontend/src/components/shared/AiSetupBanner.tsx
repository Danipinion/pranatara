import Link from "next/link";
import { Sparkles } from "lucide-react";

interface AiSetupBannerProps {
  className?: string;
}

export function AiSetupBanner({ className = "" }: AiSetupBannerProps) {
  return (
    <div
      role="status"
      className={`rounded-lg border border-[#856400]/35 bg-[#856400]/10 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#073642] ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Sparkles className="h-4 w-4 text-[#856400] shrink-0" />
        <p className="leading-snug">
          <span className="font-semibold">Kecerdasan AI belum diatur.</span>{" "}
          <span className="text-[#586e75]">
            Fitur Agen AI dan alur otomatis tidak dapat digunakan sebelum penyedia AI dipilih.
          </span>
        </p>
      </div>
      <Link
        href="/dashboard/pengaturan?tab=usaha&kategori=integrasi"
        className="inline-flex items-center justify-center rounded-md bg-[#073642] px-3 py-1.5 text-[11px] font-medium text-[#fdf6e3] hover:bg-[#073642]/90 shrink-0 self-start sm:self-center whitespace-nowrap"
      >
        Atur Kecerdasan AI
      </Link>
    </div>
  );
}
