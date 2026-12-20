CREATE TABLE public.game_exports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content TEXT NOT NULL,
  script_count INTEGER NOT NULL DEFAULT 0,
  part_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
GRANT SELECT ON public.game_exports TO authenticated;
GRANT ALL ON public.game_exports TO service_role;
ALTER TABLE public.game_exports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own game exports read" ON public.game_exports FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE INDEX game_exports_conversation_created_idx ON public.game_exports (conversation_id, created_at DESC);