import { cn } from "@/lib/utils";

interface AvatarProps {
  initials: string;
  src?: string;
  alt?: string;
  size?: "sm" | "md" | "lg";
  tone?: "primary" | "accent" | "subtle";
  status?: "online" | "busy" | "offline";
  className?: string;
}

const SIZE_MAP = {
  sm: "h-8 w-8 text-xs",
  md: "h-11 w-11 text-sm",
  lg: "h-14 w-14 text-base",
};

const TONE_MAP = {
  primary: "bg-[#073642] text-[#fdf6e3]",
  accent: "bg-[#b54012] text-[#fdf6e3]",
  subtle: "bg-[#eee8d5] text-[#073642] border border-[#dcd4be]",
};

const STATUS_DOT = {
  online: "bg-[#596b00]",
  busy: "bg-[#856400]",
  offline: "bg-[#586e75]",
};

export function Avatar({
  initials,
  src,
  alt = "Avatar",
  size = "md",
  tone = "primary",
  status,
  className,
}: AvatarProps) {
  return (
    <div className={cn("relative inline-flex shrink-0", className)}>
      {src ? (
        <img
          src={src}
          alt={alt}
          className={cn("rounded-full object-cover border border-[#dcd4be]", SIZE_MAP[size])}
        />
      ) : (
        <div
          aria-label={alt}
          className={cn(
            "rounded-full flex items-center justify-center font-semibold tracking-tight",
            SIZE_MAP[size],
            TONE_MAP[tone]
          )}
        >
          {initials}
        </div>
      )}
      {status && (
        <span
          aria-label={`Status ${status}`}
          className={cn(
            "absolute bottom-0 right-0 h-3 w-3 rounded-full ring-2 ring-[#fefbf3]",
            STATUS_DOT[status]
          )}
        />
      )}
    </div>
  );
}
