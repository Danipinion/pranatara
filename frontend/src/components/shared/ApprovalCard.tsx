"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

export interface ApprovalProposal {
  action_type: string;
  summary: string;
  reasoning?: string;
  payload?: Record<string, unknown>;
}

interface ApprovalCardProps {
  approvalId: number;
  status: "pending" | "approved" | "rejected";
  proposal: ApprovalProposal;
  isSubmitting?: boolean;
  onApprove: (id: number) => void;
  onReject: (id: number, reason: string) => void;
}

const STATUS_STYLE: Record<ApprovalCardProps["status"], string> = {
  pending: "bg-[#856400]/15 text-[#856400] border-[#856400]/30",
  approved: "bg-[#596b00]/15 text-[#596b00] border-[#596b00]/30",
  rejected: "bg-[#be2523]/15 text-[#be2523] border-[#be2523]/30",
};

export function ApprovalCard({
  approvalId,
  status,
  proposal,
  isSubmitting = false,
  onApprove,
  onReject,
}: ApprovalCardProps) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  const handleConfirmReject = () => {
    if (!reason.trim()) return;
    onReject(approvalId, reason.trim());
    setRejecting(false);
    setReason("");
  };

  return (
    <Card className="rounded-lg border-[#dcd4be] bg-[#fefbf3] shadow-sm">
      <CardHeader className="flex flex-row items-start justify-between gap-4 px-6 pt-6 pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#586e75]">
            {proposal.action_type.replace("_", " ")}
          </p>
          <CardTitle className="text-base font-semibold text-[#073642] mt-1.5 leading-snug">
            {proposal.summary}
          </CardTitle>
        </div>
        <Badge variant="outline" className={`rounded-md px-2.5 py-1 capitalize ${STATUS_STYLE[status]}`}>
          {status}
        </Badge>
      </CardHeader>

      {proposal.reasoning && (
        <CardContent className="px-6 pb-4 text-sm text-[#586e75] leading-relaxed">
          <p>{proposal.reasoning}</p>
        </CardContent>
      )}

      {status === "pending" && (
        <CardFooter className="flex flex-col items-stretch gap-3 px-6 pb-6 pt-2">
          {!rejecting ? (
            <div className="flex flex-col sm:flex-row gap-3">
              <Button
                className="flex-1 min-h-11 rounded-md bg-[#073642] text-[#fdf6e3] hover:bg-[#073642]/90"
                disabled={isSubmitting}
                onClick={() => onApprove(approvalId)}
              >
                <Check className="h-4 w-4 mr-2" />
                Setujui dan Jalankan
              </Button>
              <Button
                variant="outline"
                className="flex-1 min-h-11 rounded-md border-[#dcd4be] bg-[#fdf6e3] text-[#073642] hover:bg-[#eee8d5]"
                disabled={isSubmitting}
                onClick={() => setRejecting(true)}
              >
                <X className="h-4 w-4 mr-2" />
                Tolak dan Minta Revisi
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <Textarea
                placeholder="Tulis alasan penolakan agar agen merevisi usulannya..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                className="rounded-md bg-[#fdf6e3] border-[#dcd4be] p-3"
              />
              <div className="flex flex-wrap gap-2.5">
                <Button
                  className="min-h-11 px-5 rounded-md bg-[#be2523] text-[#fdf6e3] hover:bg-[#be2523]/90"
                  disabled={isSubmitting || !reason.trim()}
                  onClick={handleConfirmReject}
                >
                  Kirim Alasan dan Revisi
                </Button>
                <Button
                  variant="ghost"
                  className="min-h-11 px-4 rounded-md"
                  disabled={isSubmitting}
                  onClick={() => setRejecting(false)}
                >
                  Batal
                </Button>
              </div>
            </div>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
