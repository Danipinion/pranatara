"use client";

import { cn } from "@/lib/utils";

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

interface RadioGroupProps {
  name: string;
  value: string;
  options: RadioOption[];
  onValueChange: (value: string) => void;
  className?: string;
}

export function RadioGroup({
  name,
  value,
  options,
  onValueChange,
  className,
}: RadioGroupProps) {
  return (
    <div role="radiogroup" aria-label={name} className={cn("flex flex-col gap-1", className)}>
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <label
            key={opt.value}
            className={cn(
              "inline-flex items-start gap-3 min-h-11 py-1.5 select-none",
              opt.disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
            )}
          >
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={opt.disabled}
              onClick={() => !opt.disabled && onValueChange(opt.value)}
              className={cn(
                "mt-0.5 h-5 w-5 shrink-0 rounded-full border flex items-center justify-center transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] focus-visible:ring-offset-2 focus-visible:ring-offset-[#fefbf3]",
                selected
                  ? "border-[#073642] bg-[#fdf6e3]"
                  : "border-[#586e75] bg-[#fdf6e3] hover:border-[#073642]",
                opt.disabled && "bg-[#eee8d5] border-[#dcd4be]"
              )}
            >
              {selected && <span className="h-2.5 w-2.5 rounded-full bg-[#073642]" />}
            </button>
            <span className="flex flex-col">
              <span className="text-sm font-medium text-[#073642] leading-snug">{opt.label}</span>
              {opt.description && (
                <span className="text-xs text-[#586e75] mt-0.5">{opt.description}</span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
