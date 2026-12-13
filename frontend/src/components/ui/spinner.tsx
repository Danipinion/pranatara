import { cn } from "@/lib/utils";

export function Spinner({ size = "md", className }: { size?: "sm" | "md" | "lg"; className?: string }) {
  const sizes = {
    sm: "h-4 w-4 border-2",
    md: "h-6 w-6 border-2",
    lg: "h-9 w-9 border-[3px]",
  };
  return (
    <span
      role="status"
      aria-label="Memuat"
      className={cn(
        "inline-block rounded-full border-[#dcd4be] border-t-[#073642] animate-spin",
        sizes[size],
        className
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("rounded-md bg-[#eee8d5] animate-pulse", className)} />;
}
