"use client";

import type { ComponentType } from "react";
import { cn } from "@/lib/utils";

export interface SettingsCategoryItem<T extends string = string> {
  id: T;
  label: string;
  description: string;
  Icon: ComponentType<{ className?: string }>;
}

interface SettingsSidebarLayoutProps<T extends string> {
  ariaLabel: string;
  items: SettingsCategoryItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  children: React.ReactNode;
}

export function SettingsSidebarLayout<T extends string>({
  ariaLabel,
  items,
  activeId,
  onChange,
  children,
}: SettingsSidebarLayoutProps<T>) {
  const mobileGridCols =
    items.length > 2 ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-1" : "grid-cols-2 lg:grid-cols-1";

  return (
    <div className="flex flex-col lg:flex-row gap-6 items-start w-full">
      <aside aria-label={ariaLabel} className="w-full lg:w-64 shrink-0 lg:sticky lg:top-6">
        <nav
          className={cn(
            "rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-2 grid gap-1.5",
            mobileGridCols
          )}
        >
          {items.map(({ id, label, description, Icon }) => {
            const active = activeId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChange(id)}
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

      <div className="flex-1 min-w-0 w-full space-y-6">{children}</div>
    </div>
  );
}
