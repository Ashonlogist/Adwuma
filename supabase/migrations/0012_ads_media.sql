-- Adwuma: rich media on sponsored slots
-- Optional image and video URLs so sponsors can run banner/rich creative.
-- Video is always muted + looped (plays inline) — never autoplay with sound.

alter table public.ads
  add column if not exists image_url text,
  add column if not exists video_url text;
