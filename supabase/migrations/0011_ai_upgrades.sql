-- ============================================================
-- AI effectiveness upgrades
--  - jobs.visa_flag: AI-classified visa sponsorship (yes/no/unknown)
--  - companies.contacts_discovered_at: when background contact
--    discovery last ran for this company (nullable = not yet)
-- ============================================================

alter table public.jobs
  add column visa_flag text
  check (visa_flag in ('yes', 'no', 'unknown'));

create index jobs_visa_flag_idx on public.jobs (owner_id, visa_flag);

alter table public.companies
  add column contacts_discovered_at timestamptz;

-- Allow background discovery to upsert without creating duplicates.
create unique index contacts_email_idx
  on public.contacts (owner_id, company_id, email) where email is not null;
create unique index contacts_was_idx
  on public.contacts (owner_id, company_id, whatsapp_number) where whatsapp_number is not null;

