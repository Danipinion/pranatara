"use client";

import { cn } from "@/lib/utils";

export interface TabItem {
  id: string;
  label: string;
  count?: number;
}

interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}

export function Tabs({ items, activeId, onChange, className }: TabsProps) {
  return (
    <div
      role="tablist"
      className={cn(
        "flex items-center gap-1 border-b border-[#dcd4be] overflow-x-auto",
        className
      )}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              "min-h-11 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642]",
              active
                ? "border-[#b54012] text-[#073642]"
                : "border-transparent text-[#586e75] hover:text-[#073642] hover:border-[#dcd4be]"
            )}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" && (
              <span
                className={cn(
                  "ml-2 inline-flex items-center justify-center rounded px-1.5 py-0.5 text-xs tabular-nums",
                  active ? "bg-[#b54012] text-[#fdf6e3]" : "bg-[#eee8d5] text-[#586e75]"
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
