CREATE TABLE public.mission_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  tool TEXT NOT NULL,
  label TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mission_activities_status_check CHECK (status IN ('running', 'ok', 'error'))
);
GRANT SELECT ON public.mission_activities TO authenticated;
GRANT ALL ON public.mission_activities TO service_role;
ALTER TABLE public.mission_activities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own mission activities read" ON public.mission_activities FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE INDEX mission_activities_conversation_created_idx ON public.mission_activities (conversation_id, created_at DESC);