-- Adwuma: jobs upsert constraint
-- Edge functions ingest with PostgREST upsert + onConflict('owner_id,source_url').
-- PostgREST can only match ON CONFLICT against a real constraint, not a partial
-- index, so replace the partial unique index with a full unique constraint.
-- Postgres treats NULLs as distinct in unique constraints, so manually-added
-- jobs without a source_url remain allowed.

drop index if exists jobs_source_url_idx;
alter table public.jobs
  add constraint jobs_owner_source_url_key unique (owner_id, source_url);
