import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, ImagePlus, Send, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/site/bits";
import { dateTime, errorMessage } from "@/lib/format";
import { nameOf, useNames } from "@/lib/my-data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/messages")({
  validateSearch: (search: Record<string, unknown>): { c?: string } => {
    const c = search["c"];
    return typeof c === "string" && /^[0-9a-f-]{36}$/i.test(c) ? { c } : {};
  },
  component: Messages,
});

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_LINK_SECONDS = 60 * 60;

function Thread({ conversationId, userId }: { conversationId: string; userId: string }) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const { data: messages } = useQuery({
    queryKey: ["messages", conversationId],
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase.from("messages").select("*").eq("conversation_id", conversationId).order("created_at").limit(500);
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const count = messages?.length ?? 0;
  const photoPaths = (messages ?? []).flatMap((message) => (message.attachment_path ? [message.attachment_path] : []));
  const { data: photoUrls, isPending: photosPending } = useQuery({
    queryKey: ["message-photos", conversationId, photoPaths],
    enabled: photoPaths.length > 0,
    staleTime: (PHOTO_LINK_SECONDS / 2) * 1000,
    placeholderData: (previous: Record<string, string> | undefined) => previous,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("message-attachments").createSignedUrls(photoPaths, PHOTO_LINK_SECONDS);
      if (error) throw new Error(error.message);
      return Object.fromEntries(data.flatMap((entry) => (entry.path && entry.signedUrl ? [[entry.path, entry.signedUrl]] : [])));
    },
  });
  const scrollToEnd = () => end.current?.scrollIntoView({ block: "nearest" });
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
    if (count > 0) void supabase.rpc("mark_conversation_read", { _conversation: conversationId }).then(() => queryClient.invalidateQueries({ queryKey: ["unread-count"] }));
  }, [count, conversationId, queryClient]);
  useEffect(() => {
    const preview = photo?.preview;
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [photo]);

  const clearPhoto = () => {
    setPhoto(null);
    if (picker.current) picker.current.value = "";
  };
  const choosePhoto = (file: File | undefined) => {
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type) || file.size > PHOTO_MAX_BYTES) {
      toast.error("Choose a JPEG, PNG or WebP photo under 5 MB.");
      if (picker.current) picker.current.value = "";
      return;
    }
    setPhoto({ file, preview: URL.createObjectURL(file) });
  };

  const send = useMutation({
    mutationFn: async ({ text, file }: { text: string; file: File | null }) => {
      let path: string | null = null;
      if (file) {
        path = `${conversationId}/${userId}/${crypto.randomUUID()}`;
        const upload = await supabase.storage.from("message-attachments").upload(path, file, { contentType: file.type });
        if (upload.error) throw new Error("The photo could not be uploaded. Please try again.");
      }
      const { error } = await supabase.from("messages").insert({ conversation_id: conversationId, sender_id: userId, body: text, attachment_path: path });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      setBody("");
      clearPhoto();
      await queryClient.invalidateQueries({ queryKey: ["messages", conversationId] });
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = body.trim();
    if (text || photo) send.mutate({ text, file: photo?.file ?? null });
  };

  return (
    <div className="flex h-[65vh] flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto p-5" aria-live="polite">
        {count === 0 ? <p className="text-center text-muted-foreground">No messages yet. Say hello.</p> : null}
        {(messages ?? []).map((message) => {
          const mine = message.sender_id === userId;
          const photoUrl = message.attachment_path ? photoUrls?.[message.attachment_path] : undefined;
          return (
            <div key={message.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[80%] rounded-3xl px-4 py-2.5", mine ? "bg-primary text-primary-foreground" : "bg-foreground/8")}>
                {message.attachment_path ? (
                  photoUrl ? (
                    <a href={photoUrl} target="_blank" rel="noreferrer" className="-mx-1.5 mb-1.5 block" aria-label="Open photo in a new tab">
                      <img src={photoUrl} alt="Photo sent in this conversation" onLoad={scrollToEnd} className="max-h-72 w-auto max-w-full rounded-2xl object-contain" />
                    </a>
                  ) : (
                    <p className="-mx-1.5 mb-1.5 grid h-40 w-56 max-w-full place-items-center rounded-2xl bg-background/20 text-sm">
                      {photosPending ? "Loading photo…" : "Photo unavailable"}
                    </p>
                  )
                ) : null}
                {message.body ? <p className="whitespace-pre-line break-words">{message.body}</p> : null}
                <p className={cn("mt-1 flex items-center justify-end gap-1 text-xs", mine ? "text-primary-foreground/70" : "text-muted-foreground")}>
                  {dateTime(message.created_at)}
                  {mine ? (message.read_at ? <CheckCheck className="size-3.5" aria-label="Read" /> : <Check className="size-3.5" aria-label="Sent" />) : null}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {photo ? (
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t border-border px-4 py-3">
          <img src={photo.preview} alt="Photo ready to send" className="size-16 shrink-0 rounded-2xl object-cover" />
          <p className="min-w-0 truncate text-sm text-muted-foreground">{photo.file.name}</p>
          <Button type="button" variant="ghost" size="icon" aria-label="Remove photo" onClick={clearPhoto} disabled={send.isPending}><X /></Button>
        </div>
      ) : null}
      <form onSubmit={submit} className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2 border-t border-border p-4">
        <input
          ref={picker}
          type="file"
          accept={PHOTO_TYPES.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-label="Photo file"
          onChange={(event) => choosePhoto(event.target.files?.[0])}
        />
        <Button type="button" variant="ghost" size="icon" aria-label="Attach a photo" onClick={() => picker.current?.click()} disabled={send.isPending}><ImagePlus /></Button>
        <Input value={body} onChange={(event) => setBody(event.target.value)} maxLength={4000} placeholder={photo ? "Add a caption (optional)" : "Write a message"} aria-label="Message" />
        <Button type="submit" size="icon" aria-label="Send message" disabled={send.isPending || (!body.trim() && !photo)}><Send /></Button>
      </form>
    </div>
  );
}

function Messages() {
  const { c } = Route.useSearch();
  const { userId } = Route.useRouteContext();
  const { data: conversations, isPending } = useQuery({
    queryKey: ["conversations", userId],
    refetchInterval: 15000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("conversations").select("*").or(`user_a.eq.${userId},user_b.eq.${userId}`).order("last_message_at", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      const ids = data.flatMap((row) => (row.listing_id ? [row.listing_id] : []));
      const { data: listings } = ids.length ? await supabase.from("listings").select("id, title").in("id", ids) : { data: [] };
      const titles = new Map((listings ?? []).map((listing) => [listing.id, listing.title]));
      return data.map((row) => ({ ...row, other: row.user_a === userId ? row.user_b : row.user_a, title: row.listing_id ? titles.get(row.listing_id) : undefined }));
    },
  });
  const names = useNames((conversations ?? []).map((conversation) => conversation.other));
  const selected = conversations?.find((conversation) => conversation.id === c);

  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-bold">Messages</h1>
      {isPending ? <p className="text-muted-foreground">Loading…</p> : null}
      {conversations && conversations.length === 0 ? (
        <EmptyState title="No conversations yet" body="Use Message owner on a listing to start one." action={<Button asChild><Link to="/marketplace">Browse the marketplace</Link></Button>} />
      ) : null}
      {conversations && conversations.length > 0 ? (
        <div className="glass grid overflow-hidden rounded-3xl md:grid-cols-[18rem_minmax(0,1fr)]">
          <ul className={cn("divide-y divide-border border-border md:border-r", selected ? "hidden md:block" : "block")}>
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <Link
                  to="/dashboard/messages"
                  search={{ c: conversation.id }}
                  className={cn("block px-5 py-4 hover:bg-foreground/5", conversation.id === c && "bg-primary/10")}
                >
                  <p className="truncate font-semibold">{nameOf(names.data, conversation.other)}</p>
                  <p className="truncate text-sm text-muted-foreground">{conversation.title ?? "General conversation"}</p>
                </Link>
              </li>
            ))}
          </ul>
          <div className={cn(selected ? "block" : "hidden md:block")}>
            {selected ? (
              <>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{nameOf(names.data, selected.other)}</p>
                    {selected.listing_id ? (
                      <Link to="/listing/$id" params={{ id: selected.listing_id }} className="block truncate text-sm text-primary hover:underline">{selected.title ?? "View listing"}</Link>
                    ) : null}
                  </div>
                  <Button asChild variant="ghost" size="sm" className="md:hidden"><Link to="/dashboard/messages">Back</Link></Button>
                </div>
                <Thread key={selected.id} conversationId={selected.id} userId={userId} />
              </>
            ) : (
              <p className="p-10 text-center text-muted-foreground">Choose a conversation.</p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
