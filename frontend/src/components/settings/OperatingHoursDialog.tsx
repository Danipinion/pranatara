"use client";

import { useEffect, useState } from "react";
import { Clock, CopyCheck } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { OperatingDaySchedule, OperatingScheduleMap } from "@/lib/api";

export const OPERATING_DAYS = [
  { key: "senin", label: "Senin", short: "Sen" },
  { key: "selasa", label: "Selasa", short: "Sel" },
  { key: "rabu", label: "Rabu", short: "Rab" },
  { key: "kamis", label: "Kamis", short: "Kam" },
  { key: "jumat", label: "Jumat", short: "Jum" },
  { key: "sabtu", label: "Sabtu", short: "Sab" },
  { key: "minggu", label: "Minggu", short: "Min" },
] as const;

export type OperatingDayKey = (typeof OPERATING_DAYS)[number]["key"];

export function createDefaultSchedule(): OperatingScheduleMap {
  return {
    senin: { enabled: true, open: "08:00", close: "20:00" },
    selasa: { enabled: true, open: "08:00", close: "20:00" },
    rabu: { enabled: true, open: "08:00", close: "20:00" },
    kamis: { enabled: true, open: "08:00", close: "20:00" },
    jumat: { enabled: true, open: "08:00", close: "20:00" },
    sabtu: { enabled: true, open: "08:00", close: "20:00" },
    minggu: { enabled: false, open: "08:00", close: "20:00" },
  };
}

export function normalizeOperatingSchedule(
  rawSchedule?: Record<string, unknown> | null,
  fallbackText?: string | null
): OperatingScheduleMap {
  const base = createDefaultSchedule();

  if (rawSchedule && typeof rawSchedule === "object") {
    let matchedAny = false;
    for (const day of OPERATING_DAYS) {
      const entry = rawSchedule[day.key] as Partial<OperatingDaySchedule> | undefined;
      if (entry && typeof entry === "object") {
        matchedAny = true;
        base[day.key] = {
          enabled: Boolean(entry.enabled),
          open: typeof entry.open === "string" && /^\d{2}:\d{2}$/.test(entry.open) ? entry.open : "08:00",
          close: typeof entry.close === "string" && /^\d{2}:\d{2}$/.test(entry.close) ? entry.close : "20:00",
        };
      }
    }
    if (matchedAny) return base;
  }

  // Fallback: infer basic open/close time if legacy string exists
  if (fallbackText) {
    const timeMatches = fallbackText.match(/(\d{2})[:.](\d{2})\s*-\s*(\d{2})[:.](\d{2})/);
    if (timeMatches) {
      const open = `${timeMatches[1]}:${timeMatches[2]}`;
      const close = `${timeMatches[3]}:${timeMatches[4]}`;
      const lower = fallbackText.toLowerCase();
      const includesSunday = lower.includes("minggu") || lower.includes("setiap hari");
      for (const day of OPERATING_DAYS) {
        base[day.key] = {
          enabled: day.key === "minggu" ? includesSunday : true,
          open,
          close,
        };
      }
    }
  }

  return base;
}

function formatTimeDot(hhmm: string): string {
  return hhmm.replace(":", ".");
}

export function formatOperatingScheduleSummary(schedule: OperatingScheduleMap): string {
  const openIndices: number[] = [];
  OPERATING_DAYS.forEach((day, idx) => {
    if (schedule[day.key]?.enabled) {
      openIndices.push(idx);
    }
  });

  if (openIndices.length === 0) {
    return "Tutup sementara";
  }

  // Group consecutive days with identical open & close hours
  const groups: Array<{ startIdx: number; endIdx: number; open: string; close: string }> = [];
  for (const idx of openIndices) {
    const dayInfo = OPERATING_DAYS[idx];
    const item = schedule[dayInfo.key];
    const last = groups[groups.length - 1];
    if (
      last &&
      last.endIdx === idx - 1 &&
      last.open === item.open &&
      last.close === item.close
    ) {
      last.endIdx = idx;
    } else {
      groups.push({ startIdx: idx, endIdx: idx, open: item.open, close: item.close });
    }
  }

  if (groups.length === 1) {
    const g = groups[0];
    const dayLabel =
      g.startIdx === g.endIdx
        ? OPERATING_DAYS[g.startIdx].label
        : g.startIdx === 0 && g.endIdx === 6
          ? "Setiap hari"
          : `${OPERATING_DAYS[g.startIdx].label} - ${OPERATING_DAYS[g.endIdx].label}`;
    return `${dayLabel}, ${formatTimeDot(g.open)} - ${formatTimeDot(g.close)}`;
  }

  return groups
    .map((g) => {
      const dayLabel =
        g.startIdx === g.endIdx
          ? OPERATING_DAYS[g.startIdx].short
          : `${OPERATING_DAYS[g.startIdx].short}-${OPERATING_DAYS[g.endIdx].short}`;
      return `${dayLabel} ${formatTimeDot(g.open)}-${formatTimeDot(g.close)}`;
    })
    .join(", ");
}

