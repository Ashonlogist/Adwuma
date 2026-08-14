-- Adwuma: monetization (site-wide mode + subscriptions)
-- The admin flips the whole app's money model with one button. Modes:
--   free      -> everything free, no prompts
--   donation  -> everything free, voluntary GHS 5/month support prompt
--   freemium  -> AI premium features gated behind subscription (7-day trial)
--   paywall   -> entire app behind subscription (7-day trial)

-- Global site config (single row).
create table public.site_config (
  id boolean primary key default true check (id = true),
  monetization_mode text not null default 'donation'
    check (monetization_mode in ('free', 'donation', 'freemium', 'paywall')),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

insert into public.site_config (id) values (true);

alter table public.site_config enable row level security;
create policy "anyone read" on public.site_config
  for select using (auth.role() = 'authenticated');
create policy "admin write" on public.site_config
  for update using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- Subscriptions / support (Paystack). provider_email lets the webhook match
-- an incoming payment to the right user.
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  provider_email text,
  status text not null default 'active' check (status in ('active', 'canceled', 'expired')),
  provider text not null default 'paystack',
  plan text not null default 'supporter-ghs5',
  provider_customer_code text,
  provider_subscription_code text unique,
  started_at timestamptz not null default now(),
  renews_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;
create policy "owner all" on public.subscriptions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
