import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pill } from "@/components/site/bits";
import { useAdminAction } from "@/components/admin/panels";
import { CHAIN_STATUS_LABEL, DEFAULT_STATUS_LABEL, chainTone } from "@/lib/chains";
import { dateTime, inr } from "@/lib/format";
import { nameOf, useNames } from "@/lib/my-data";

export function ChainsPanel() {
  const { data } = useQuery({
    queryKey: ["admin", "chains"],
    queryFn: async () => {
      const { data: rows, error } = await supabase.from("trade_chains").select("*").order("created_at", { ascending: false }).limit(50);
      if (error) throw new Error(error.message);
      return rows;
    },
  });
  const names = useNames((data ?? []).map((row) => row.creator_id));
  return (
    <ul className="space-y-2">
      {data?.length === 0 ? <li className="text-muted-foreground">No trade chains yet.</li> : null}
      {(data ?? []).map((row) => (
        <li key={row.id}>
          <Link to="/chain/$id" params={{ id: row.id }} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border p-4 hover:border-primary/50">
            <span className="min-w-0 truncate">{row.title} · started by {nameOf(names.data, row.creator_id)} · {dateTime(row.created_at)}{row.status_reason ? ` · ${row.status_reason}` : ""}</span>
            <Pill tone={chainTone(row.status)}>{CHAIN_STATUS_LABEL[row.status] ?? row.status}</Pill>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function DefaultsPanel() {
  const action = useAdminAction();
  const [percents, setPercents] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { data } = useQuery({
    queryKey: ["admin", "defaults"],
    queryFn: async () => {
      const { data: rows, error } = await supabase.from("default_cases").select("*").order("created_at", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      return rows;
    },
  });
  const names = useNames((data ?? []).flatMap((row) => [row.bidder_id, row.reported_by]));
  const decide = (id: string, decision: string, percent: number | null, done: string) => {
    const note = (notes[id] ?? "").trim();
    if (!note) { toast.error("Add a note explaining the decision."); return; }
    action.mutate({ work: () => supabase.rpc("admin_decide_default", { _case: id, _decision: decision, _percent: percent ?? 0, _note: note }), done });
  };
  return (
    <ul className="space-y-3">
      {data?.length === 0 ? <li className="text-muted-foreground">No auction defaults have been reported.</li> : null}
      {(data ?? []).map((row) => (
        <li key={row.id} className="space-y-3 rounded-2xl border border-border p-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
            <div className="min-w-0">
              <Link to="/trade/$id" params={{ id: row.transaction_id }} className="font-semibold hover:text-primary">
                {nameOf(names.data, row.bidder_id)} · winning bid {inr(row.agreed_value)}
              </Link>
              <p className="text-sm text-muted-foreground">Reported by {nameOf(names.data, row.reported_by)} · {dateTime(row.created_at)} · minimum {row.min_percent}%</p>
            </div>
            <Pill>{DEFAULT_STATUS_LABEL[row.status] ?? row.status}</Pill>
          </div>
          {row.details ? <p className="text-muted-foreground">{row.details}</p> : null}
          {row.penalty_percent !== null ? <p>Penalty: {row.penalty_percent}% = {inr(row.penalty_amount)} (recorded, not charged)</p> : null}
          {row.appeal_text ? <p className="text-muted-foreground">Appeal: {row.appeal_text}</p> : null}
          {row.status === "reported" || row.status === "appealed" ? (
            <div className="grid gap-2 md:grid-cols-[7rem_minmax(0,1fr)_auto_auto] md:items-center">
              {row.status === "reported" ? (
                <Input
                  inputMode="decimal"
                  aria-label="Penalty percent"
                  value={percents[row.id] ?? String(row.min_percent)}
                  onChange={(event) => setPercents((value) => ({ ...value, [row.id]: event.target.value.replace(/[^\d.]/g, "") }))}
                />
              ) : <span className="text-sm text-muted-foreground">Appeal</span>}
              <Input aria-label="Decision note" placeholder="Reason for the decision" value={notes[row.id] ?? ""} onChange={(event) => setNotes((value) => ({ ...value, [row.id]: event.target.value }))} />
              {row.status === "reported" ? (
                <>
                  <Button size="sm" disabled={action.isPending} onClick={() => decide(row.id, "penalty", Number(percents[row.id] ?? row.min_percent), "Penalty recorded.")}>Set penalty</Button>
                  <Button size="sm" variant="glass" disabled={action.isPending} onClick={() => decide(row.id, "waive", null, "No penalty recorded.")}>Waive</Button>
                </>
              ) : (
                <>
                  <Button size="sm" disabled={action.isPending} onClick={() => decide(row.id, "uphold_appeal", null, "Appeal accepted.")}>Accept appeal</Button>
                  <Button size="sm" variant="glass" disabled={action.isPending} onClick={() => decide(row.id, "reject_appeal", null, "Appeal rejected.")}>Reject appeal</Button>
                </>
              )}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
