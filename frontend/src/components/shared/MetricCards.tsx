"use client";

import { ArrowDownRight, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SparklineMetricCardProps {
  title: string;
  period: string;
  value: string;
  delta: string;
  deltaLabel: string;
  positive?: boolean;
  points: number[];
  peakLabel: string;
  strokeColor?: string;
}

export function SparklineMetricCard({
  title,
  period,
  value,
  delta,
  deltaLabel,
  positive = true,
  points,
  peakLabel,
  strokeColor = "#1b6e68",
}: SparklineMetricCardProps) {
  const width = 104;
  const height = 42;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const range = max - min || 1;

  const coords = points.map((p, idx) => {
    const x = (idx / Math.max(points.length - 1, 1)) * (width - 8) + 4;
    const y = height - 6 - ((p - min) / range) * (height - 16);
    return { x, y, p };
  });

  const pathD = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");

  const peak = coords.reduce((best, cur) => (cur.p > best.p ? cur : best), coords[0]);

  return (
    <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 flex flex-col justify-between gap-4">
      <div className="flex items-baseline gap-1.5 text-sm">
        <span className="font-semibold text-[#073642]">{title}</span>
        <span className="text-xs text-[#586e75]">/ {period}</span>
      </div>

      <div className="flex items-end justify-between gap-3">
        <div className="space-y-2 min-w-0">
          <p className="text-2xl font-semibold tracking-tight text-[#073642] tabular-nums">
            {value}
          </p>
          <div className="flex items-center gap-1.5 text-xs">
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-semibold px-1.5 py-0.5 rounded",
                positive
                  ? "bg-[#596b00]/12 text-[#596b00]"
                  : "bg-[#be2523]/12 text-[#be2523]"
              )}
            >
              {positive ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5" />
              )}
              {delta}
            </span>
            <span className="text-[#586e75] truncate">{deltaLabel}</span>
          </div>
        </div>

        <div className="flex flex-col items-end shrink-0">
          <span className="text-[11px] font-semibold text-[#073642] tabular-nums mb-0.5">
            {peakLabel}
          </span>
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            aria-hidden="true"
            className="overflow-visible"
          >
            <path
              d={pathD}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={peak.x} cy={peak.y} r="3.5" fill="#fefbf3" stroke={strokeColor} strokeWidth="2" />
          </svg>
        </div>
      </div>
    </div>
  );
}

interface ChannelMetricCardProps {
  icon: React.ReactNode;
  iconBg: string;
  name: string;
  subtitle: string;
  primaryValue: string;
  delta: string;
  positive?: boolean;
  primaryCaption: string;
  score: number;
  scoreCaption: string;
}

export function ChannelMetricCard({
  icon,
  iconBg,
  name,
  subtitle,
  primaryValue,
  delta,
  positive = true,
  primaryCaption,
  score,
  scoreCaption,
}: ChannelMetricCardProps) {
  const radius = 10;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (Math.min(Math.max(score, 0), 100) / 100) * circumference;

  return (
    <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 space-y-5">
      <div className="flex items-center gap-3">
        <div
          className={cn(
            "h-10 w-10 rounded-md flex items-center justify-center shrink-0",
            iconBg
          )}
        >
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#073642] truncate">{name}</p>
          <p className="text-xs text-[#586e75] truncate">{subtitle}</p>
        </div>
      </div>

      <div className="flex items-end justify-between gap-3 pt-1">
        <div>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-semibold text-[#073642] tabular-nums">
              {primaryValue}
            </span>
            <span
              className={cn(
                "text-xs font-semibold tabular-nums",
                positive ? "text-[#596b00]" : "text-[#be2523]"
              )}
            >
              {delta}
            </span>
          </div>
          <p className="text-xs text-[#586e75] mt-1">{primaryCaption}</p>
        </div>

        <div className="text-right">
          <div className="inline-flex items-center gap-1.5 justify-end">
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="-rotate-90">
              <circle cx="12" cy="12" r={radius} fill="none" stroke="#eee8d5" strokeWidth="2.5" />
              <circle
                cx="12"
                cy="12"
                r={radius}
                fill="none"
                stroke="#1b6e68"
                strokeWidth="2.5"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
              />
            </svg>
            <span className="text-sm font-semibold text-[#073642] tabular-nums">{score}</span>
          </div>
          <p className="text-xs text-[#586e75] mt-1">{scoreCaption}</p>
        </div>
      </div>
    </div>
  );
}

interface IntegrationCardProps {
  icon: React.ReactNode;
  iconBg: string;
  name: string;
  provider: string;
  description: string;
  connected: boolean;
  onToggle: () => void;
}

export function IntegrationCard({
  icon,
  iconBg,
  name,
  provider,
  description,
  connected,
  onToggle,
}: IntegrationCardProps) {
  return (
    <div className="rounded-lg border border-[#dcd4be] bg-[#fefbf3] p-5 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div
          className={cn(
            "h-10 w-10 rounded-md flex items-center justify-center shrink-0",
            iconBg
          )}
        >
          {icon}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onToggle}
          className={cn(
            "min-h-9 px-3.5 rounded-md text-xs font-medium",
            connected
              ? "border-[#1b6e68] bg-[#1b6e68]/10 text-[#1b6e68] hover:bg-[#1b6e68]/15"
              : "border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
          )}
        >
          {connected ? "Terhubung" : "Hubungkan"}
        </Button>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <p className="text-sm font-semibold text-[#073642]">{name}</p>
          {connected && <CheckCircle2 className="h-3.5 w-3.5 text-[#596b00] shrink-0" />}
          <span className="text-xs text-[#586e75]">oleh {provider}</span>
        </div>
        <p className="text-xs text-[#586e75] leading-relaxed">{description}</p>
      </div>
    </div>
  );
}
