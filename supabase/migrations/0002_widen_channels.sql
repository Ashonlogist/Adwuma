-- Widen outreach channels and add social handles to contacts.

alter table public.applications
  drop constraint if exists applications_channel_check;
alter table public.applications
  add constraint applications_channel_check
  check (channel in ('email','whatsapp','linkedin','facebook','instagram','sms','phone'));

alter table public.contacts
  add column if not exists linkedin_url text,
  add column if not exists facebook_url text,
  add column if not exists instagram_url text;

alter table public.contacts
  drop constraint if exists contacts_check;
alter table public.contacts
  add constraint contacts_check
  check (
    email is not null or whatsapp_number is not null
    or linkedin_url is not null or facebook_url is not null or instagram_url is not null
  );
