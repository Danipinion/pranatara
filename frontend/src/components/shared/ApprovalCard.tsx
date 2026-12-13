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
  pending: "bg-[#b58900]/15 text-[#b58900] border-[#b58900]/30",
  approved: "bg-[#859900]/15 text-[#859900] border-[#859900]/30",
  rejected: "bg-[#dc322f]/15 text-[#dc322f] border-[#dc322f]/30",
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
    <Card className="border shadow-sm">
      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {proposal.action_type.replace("_", " ")}
          </p>
          <CardTitle className="text-base mt-1">{proposal.summary}</CardTitle>
        </div>
        <Badge variant="outline" className={STATUS_STYLE[status]}>
          {status}
        </Badge>
      </CardHeader>

      {proposal.reasoning && (
        <CardContent className="text-sm text-muted-foreground space-y-2 pb-3">
          <p>{proposal.reasoning}</p>
        </CardContent>
      )}

      {status === "pending" && (
        <CardFooter className="flex flex-col items-stretch gap-3 pt-2">
          {!rejecting ? (
            <div className="flex gap-2">
              <Button
                className="flex-1"
                disabled={isSubmitting}
                onClick={() => onApprove(approvalId)}
              >
                <Check className="h-4 w-4 mr-1.5" />
                Setujui & Jalankan
              </Button>
              <Button
                variant="outline"
                className="flex-1"
                disabled={isSubmitting}
                onClick={() => setRejecting(true)}
              >
                <X className="h-4 w-4 mr-1.5" />
                Tolak & Revisi
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Textarea
                placeholder="Tulis alasan penolakan agar agen bisa merevisi usulan..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
              />
              <div className="flex gap-2">
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={isSubmitting || !reason.trim()}
                  onClick={handleConfirmReject}
                >
                  Kirim Alasan & Minta Revisi
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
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
