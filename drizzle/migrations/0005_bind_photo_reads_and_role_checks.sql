drop policy if exists "Public views photos in use" on storage.objects;
drop policy if exists "Members view photos in use and own uploads" on storage.objects;

create policy "Members view own uploads" on storage.objects
  for select to authenticated
  using (bucket_id in ('listing-images', 'avatars') and owner_id = (select auth.uid())::text);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select (_user_id = auth.uid() or coalesce(auth.role(), '') not in ('authenticated', 'anon'))
    and exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$function$;