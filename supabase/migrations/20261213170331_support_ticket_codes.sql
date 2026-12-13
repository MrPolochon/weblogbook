-- Seules les références du nouveau format sont concernées. Conserver aussi
-- l'unicité après fermeture, pour retrouver sans ambiguïté un historique.
CREATE UNIQUE INDEX IF NOT EXISTS idx_support_tickets_code
  ON public.support_tickets (short_id)
  WHERE short_id ~ '^[A-Z]{5}$';
