-- New-match digest cursor: the last time a user was emailed a "new matches
-- found for you" summary. send-match-alerts emails jobs scored after this.
alter table public.candidate_profile add column if not exists last_match_alert_at timestamptz;
