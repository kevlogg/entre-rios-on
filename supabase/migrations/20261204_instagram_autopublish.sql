-- Instagram Auto-Publishing: tracking columns on community_events + private connection table
ALTER TABLE public.community_events
  ADD COLUMN IF NOT EXISTS ig_status TEXT CHECK (ig_status IN ('PENDING', 'PUBLISHED', 'FAILED', 'SKIPPED')),
  ADD COLUMN IF NOT EXISTS ig_media_id TEXT,
  ADD COLUMN IF NOT EXISTS ig_permalink TEXT,
  ADD COLUMN IF NOT EXISTS ig_card_url TEXT,
  ADD COLUMN IF NOT EXISTS ig_caption TEXT,
  ADD COLUMN IF NOT EXISTS ig_published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ig_error TEXT;

CREATE INDEX IF NOT EXISTS idx_community_events_ig_status
  ON public.community_events (date DESC, ig_status);

-- Private table (RLS enabled, NO public policies -> accessible only via SUPABASE_SERVICE_ROLE_KEY)
CREATE TABLE IF NOT EXISTS public.instagram_connection (
  id TEXT PRIMARY KEY DEFAULT 'default',
  ig_user_id TEXT NOT NULL,
  ig_username TEXT,
  account_type TEXT,
  access_token TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  last_refreshed_at TIMESTAMPTZ,
  auto_publish_enabled BOOLEAN NOT NULL DEFAULT true,
  daily_limit INT NOT NULL DEFAULT 10,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.instagram_connection ENABLE ROW LEVEL SECURITY;
