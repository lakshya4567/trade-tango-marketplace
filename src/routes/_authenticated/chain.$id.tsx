import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageShell, Pill } from "@/components/site/bits";
import { CHAIN_STATUS_LABEL, MEMBER_STATUS_LABEL, chainTone } from "@/lib/chains";
import { TRADE_STATUS_LABEL, dateTime, errorMessage } from "@/lib/format";
import { nameOf, useNames } from "@/lib/my-data";

export const Route = createFileRoute("/_authenticated/chain/$id")({
  head: () => ({
    meta: [
      { title: "Trade chain — TradeNet" },
      { name: "description", content: "The exchanges, participants and status of a TradeNet trade chain." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Trade chain — TradeNet" },
      { property: "og:description", content: "The exchanges, participants and status of a TradeNet trade chain." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChainPage,
});

async function loadChain(id: string) {
  const { data: chain, error } = await supabase.from("trade_chains").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!chain) return null;
  const [members, legs] = await Promise.all([
    supabase.from("trade_chain_members").select("user_id, status, responded_at").eq("chain_id", id),
    supabase.from("trade_chain_legs").select("*").eq("chain_id", id).order("position"),
  ]);
  const legRows = legs.data ?? [];
  const txIds = legRows.flatMap((leg) => (leg.transaction_id ? [leg.transaction_id] : []));
  const { data: listings } = legRows.length ? await supabase.from("listings").select("id, title").in("id", legRows.map((leg) => leg.listing_id)) : { data: [] };
  const { data: trades } = txIds.length ? await supabase.from("transactions").select("id, status").in("id", txIds) : { data: [] };
  const titles = new Map((listings ?? []).map((row) => [row.id, row.title]));
  const statuses = new Map((trades ?? []).map((row) => [row.id, row.status]));
  return {
    chain,
    members: members.data ?? [],
    legs: legRows.map((leg) => ({ ...leg, title: titles.get(leg.listing_id) ?? "Listed item", tradeStatus: leg.transaction_id ? statuses.get(leg.transaction_id) : undefined })),
  };
}

function ChainPage() {
  const { id } = Route.useParams();
  const { userId } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const { data, isPending } = useQuery({ queryKey: ["chain", id], queryFn: () => loadChain(id) });
  const names = useNames(data ? data.members.map((member) => member.user_id) : []);
  const act = useMutation({
    mutationFn: async ({ work }: { work: () => PromiseLike<{ error: { message: string } | null }>; done: string }) => {
      const { error } = await work();
      if (error) throw new Error(error.message);
    },
    onSuccess: async (_data, variables) => {
      toast.success(variables.done);
      await queryClient.invalidateQueries({ queryKey: ["chain", id] });
      await queryClient.invalidateQueries({ queryKey: ["chains"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (isPending) return <PageShell><p className="text-muted-foreground">Loading trade chain…</p></PageShell>;
  if (!data) {
    return (
      <PageShell>
        <EmptyState title="Trade chain not found" body="It doesn't exist, or you are not one of its participants." action={<Button asChild><Link to="/dashboard/chains">Your trade chains</Link></Button>} />
      </PageShell>
    );
  }
  const { chain, members, legs } = data;
  const me = members.find((member) => member.user_id === userId);
  const label = (user: string) => (user === userId ? "You" : nameOf(names.data, user));

  return (
    <PageShell className="max-w-4xl">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-primary">Trade chain</p>
          <h1 className="mt-2 text-4xl font-bold break-words">{chain.title}</h1>
          <p className="mt-2 text-muted-foreground">Started by {label(chain.creator_id)} · {dateTime(chain.created_at)}</p>
        </div>
        <Pill tone={chainTone(chain.status)}>{CHAIN_STATUS_LABEL[chain.status] ?? chain.status}</Pill>
      </div>
      {chain.note ? <p className="mt-5 whitespace-pre-wrap">{chain.note}</p> : null}
      {chain.status_reason ? <p className="mt-5 text-destructive">{chain.status_reason}.</p> : null}

      <section className="glass mt-8 rounded-3xl p-7">
        <h2 className="text-2xl font-semibold">Exchanges</h2>
        <ol className="mt-4 space-y-3">
          {legs.map((leg) => {
            const mine = leg.giver_id === userId || leg.receiver_id === userId;
            return (
              <li key={leg.id} className="rounded-2xl border border-border p-4">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
                  <div className="min-w-0">
                    <p className="text-sm text-muted-foreground">{label(leg.giver_id)} {leg.giver_id === userId ? "give" : "gives"}</p>
                    <Link to="/listing/$id" params={{ id: leg.listing_id }} className="block truncate font-semibold hover:text-primary">{leg.title}</Link>
                  </div>
                  <ArrowRight className="size-5 text-primary" aria-label="to" />
                  <p className="min-w-0 truncate font-semibold">{label(leg.receiver_id)}</p>
                </div>
                {leg.transaction_id ? (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {leg.tradeStatus ? <Pill tone={leg.tradeStatus === "completed" ? "good" : leg.tradeStatus === "awaiting_confirmation" ? "gold" : "bad"}>{TRADE_STATUS_LABEL[leg.tradeStatus]}</Pill> : null}
                    {mine ? <Button asChild size="sm" variant="glass"><Link to="/trade/$id" params={{ id: leg.transaction_id }}>Open this exchange</Link></Button> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
        {chain.status === "active" ? <p className="mt-4 text-sm text-muted-foreground">Open each of your exchanges and confirm it once the handover has happened. If any exchange is cancelled, the whole chain stops.</p> : null}
      </section>

      <section className="glass mt-5 rounded-3xl p-7">
        <h2 className="text-2xl font-semibold">Participants</h2>
        <ul className="mt-4 space-y-2">
          {members.map((member) => (
            <li key={member.user_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border px-4 py-3">
              <Link to="/u/$id" params={{ id: member.user_id }} className="truncate font-semibold hover:text-primary">{label(member.user_id)}</Link>
              <Pill tone={member.status === "accepted" ? "good" : member.status === "declined" ? "bad" : "neutral"}>{MEMBER_STATUS_LABEL[member.status] ?? member.status}</Pill>
            </li>
          ))}
        </ul>
        {chain.status === "forming" && me?.status === "invited" ? (
          <div className="mt-5 flex flex-wrap gap-3">
            <Button disabled={act.isPending} onClick={() => act.mutate({ work: () => supabase.rpc("respond_chain", { _chain: id, _accept: true }), done: "You accepted the chain." })}>Accept</Button>
            <Button variant="destructive" disabled={act.isPending} onClick={() => act.mutate({ work: () => supabase.rpc("respond_chain", { _chain: id, _accept: false }), done: "You declined. The chain is cancelled." })}>Decline</Button>
          </div>
        ) : null}
        {chain.status === "forming" && chain.creator_id === userId ? (
          <Button className="mt-5" variant="glass" disabled={act.isPending} onClick={() => act.mutate({ work: () => supabase.rpc("cancel_chain", { _chain: id }), done: "Chain withdrawn." })}>Withdraw this chain</Button>
        ) : null}
      </section>
    </PageShell>
  );
}
