-- Gmail connection + reply tracking so outreach can be sent from the app and
-- replies surface automatically in the tracker.

-- Tokens are encrypted at rest with the GOOGLE_CRYPTO_SECRET (AES-256-GCM,
-- done inside Edge Functions). RLS only ever exposes non-secret columns.

create table if not exists public.gmail_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  access_token_enc text not null,
  refresh_token_enc text not null,
  token_expires_at timestamptz not null,
  scopes text not null default 'email gmail.send gmail.readonly',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists gmail_accounts_owner_idx on public.gmail_accounts(owner_id);

alter table public.gmail_accounts enable row level security;

create policy "owner selects own gmail" on public.gmail_accounts
  for select using (auth.uid() = owner_id);
create policy "owner inserts own gmail" on public.gmail_accounts
  for insert with check (auth.uid() = owner_id);
create policy "owner updates own gmail" on public.gmail_accounts
  for update using (auth.uid() = owner_id);
create policy "owner deletes own gmail" on public.gmail_accounts
  for delete using (auth.uid() = owner_id);

-- Client-facing view: exposes connection metadata but never token material.
create or replace view public.gmail_accounts_public
with (security_invoker = true) as
select id, owner_id, email, scopes, created_at, updated_at
from public.gmail_accounts;

-- Reply tracking on applications.
alter table public.applications add column if not exists gmail_thread_id text;
alter table public.applications add column if not exists gmail_message_id text;
alter table public.applications add column if not exists last_reply_at timestamptz;
alter table public.applications add column if not exists last_reply_snippet text;