interface OperatingHoursDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schedule: OperatingScheduleMap;
  onApply: (nextSchedule: OperatingScheduleMap, summaryText: string) => void;
}

export function OperatingHoursDialog({
  open,
  onOpenChange,
  schedule,
  onApply,
}: OperatingHoursDialogProps) {
  const [draft, setDraft] = useState<OperatingScheduleMap>(schedule);

  useEffect(() => {
    if (open) {
      setDraft(normalizeOperatingSchedule(schedule));
    }
  }, [open, schedule]);

  const updateDay = (key: OperatingDayKey, patch: Partial<OperatingDaySchedule>) => {
    setDraft((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] ?? { enabled: false, open: "08:00", close: "20:00" }),
        ...patch,
      },
    }));
  };

  const handleCopyFirstOpenDay = () => {
    const firstOpen = OPERATING_DAYS.map((d) => draft[d.key]).find((item) => item?.enabled);
    if (!firstOpen) {
      toast.error("Pilih minimal satu hari buka terlebih dahulu.");
      return;
    }
    setDraft((prev) => {
      const next: OperatingScheduleMap = { ...prev };
      for (const d of OPERATING_DAYS) {
        if (next[d.key]?.enabled) {
          next[d.key] = { ...next[d.key], open: firstOpen.open, close: firstOpen.close };
        }
      }
      return next;
    });
    toast.info(`Jam ${firstOpen.open} - ${firstOpen.close} diterapkan ke semua hari buka.`);
  };

  const handleConfirm = () => {
    for (const day of OPERATING_DAYS) {
      const item = draft[day.key];
      if (!item?.enabled) continue;
      if (!item.open || !item.close) {
        toast.error(`Lengkapi jam buka dan tutup untuk hari ${day.label}.`);
        return;
      }
      if (item.open >= item.close) {
        toast.error(`Jam tutup hari ${day.label} harus lebih akhir dari jam buka.`);
        return;
      }
    }

    const summary = formatOperatingScheduleSummary(draft);
    onApply(draft, summary);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#fefbf3] border border-[#dcd4be] text-[#073642] sm:max-w-xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-[#073642] flex items-center gap-2">
            <Clock className="h-5 w-5 text-[#1b6e68]" />
            Atur Jam Operasional Toko
          </DialogTitle>
          <DialogDescription className="text-[#586e75]">
            Centang hari saat toko buka, lalu atur jam buka dan jam tutup masing-masing hari.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2 py-1">
          <span className="text-xs text-[#586e75]">
            Hari yang tidak dicentang ditandai Tutup.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopyFirstOpenDay}
            className="min-h-10 px-3 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-xs text-[#073642] hover:bg-[#eee8d5] shrink-0"
          >
            <CopyCheck className="h-3.5 w-3.5 mr-1.5" />
            Samakan Jam Buka
          </Button>
        </div>

        <div className="rounded-lg border border-[#dcd4be] bg-[#fdf6e3]/70 divide-y divide-[#dcd4be] overflow-y-auto pr-0.5">
          {OPERATING_DAYS.map((day) => {
            const item = draft[day.key] ?? { enabled: false, open: "08:00", close: "20:00" };
            return (
              <div
                key={day.key}
                className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-28">
                  <Checkbox
                    id={`op-day-${day.key}`}
                    checked={item.enabled}
                    onCheckedChange={(checked) => updateDay(day.key, { enabled: checked })}
                    label={day.label}
                  />
                </div>

                {item.enabled ? (
                  <div className="flex items-center gap-2 sm:ml-auto">
                    <Input
                      type="time"
                      aria-label={`Jam buka ${day.label}`}
                      value={item.open}
                      onChange={(e) => updateDay(day.key, { open: e.target.value })}
                      className="h-10 w-32 rounded-md bg-[#fefbf3] border-[#dcd4be] text-sm"
                    />
                    <span className="text-xs text-[#586e75]">sampai</span>
                    <Input
                      type="time"
                      aria-label={`Jam tutup ${day.label}`}
                      value={item.close}
                      onChange={(e) => updateDay(day.key, { close: e.target.value })}
                      className="h-10 w-32 rounded-md bg-[#fefbf3] border-[#dcd4be] text-sm"
                    />
                  </div>
                ) : (
                  <Badge
                    variant="outline"
                    className="rounded-md bg-[#eee8d5] text-[#586e75] border-[#dcd4be] text-xs self-start sm:self-center"
                  >
                    Tutup / Libur
                  </Badge>
                )}
              </div>
            );
          })}
        </div>

        <DialogFooter className="bg-[#eee8d5]/60 border-t border-[#dcd4be] pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642]"
          >
            Batal
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            className="min-h-11 px-5 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
          >
            Terapkan Jadwal
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
