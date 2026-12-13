"use client";

import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

interface CheckboxProps {
  id?: string;
  checked?: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  label?: string;
  description?: string;
  onCheckedChange?: (checked: boolean) => void;
  className?: string;
}

export function Checkbox({
  id,
  checked = false,
  indeterminate = false,
  disabled = false,
  label,
  description,
  onCheckedChange,
  className,
}: CheckboxProps) {
  const isActive = checked || indeterminate;

  return (
    <label
      htmlFor={id}
      className={cn(
        "inline-flex items-start gap-3 min-h-11 py-1.5 select-none",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
        className
      )}
    >
      <button
        id={id}
        type="button"
        role="checkbox"
        aria-checked={indeterminate ? "mixed" : checked}
        disabled={disabled}
        onClick={() => !disabled && onCheckedChange?.(!checked)}
        className={cn(
          "mt-0.5 h-5 w-5 shrink-0 rounded-[4px] border flex items-center justify-center transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073642] focus-visible:ring-offset-2 focus-visible:ring-offset-[#fefbf3]",
          isActive
            ? "bg-[#073642] border-[#073642] text-[#fdf6e3]"
            : "bg-[#fdf6e3] border-[#586e75] hover:border-[#073642]",
          disabled && "bg-[#eee8d5] border-[#dcd4be] text-[#586e75]"
        )}
      >
        {indeterminate ? (
          <Minus className="h-3.5 w-3.5 stroke-[2.5]" />
        ) : checked ? (
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
        ) : null}
      </button>
      {(label || description) && (
        <span className="flex flex-col">
          {label && <span className="text-sm font-medium text-[#073642] leading-snug">{label}</span>}
          {description && <span className="text-xs text-[#586e75] mt-0.5">{description}</span>}
        </span>
      )}
    </label>
  );
}
