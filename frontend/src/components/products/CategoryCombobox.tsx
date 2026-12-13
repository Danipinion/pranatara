"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";

interface CategoryComboboxProps {
  id?: string;
  value: string;
  categories: string[];
  placeholder?: string;
  onChange: (value: string) => void;
  onCreateCategory?: (newCategory: string) => void;
}

export function CategoryCombobox({
  id = "prod-category",
  value,
  categories,
  placeholder = "Nama kategori",
  onChange,
  onCreateCategory,
}: CategoryComboboxProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const trimmed = value.trim();
  const normalizedQuery = trimmed.toLowerCase();

  const matchingCategories = useMemo(() => {
    if (!normalizedQuery) return categories;
    return categories.filter((cat) => cat.toLowerCase().includes(normalizedQuery));
  }, [categories, normalizedQuery]);

  const exactMatchExists = useMemo(
    () =>
      Boolean(
        normalizedQuery &&
          categories.some((cat) => cat.trim().toLowerCase() === normalizedQuery)
      ),
    [categories, normalizedQuery]
  );

  const showCreateOption = Boolean(trimmed && !exactMatchExists);
  const showDropdown = open && (matchingCategories.length > 0 || showCreateOption);

  const handleSelectExisting = (category: string) => {
    onChange(category);
    setOpen(false);
  };

  const handleCreate = () => {
    if (!trimmed) return;
    onChange(trimmed);
    onCreateCategory?.(trimmed);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <Input
        id={id}
        autoComplete="off"
        role="combobox"
        aria-expanded={showDropdown}
        aria-autocomplete="list"
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
          } else if (e.key === "Enter" && showDropdown) {
            if (showCreateOption && matchingCategories.length === 0) {
              e.preventDefault();
              handleCreate();
            } else if (matchingCategories.length === 1 && !showCreateOption) {
              e.preventDefault();
              handleSelectExisting(matchingCategories[0]);
            }
          }
        }}
        placeholder={placeholder}
        className="h-11 rounded-md bg-[#fdf6e3] border-[#dcd4be]"
      />

      {showDropdown && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-md border border-[#dcd4be] bg-[#fefbf3] shadow-md divide-y divide-[#dcd4be]/60"
        >
          {matchingCategories.map((cat) => {
            const isSelected = cat.trim().toLowerCase() === normalizedQuery;
            return (
              <button
                key={cat}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelectExisting(cat)}
                className="w-full min-h-10 px-3 py-2 text-left text-sm text-[#073642] hover:bg-[#eee8d5] flex items-center justify-between gap-2 transition-colors"
              >
                <span className="truncate">{cat}</span>
                {isSelected && <Check className="h-4 w-4 text-[#596b00] shrink-0" />}
              </button>
            );
          })}

          {showCreateOption && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleCreate}
              className="w-full min-h-10 px-3 py-2 text-left text-sm font-medium text-[#1b6e68] bg-[#1b6e68]/10 hover:bg-[#1b6e68]/15 flex items-center gap-2 transition-colors"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="truncate">Buat kategori &ldquo;{trimmed}&rdquo;</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
