-- Expand allowed editorial/news categories on community_events
ALTER TABLE public.community_events
  DROP CONSTRAINT IF EXISTS community_events_category_check;

ALTER TABLE public.community_events
  ADD CONSTRAINT community_events_category_check
  CHECK (
    category IN (
      'Festival',
      'Gastronomía',
      'Cultura',
      'Deportes',
      'Turismo',
      'Emprendedores',
      'Policiales',
      'Política',
      'Economía',
      'Sociedad',
      'Clima',
      'Internacional',
      'Actualidad'
    )
  );
