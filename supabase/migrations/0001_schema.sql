-- Adwuma: schema foundation
-- All tables are scoped by owner_id (auth.uid()) so the same
-- deployment can serve more than one person later. RLS keeps each
-- user's data isolated even in shared infrastructure.

create extension if not exists "pgcrypto";

-- ============================================================
-- candidate_profile
-- ============================================================
create table public.candidate_profile (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  full_name text,
  email text,
  phone text,
  whatsapp text,
  passport_country text,
  passport_expiry date,
  passport_number text,
  primary_trade text,
  skills text[] default '{}',
  brands text[] default '{}',
  years_experience integer,
  certifications jsonb default '[]'::jsonb,
  languages text[] default '{}',
  target_countries text[] default '{}',
  open_to_any_country boolean default false,
  relocation_timeline text,
  salary_floor numeric,
  willingness_notes text,
  bio text,
  portfolio jsonb default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id)
);

-- ============================================================
-- companies
-- ============================================================
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  website text,
  country text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, name)
);

-- ============================================================
-- jobs
-- ============================================================
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  company_name text not null,
  company_id uuid references public.companies(id) on delete set null,
  location text,
  country text,
  description text,
  salary_min numeric,
  salary_max numeric,
  salary_currency text,
  source text not null default 'manual',
  source_url text,
  posted_date date,
  raw_payload jsonb default '{}'::jsonb,
  relevance_score integer,
  relevance_rationale text,
  relevance_status text not null default 'pending' check (relevance_status in ('pending','scored','failed')),
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index jobs_owner_status_idx on public.jobs (owner_id, status);
create index jobs_relevance_idx on public.jobs (owner_id, relevance_score desc nulls last);
create unique index jobs_source_url_idx on public.jobs (owner_id, source_url) where source_url is not null;

-- ============================================================
-- contacts
-- ============================================================
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  email text,
  whatsapp_number text,
  name text,
  role_title text,
  confidence text not null default 'found' check (confidence in ('verified','found','inferred')),
  source_url text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email is not null or whatsapp_number is not null)
);

create index contacts_company_idx on public.contacts (owner_id, company_id);

-- ============================================================
-- applications
-- ============================================================
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  channel text not null check (channel in ('email','whatsapp')),
  draft_subject text,
  draft_body text not null,
  status text not null default 'drafted' check (
    status in ('drafted','sent','replied','interview','offer','rejected','no_response')
  ),
  sent_at timestamptz,
  follow_up_sent_at timestamptz,
  last_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index applications_status_idx on public.applications (owner_id, status);
create index applications_job_idx on public.applications (owner_id, job_id);

-- ============================================================
-- target_companies  (direct-to-employer outreach track)
-- ============================================================
create table public.target_companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  country text,
  priority integer not null default 3,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (owner_id, company_id)
);

-- ============================================================
-- app_config  (single row per owner: thresholds, sources, keys)
-- ============================================================
create table public.app_config (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  relevance_threshold integer not null default 50,
  email_send_method text not null default 'mailto' check (email_send_method in ('mailto','api')),
  sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id)
);

-- ============================================================
-- Row Level Security
-- ============================================================
alter table public.candidate_profile enable row level security;
alter table public.companies enable row level security;
alter table public.jobs enable row level security;
alter table public.contacts enable row level security;
alter table public.applications enable row level security;
alter table public.target_companies enable row level security;
alter table public.app_config enable row level security;

create policy "owner all" on public.candidate_profile
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owner all" on public.companies
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owner all" on public.jobs
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owner all" on public.contacts
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owner all" on public.applications
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owner all" on public.target_companies
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owner all" on public.app_config
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- Keep updated_at fresh.
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger trg_candidate_profile_updated before update on public.candidate_profile
  for each row execute function public.touch_updated_at();
create trigger trg_companies_updated before update on public.companies
  for each row execute function public.touch_updated_at();
create trigger trg_jobs_updated before update on public.jobs
  for each row execute function public.touch_updated_at();
create trigger trg_contacts_updated before update on public.contacts
  for each row execute function public.touch_updated_at();
create trigger trg_app_config_updated before update on public.app_config
  for each row execute function public.touch_updated_at();
