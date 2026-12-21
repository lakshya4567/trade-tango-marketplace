alter table public.messages drop constraint messages_body_check;
alter table public.messages add constraint messages_body_check
  check (char_length(body) <= 4000 and (char_length(body) >= 1 or attachment_path is not null));

create or replace function public.messages_after_insert()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare c public.conversations; other uuid; lnk text;
begin
  select * into c from conversations where id = new.conversation_id;
  update conversations set last_message_at = new.created_at where id = c.id;
  other := case when c.user_a = new.sender_id then c.user_b else c.user_a end;
  lnk := '/dashboard/messages?c=' || c.id::text;
  if not exists (select 1 from notifications where user_id = other and link = lnk and read_at is null) then
    perform notify(other, 'message', 'New message', coalesce(nullif(left(new.body, 140), ''), 'Sent a photo'), lnk);
  end if;
  return new;
end $function$;