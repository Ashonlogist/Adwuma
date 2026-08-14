-- Allow a name-only "general contact" placeholder (no channel yet) so users
-- can still draft outreach and supply a recipient manually.

alter table public.contacts
  drop constraint if exists contacts_check;
alter table public.contacts
  add constraint contacts_check
  check (
    email is not null or whatsapp_number is not null
    or linkedin_url is not null or facebook_url is not null or instagram_url is not null
    or name is not null
  );
