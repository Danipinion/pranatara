"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-[#596b00]" />,
        info: <InfoIcon className="size-4 text-[#1b6e68]" />,
        warning: <TriangleAlertIcon className="size-4 text-[#856400]" />,
        error: <OctagonXIcon className="size-4 text-[#be2523]" />,
        loading: <Loader2Icon className="size-4 animate-spin text-[#073642]" />,
      }}
      style={
        {
          "--normal-bg": "#fefbf3",
          "--normal-text": "#073642",
          "--normal-border": "#dcd4be",
          "--border-radius": "0.5rem",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast bg-[#fefbf3] text-[#073642] border-[#dcd4be] shadow-sm",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
