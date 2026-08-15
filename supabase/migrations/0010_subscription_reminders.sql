-- Track when we last emailed a supporter about their window lapsing, so the
-- daily renewal-reminder cron can't spam the same person every run.
alter table public.subscriptions add column if not exists last_reminder_at timestamptz;
