import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { cn } from "@/lib/utils";

type AlertVariant = "info" | "success" | "warning" | "error";

interface AlertProps {
  variant?: AlertVariant;
  title: string;
  description?: string;
  className?: string;
}

const VARIANT_STYLES: Record<AlertVariant, { box: string; title: string; Icon: typeof Info }> = {
  info: {
    box: "bg-[#1b6e68]/10 border-[#1b6e68]/30 text-[#073642]",
    title: "text-[#1b6e68]",
    Icon: Info,
  },
  success: {
    box: "bg-[#596b00]/10 border-[#596b00]/30 text-[#073642]",
    title: "text-[#596b00]",
    Icon: CheckCircle2,
  },
  warning: {
    box: "bg-[#856400]/10 border-[#856400]/30 text-[#073642]",
    title: "text-[#856400]",
    Icon: AlertTriangle,
  },
  error: {
    box: "bg-[#be2523]/10 border-[#be2523]/30 text-[#073642]",
    title: "text-[#be2523]",
    Icon: AlertCircle,
  },
};

export function Alert({ variant = "info", title, description, className }: AlertProps) {
  const { box, title: titleColor, Icon } = VARIANT_STYLES[variant];
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={cn("rounded-lg border p-4 flex items-start gap-3", box, className)}
    >
      <Icon className={cn("h-5 w-5 shrink-0 mt-0.5", titleColor)} />
      <div className="space-y-1 min-w-0">
        <p className={cn("text-sm font-semibold leading-snug", titleColor)}>{title}</p>
        {description && <p className="text-sm text-[#073642]/90 leading-relaxed">{description}</p>}
      </div>
    </div>
  );
}
