-- 1. Bid item value is derived from the offered listings, never from the caller.
create or replace function public.place_bid(_listing uuid, _cash numeric, _items uuid[], _items_value numeric, _message text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); l public.listings; prev public.bids; total numeric; bid uuid; n int; items_total numeric := 0;
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  _cash := coalesce(_cash, 0);
  select coalesce(array_agg(distinct x), '{}') into _items from unnest(coalesce(_items, '{}')) x;
  if _cash < 0 then raise exception 'Amounts cannot be negative'; end if;
  select * into l from listings where id = _listing for update;
  if not found or l.is_demo or l.kind <> 'auction' or l.status <> 'active' or l.auction_ends_at <= now() then
    raise exception 'This auction is not open for bids';
  end if;
  if l.owner_id = uid then raise exception 'You cannot bid on your own auction'; end if;
  if cardinality(_items) > 0 then
    select count(*), coalesce(sum(suggested_value), 0) into n, items_total from listings
      where id = any(_items) and owner_id = uid and status = 'active' and kind = 'standard' and expires_at > now();
    if n <> cardinality(_items) then raise exception 'Bid items must be your own active listings'; end if;
  end if;
  total := _cash + items_total;
  if total <= 0 then raise exception 'Add cash or items to your bid'; end if;
  if total < coalesce(l.auction_start_value, 0) then raise exception 'Your bid is below the starting value'; end if;
  select * into prev from bids where listing_id = _listing and bidder_id = uid and status = 'active';
  if found then
    if total <= prev.total_value then raise exception 'A bid cannot be withdrawn or reduced. You can only improve it'; end if;
    update bids set status = 'superseded' where id = prev.id;
  end if;
  insert into bids (listing_id, bidder_id, cash_amount, items_value, message)
    values (_listing, uid, _cash, items_total, nullif(trim(coalesce(_message,'')), '')) returning id into bid;
  insert into bid_items (bid_id, listing_id) select bid, x from unnest(_items) x;
  perform notify(l.owner_id, 'auction', 'New bid on ' || l.title, 'A new bid was placed on your auction.', '/listing/' || _listing::text);
  return bid;
end $function$;

