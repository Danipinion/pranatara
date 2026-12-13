"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface ParallaxLayerProps {
  children: React.ReactNode;
  speed?: number;
  maxOffset?: number;
  className?: string;
}

/**
 * Smooth GPU-accelerated vertical parallax layer.
 * Automatically disables motion when user prefers reduced motion or on narrow screens.
 */
export function ParallaxLayer({
  children,
  speed = 0.12,
  maxOffset = 48,
  className,
}: ParallaxLayerProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reducedMotion.matches) return;

    let rafId = 0;

    const update = () => {
      rafId = 0;
      if (!ref.current) return;
      if (window.innerWidth < 768) {
        setOffset(0);
        return;
      }
      const rect = ref.current.getBoundingClientRect();
      const viewportCenter = window.innerHeight / 2;
      const elementCenter = rect.top + rect.height / 2;
      const distanceFromCenter = elementCenter - viewportCenter;
      const raw = distanceFromCenter * speed;
      const clamped = Math.max(-maxOffset, Math.min(maxOffset, raw));
      setOffset(clamped);
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [speed, maxOffset]);

  return (
    <div
      ref={ref}
      className={cn("will-change-transform", className)}
      style={{ transform: `translate3d(0, ${offset.toFixed(1)}px, 0)` }}
    >
      {children}
    </div>
  );
}
