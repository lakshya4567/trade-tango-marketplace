import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Field, Pill } from "@/components/site/bits";
import { DEFAULT_STATUS_LABEL } from "@/lib/chains";
import { dateTime, errorMessage, inr } from "@/lib/format";

/** Auction trades only: the seller reports a winning bidder who didn't follow through; the bidder can appeal a penalty. */
export function DefaultCaseSection({ tradeId, userId, sellerId, bidderId, canReport }: { tradeId: string; userId: string; sellerId: string; bidderId: string; canReport: boolean }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const { data } = useQuery({
    queryKey: ["default-case", tradeId],
    queryFn: async () => {
      const { data: row, error } = await supabase.from("default_cases").select("*").eq("transaction_id", tradeId).maybeSingle();
      if (error) throw new Error(error.message);
      return row;
    },
  });
  const act = useMutation({
    mutationFn: async (work: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await work();
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      setText("");
      toast.success("Sent to TradeNet staff for review.");
      await queryClient.invalidateQueries({ queryKey: ["default-case", tradeId] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const report = (event: FormEvent) => { event.preventDefault(); act.mutate(() => supabase.rpc("report_bid_default", { _tx: tradeId, _details: text })); };
  const appeal = (event: FormEvent) => { event.preventDefault(); if (data) act.mutate(() => supabase.rpc("appeal_default", { _case: data.id, _text: text })); };

  if (data === undefined) return null;
  if (!data && !(userId === sellerId && canReport)) return null;

  return (
    <section className="glass mt-5 rounded-3xl p-7">
      <h2 className="text-2xl font-semibold">Winning bid not honoured</h2>
      {data ? (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
            <p className="text-muted-foreground">Reported {dateTime(data.created_at)} · winning bid {inr(data.agreed_value)} · minimum penalty {data.min_percent}%</p>
            <Pill tone={data.status === "waived" || data.status === "appeal_upheld" ? "good" : "gold"}>{DEFAULT_STATUS_LABEL[data.status] ?? data.status}</Pill>
          </div>
          {data.details ? <p>{data.details}</p> : null}
          {data.penalty_percent !== null ? <p className="font-semibold">Penalty decided: {data.penalty_percent}% = {inr(data.penalty_amount)}</p> : null}
          {data.admin_note ? <p className="text-muted-foreground">TradeNet note: {data.admin_note}</p> : null}
          {data.appeal_text ? <p className="text-muted-foreground">Appeal: {data.appeal_text}</p> : null}
          {data.appeal_note ? <p className="text-muted-foreground">Appeal decision: {data.appeal_note}</p> : null}
          <p className="text-sm text-muted-foreground">Penalties are recorded only. Nothing is charged, because online payments are not connected yet.</p>
          {userId === bidderId && data.status === "penalty_set" ? (
            <form onSubmit={appeal} className="space-y-3">
              <Field label="Appeal this penalty" hint="Explain why you could not complete the bid.">
                <Textarea value={text} onChange={(event) => setText(event.target.value)} required minLength={10} maxLength={2000} rows={3} />
              </Field>
              <Button type="submit" variant="glass" disabled={act.isPending}>Send appeal</Button>
            </form>
          ) : null}
        </div>
      ) : (
        <form onSubmit={report} className="mt-4 space-y-3">
          <Field label="Report that the winning bidder did not complete this trade" hint="TradeNet staff review the report. The bidder is told and can appeal any penalty.">
            <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} rows={3} placeholder="What happened?" />
          </Field>
          <Button type="submit" variant="glass" disabled={act.isPending}>Report default</Button>
        </form>
      )}
    </section>
  );
}
