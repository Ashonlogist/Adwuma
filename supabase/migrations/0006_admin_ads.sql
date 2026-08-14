-- Adwuma: admin-gated, site-wide ads
-- Ads are a global product surface managed by admins only; every signed-in
-- user simply sees the slots. The previous owner-scoped ads model was wrong
-- for a multi-user app.

-- Admin registry (who can manage ads + other site settings).
create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
create policy "self read" on public.admins
  for select using (auth.uid() = user_id);

-- Helper used by RLS policies. security definer so it can see the table.
create or replace function public.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = uid)
$$;

grant execute on function public.is_admin(uuid) to anon, authenticated;

-- Ads become global: drop the owner column and its FK.
drop policy if exists "owner all" on public.ads;
alter table public.ads drop column owner_id;

-- Any authenticated user may read ads; only admins may create/update/delete.
create policy "authenticated read" on public.ads
  for select using (auth.role() = 'authenticated');
create policy "admin write" on public.ads
  for all using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));
