import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, Pill } from "@/components/site/bits";
import { CHAIN_STATUS_LABEL, chainTone, listingIdFrom } from "@/lib/chains";
import { dateTime, errorMessage } from "@/lib/format";
import { nameOf, useNames } from "@/lib/my-data";

export const Route = createFileRoute("/_authenticated/dashboard/chains")({ component: Chains });

type Leg = { listing: string; title: string; owner: string; receiver: string };

async function findListing(id: string) {
  const { data, error } = await supabase.from("listings").select("id, title, owner_id, status, kind, is_demo, expires_at").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !data.owner_id || data.is_demo || data.status !== "active" || data.kind !== "standard" || new Date(data.expires_at).getTime() <= Date.now()) {
    throw new Error("Only live standard listings from real members can join a chain.");
  }
  return { listing: data.id, title: data.title, owner: data.owner_id, receiver: "" };
}

function Chains() {
  const { userId } = Route.useRouteContext();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [link, setLink] = useState("");
  const [legs, setLegs] = useState<Leg[]>([]);

  const chains = useQuery({
    queryKey: ["chains", userId],
    queryFn: async () => {
      const { data: ids, error: idError } = await supabase.rpc("my_chain_ids");
      if (idError) throw new Error(idError.message);
      if (ids.length === 0) return [];
      const { data, error } = await supabase.from("trade_chains").select("*").in("id", ids).order("created_at", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const candidates = useQuery({
    queryKey: ["chain-candidates", userId],
    queryFn: async () => {
      const { data: saved } = await supabase.from("saved_listings").select("listing_id").eq("user_id", userId).limit(100);
      const savedIds = (saved ?? []).map((row) => row.listing_id);
      const filter = savedIds.length ? `owner_id.eq.${userId},id.in.(${savedIds.join(",")})` : `owner_id.eq.${userId}`;
      const { data, error } = await supabase
        .from("listings").select("id, title, owner_id").or(filter)
        .eq("status", "active").eq("kind", "standard").eq("is_demo", false).gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const names = useNames(legs.map((leg) => leg.owner));
  const people = [...new Set(legs.map((leg) => leg.owner))];
  const label = (id: string) => (id === userId ? "You" : nameOf(names.data, id));

  const add = useMutation({
    mutationFn: async (text: string) => {
      const id = listingIdFrom(text);
      if (!id) throw new Error("Paste the link of a listing, or pick one from the list.");
      if (legs.some((leg) => leg.listing === id)) throw new Error("That item is already in the chain.");
      if (legs.length >= 12) throw new Error("A chain can hold at most 12 items.");
      return findListing(id);
    },
    onSuccess: (leg) => { setLegs((value) => [...value, leg]); setLink(""); },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_chain", {
        _title: title,
        _note: note,
        _legs: legs.map((leg) => ({ listing: leg.listing, receiver: leg.receiver })),
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: async (id) => {
      toast.success("Chain created. The other members have been invited.");
      await navigate({ to: "/chain/$id", params: { id } });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (legs.length < 3) { toast.error("Add at least three items from three different members."); return; }
    if (legs.some((leg) => !leg.receiver)) { toast.error("Choose who receives each item."); return; }
    create.mutate();
  };
  const unused = (candidates.data ?? []).filter((row) => !legs.some((leg) => leg.listing === row.id));

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-4xl font-bold">Trade chains</h1>
        <p className="mt-2 text-muted-foreground">
          Link three or more members in one exchange: each person gives one item and receives another. Nothing is reserved until everyone accepts, and the chain is complete only when every exchange in it is confirmed.
        </p>
      </header>

      <section>
        <h2 className="mb-4 text-2xl font-semibold">Your chains</h2>
        {chains.isPending ? <p className="text-muted-foreground">Loading…</p> : null}
        {chains.data?.length === 0 ? <p className="text-muted-foreground">You are not part of any trade chain yet.</p> : null}
        <ul className="space-y-3">
          {(chains.data ?? []).map((chain) => (
            <li key={chain.id}>
              <Link to="/chain/$id" params={{ id: chain.id }} className="glass lift grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-3xl p-5">
                <div className="min-w-0">
                  <p className="truncate text-lg font-semibold">{chain.title}</p>
                  <p className="truncate text-sm text-muted-foreground">{chain.creator_id === userId ? "Started by you" : "You were invited"} · {dateTime(chain.created_at)}</p>
                </div>
                <Pill tone={chainTone(chain.status)}>{CHAIN_STATUS_LABEL[chain.status] ?? chain.status}</Pill>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={submit} className="glass space-y-5 rounded-3xl p-6">
        <h2 className="text-2xl font-semibold">Start a chain</h2>
        <Field label="Name">
          <Input value={title} onChange={(event) => setTitle(event.target.value)} required minLength={3} maxLength={120} placeholder="Camera, bicycle and watch swap" />
        </Field>
        <Field label="Note for the others (optional)">
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={2} />
        </Field>

        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Add one of your items or a saved listing">
            <Select value="" onValueChange={(id) => add.mutate(id)}>
              <SelectTrigger aria-label="Add one of your items or a saved listing"><SelectValue placeholder={unused.length ? "Choose an item" : "Nothing to choose from"} /></SelectTrigger>
              <SelectContent>
                {unused.map((row) => <SelectItem key={row.id} value={row.id}>{row.owner_id === userId ? "Yours" : "Saved"} · {row.title}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Or paste a listing link">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <Input value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://…/listing/…" />
              <Button type="button" variant="glass" className="h-11" disabled={add.isPending || !link.trim()} onClick={() => add.mutate(link)}>Add</Button>
            </div>
          </Field>
        </div>

        <ul className="space-y-3">
          {legs.length === 0 ? <li className="text-muted-foreground">No items added yet. Include one of your own items.</li> : null}
          {legs.map((leg) => (
            <li key={leg.listing} className="grid gap-3 rounded-2xl border border-border p-4 md:grid-cols-[minmax(0,1fr)_auto_14rem_auto] md:items-center">
              <div className="min-w-0">
                <p className="truncate font-semibold">{leg.title}</p>
                <p className="truncate text-sm text-muted-foreground">Given by {label(leg.owner)}</p>
              </div>
              <ArrowRight className="hidden size-5 text-primary md:block" aria-hidden="true" />
              <Select value={leg.receiver} onValueChange={(receiver) => setLegs((value) => value.map((row) => (row.listing === leg.listing ? { ...row, receiver } : row)))}>
                <SelectTrigger aria-label={`Who receives ${leg.title}`}><SelectValue placeholder="Goes to…" /></SelectTrigger>
                <SelectContent>
                  {people.filter((id) => id !== leg.owner).map((id) => <SelectItem key={id} value={id}>{label(id)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${leg.title}`} onClick={() => setLegs((value) => value.filter((row) => row.listing !== leg.listing).map((row) => (row.receiver === leg.owner ? { ...row, receiver: "" } : row)))}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">Every member in the chain must give one item and receive one. Chains are item-for-item only, with no cash or credits.</p>
        <Button type="submit" disabled={create.isPending}>Create chain and invite members</Button>
      </form>
    </div>
  );
}
