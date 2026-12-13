"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface NumberedPaginationProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  itemLabel?: string;
  pageSizeOptions?: number[];
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextPageSize: number) => void;
}

function buildPageTokens(page: number, totalPages: number): Array<number | "ellipsis-left" | "ellipsis-right"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const tokens: Array<number | "ellipsis-left" | "ellipsis-right"> = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);

  if (start > 2) tokens.push("ellipsis-left");
  for (let p = start; p <= end; p++) tokens.push(p);
  if (end < totalPages - 1) tokens.push("ellipsis-right");
  tokens.push(totalPages);

  return tokens;
}

export function NumberedPagination({
  page,
  totalPages,
  total,
  pageSize,
  itemLabel = "data",
  pageSizeOptions = [10, 20, 50],
  onPageChange,
  onPageSizeChange,
}: NumberedPaginationProps) {
  if (total === 0) return null;

  const startItem = (page - 1) * pageSize + 1;
  const endItem = Math.min(total, page * pageSize);
  const tokens = buildPageTokens(page, totalPages);

  return (
    <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3 text-xs text-[#586e75]">
        <span className="tabular-nums">
          Menampilkan <strong className="text-[#073642]">{startItem}-{endItem}</strong> dari{" "}
          <strong className="text-[#073642]">{total}</strong> {itemLabel}
        </span>

        {onPageSizeChange && (
          <div className="inline-flex items-center gap-2">
            <span>Per halaman</span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => {
                const parsed = Number.parseInt(v || "10", 10);
                if (!Number.isNaN(parsed)) onPageSizeChange(parsed);
              }}
            >
              <SelectTrigger className="h-9 w-20 rounded-md bg-[#fdf6e3] border-[#dcd4be] text-xs">
                <SelectValue>{pageSize}</SelectValue>
              </SelectTrigger>
              <SelectContent className="bg-[#fefbf3] border-[#dcd4be]">
                {pageSizeOptions.map((opt) => (
                  <SelectItem key={opt} value={String(opt)}>
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <nav aria-label="Navigasi halaman" className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Halaman sebelumnya"
          className={cn(
            "min-h-10 min-w-10 px-2.5 rounded-md border text-xs font-medium inline-flex items-center justify-center transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
            page <= 1
              ? "border-[#dcd4be] bg-[#eee8d5]/60 text-[#586e75]/60 cursor-not-allowed"
              : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
          )}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {tokens.map((token) =>
          typeof token === "string" ? (
            <span
              key={token}
              className="min-w-8 text-center text-xs text-[#586e75] select-none"
            >
              ...
            </span>
          ) : (
            <button
              key={token}
              type="button"
              onClick={() => onPageChange(token)}
              aria-current={token === page ? "page" : undefined}
              className={cn(
                "min-h-10 min-w-10 px-3 rounded-md border text-xs font-semibold tabular-nums inline-flex items-center justify-center transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
                token === page
                  ? "border-[#073642] bg-[#073642] text-[#fdf6e3]"
                  : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
              )}
            >
              {token}
            </button>
          )
        )}

        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Halaman berikutnya"
          className={cn(
            "min-h-10 min-w-10 px-2.5 rounded-md border text-xs font-medium inline-flex items-center justify-center transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
            page >= totalPages
              ? "border-[#dcd4be] bg-[#eee8d5]/60 text-[#586e75]/60 cursor-not-allowed"
              : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
          )}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </nav>
    </div>
  );
}