-- 2. Admins cannot act on their own account or their own trades.
create or replace function public.admin_adjust_credits(_user uuid, _delta integer, _reason text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := require_admin(); bal int;
begin
  if _user = uid then raise exception 'You cannot change your own Trade Credits. Ask another admin'; end if;
  if _delta = 0 then raise exception 'Enter an amount'; end if;
  if coalesce(trim(_reason), '') = '' then raise exception 'A reason is required'; end if;
  update credit_accounts set balance = balance + _delta, updated_at = now()
    where user_id = _user and balance + _delta >= 0 returning balance into bal;
  if not found then raise exception 'Member not found or balance would go below zero'; end if;
  insert into credit_ledger (user_id, delta, balance_after, reason, ref_type, created_by)
    values (_user, _delta, bal, _reason, 'admin_adjustment', uid);
  insert into audit_logs (actor_id, action, target_type, target_id, details)
    values (uid, 'credits_adjusted', 'user', _user::text, jsonb_build_object('delta', _delta, 'balance_after', bal, 'reason', _reason));
  perform notify(_user, 'credits', 'Trade Credits updated', 'Your balance changed by ' || _delta::text || '. ' || _reason, '/dashboard/credits');
  return bal;
end $function$;

create or replace function public.admin_set_verified(_user uuid, _verified boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := require_admin();
begin
  if _user = uid then raise exception 'You cannot change your own verified status. Ask another admin'; end if;
  update profiles set is_verified = _verified where id = _user;
  insert into audit_logs (actor_id, action, target_type, target_id, details)
    values (uid, 'user_verified', 'user', _user::text, jsonb_build_object('verified', _verified));
  perform notify(_user, 'verification', 'Verification updated',
    case when _verified then 'Your account is now marked as verified.' else 'Your verified status was removed.' end, '/dashboard/verification');
end $function$;

create or replace function public.admin_review_verification(_record uuid, _status text, _note text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := require_admin(); v public.verification_records;
begin
  if _status not in ('approved','rejected') then raise exception 'Unsupported decision'; end if;
  select * into v from verification_records where id = _record;
  if not found then raise exception 'Request not found'; end if;
  if v.user_id = uid then raise exception 'You cannot review your own verification request. Ask another admin'; end if;
  update verification_records set status = _status, admin_note = _note, reviewed_by = uid, reviewed_at = now() where id = _record;
  if _status = 'approved' and v.kind = 'identity' then update profiles set is_verified = true where id = v.user_id; end if;
  if _status = 'approved' and v.kind = 'business' then update businesses set is_verified = true where owner_id = v.user_id; end if;
  insert into audit_logs (actor_id, action, target_type, target_id, details)
    values (uid, 'verification_reviewed', 'verification', _record::text, jsonb_build_object('kind', v.kind, 'status', _status, 'note', _note));
  perform notify(v.user_id, 'verification', 'Verification ' || _status, 'Your ' || v.kind || ' verification request was ' || _status || '.', '/dashboard/verification');
end $function$;

create or replace function public.admin_update_dispute(_dispute uuid, _status text, _resolution text, _outcome text default null::text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := require_admin(); d public.disputes; t public.transactions;
begin
  select * into d from disputes where id = _dispute;
  if not found then raise exception 'Dispute not found'; end if;
  select * into t from transactions where id = d.transaction_id for update;
  if uid in (t.party_a, t.party_b) or uid = d.opened_by then
    raise exception 'You cannot decide a dispute on your own trade. Ask another admin';
  end if;
  update disputes set status = _status, resolution = _resolution, updated_at = now() where id = _dispute;
  if _outcome = 'cancelled' and t.status = 'disputed' then
    update transactions set status = 'cancelled', cancelled_by = uid, cancel_reason = 'Cancelled after dispute review' where id = t.id;
    perform release_transaction_listings(t.id);
  elsif _outcome = 'completed' and t.status = 'disputed' then
    if t.completed_at is not null then update transactions set status = 'completed' where id = t.id;
    else perform complete_transaction(t.id, uid); end if;
  elsif _outcome = 'reopen' and t.status = 'disputed' then
    update transactions set status = case when t.completed_at is not null then 'completed'::transaction_status else 'awaiting_confirmation'::transaction_status end where id = t.id;
  end if;
  insert into audit_logs (actor_id, action, target_type, target_id, details)
    values (uid, 'dispute_updated', 'dispute', _dispute::text, jsonb_build_object('status', _status, 'outcome', _outcome, 'resolution', _resolution));
  perform notify(t.party_a, 'dispute', 'Dispute update', 'TradeNet updated the dispute on your trade.', '/trade/' || t.id::text);
  perform notify(t.party_b, 'dispute', 'Dispute update', 'TradeNet updated the dispute on your trade.', '/trade/' || t.id::text);
end $function$;

-- 3. Declining a group trade ends access to it.
create or replace function public.my_chain_ids()
 returns setof uuid
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select chain_id from public.trade_chain_members where user_id = auth.uid() and status <> 'declined'
$function$;

-- 4. Profiles are visible only when publicly active or connected to the viewer.
create or replace function public.profile_is_visible(_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select
    _id = auth.uid()
    or coalesce(has_role(auth.uid(), 'admin'), false)
    or exists (select 1 from listings l where l.owner_id = _id and l.status in ('active','reserved','traded'))
    or exists (select 1 from bids b join listings l on l.id = b.listing_id where b.bidder_id = _id and l.kind = 'auction')
    or exists (select 1 from reviews r where (r.reviewer_id = _id or r.reviewee_id = _id) and review_is_public(r.transaction_id))
    or (auth.uid() is not null and (
      exists (select 1 from offers o where (o.from_user = auth.uid() and o.to_user = _id) or (o.to_user = auth.uid() and o.from_user = _id))
      or exists (select 1 from transactions t where (t.party_a = auth.uid() and t.party_b = _id) or (t.party_b = auth.uid() and t.party_a = _id))
      or exists (select 1 from conversations c where (c.user_a = auth.uid() and c.user_b = _id) or (c.user_b = auth.uid() and c.user_a = _id))
      or exists (select 1 from trade_chain_members mine join trade_chain_members theirs on theirs.chain_id = mine.chain_id
                 where mine.user_id = auth.uid() and mine.status <> 'declined' and theirs.user_id = _id)
    ))
$function$;

revoke all on function public.profile_is_visible(uuid) from public;
grant execute on function public.profile_is_visible(uuid) to anon, authenticated;

drop policy if exists "Profiles are public" on public.profiles;
create policy "Profiles visible when active or connected" on public.profiles
  for select to anon, authenticated
  using ((select public.profile_is_visible(id)));

create index if not exists listings_owner_status_idx on public.listings (owner_id, status);
create index if not exists bids_bidder_idx on public.bids (bidder_id);
create index if not exists reviews_reviewer_idx on public.reviews (reviewer_id);
create index if not exists reviews_reviewee_idx on public.reviews (reviewee_id);