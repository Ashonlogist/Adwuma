-- Adwuma: ads (monetization)
-- Owner-managed ad slots so monetization never touches jobs or outreach data.
-- kind: sponsored = direct sold slots (default), adsense/affiliate reserved for
-- later once the site has public content and traffic.
-- placement: feed = card between job results, sidebar = banner slot.

create table public.ads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'sponsored' check (kind in ('sponsored','adsense','affiliate')),
  placement text not null default 'feed' check (placement in ('feed','sidebar')),
  title text not null,
  body text,
  cta_label text not null default 'Learn more',
  cta_url text not null,
  enabled boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ads_owner_placement_idx on public.ads (owner_id, placement, enabled);

alter table public.ads enable row level security;
create policy "owner all" on public.ads
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
