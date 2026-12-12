export type LegacyCommunityCategory =
  | 'Festival'
  | 'Gastronomía'
  | 'Cultura'
  | 'Deportes'
  | 'Turismo'
  | 'Emprendedores';

export type NewsCategory =
  | LegacyCommunityCategory
  | 'Policiales'
  | 'Política'
  | 'Economía'
  | 'Sociedad'
  | 'Clima'
  | 'Internacional'
  | 'Actualidad';

export const LEGACY_COMMUNITY_CATEGORIES: readonly LegacyCommunityCategory[] = [
  'Festival',
  'Gastronomía',
  'Cultura',
  'Deportes',
  'Turismo',
  'Emprendedores',
];

export const ALL_NEWS_CATEGORIES: readonly NewsCategory[] = [
  'Policiales',
  'Política',
  'Economía',
  'Sociedad',
  'Clima',
  'Deportes',
  'Turismo',
  'Gastronomía',
  'Cultura',
  'Festival',
  'Emprendedores',
  'Internacional',
  'Actualidad',
];

const LEGACY_SET = new Set<string>(LEGACY_COMMUNITY_CATEGORIES);

function normalizeText(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeNewsCategoryLabel(raw?: string | null): NewsCategory {
  const norm = normalizeText(raw || '');
  if (!norm) return 'Actualidad';
  if (norm.includes('policial') || norm.includes('seguridad') || norm.includes('inseguridad')) return 'Policiales';
  if (norm.includes('politic')) return 'Política';
  if (norm.includes('econom') || norm.includes('finanz') || norm.includes('negocio')) return 'Economía';
  if (norm.includes('clima') || norm.includes('tiempo') || norm.includes('meteor')) return 'Clima';
  if (norm.includes('sociedad') || norm.includes('comunidad') || norm.includes('educac') || norm.includes('salud') || norm.includes('justicia') || norm.includes('informacion general')) return 'Sociedad';
  if (norm.includes('internacional') || norm.includes('mundo')) return 'Internacional';
  if (norm.includes('deport')) return 'Deportes';
  if (norm.includes('gastro')) return 'Gastronomía';
  if (norm.includes('festiv')) return 'Festival';
  if (norm.includes('turis')) return 'Turismo';
  if (norm.includes('emprend')) return 'Emprendedores';
  if (norm.includes('cultur')) return 'Cultura';
  if (norm.includes('actualidad') || norm.includes('general')) return 'Actualidad';
  return 'Actualidad';
}

export function isLegacyCommunityCategory(cat: string): cat is LegacyCommunityCategory {
  return LEGACY_SET.has(cat);
}

/**
 * Maps expanded news categories to one of the 6 legacy values permitted by
 * `community_events_category_check` in case the DB migration hasn't been run yet.
 */
export function toLegacyDbCategory(cat: NewsCategory | string): LegacyCommunityCategory {
  const normalized = normalizeNewsCategoryLabel(cat);
  if (isLegacyCommunityCategory(normalized)) return normalized;
  if (normalized === 'Economía') return 'Emprendedores';
  if (normalized === 'Clima') return 'Turismo';
  return 'Cultura';
}

/**
 * Extracts `<!-- cat:... -->` metadata embedded in `full_story` if present.
 */
export function extractCategoryFromStory(fullStory?: string | null): NewsCategory | null {
  if (!fullStory) return null;
  const match = fullStory.match(/<!--\s*cat:([^>\n]+?)\s*-->/i);
  if (!match?.[1]) return null;
  return normalizeNewsCategoryLabel(match[1]);
}

/**
 * Adds or updates `<!-- cat:... -->` inside `full_story`.
 */
export function embedCategoryInStory(fullStory: string | null | undefined, category: NewsCategory | string): string {
  const normalized = normalizeNewsCategoryLabel(category);
  const cleaned = (fullStory || '').replace(/\n?<!--\s*cat:[^>\n]*?-->/gi, '').trimEnd();
  if (!cleaned) return `<!-- cat:${normalized} -->`;
  return `${cleaned}\n\n<!-- cat:${normalized} -->`;
}

/**
 * Resolves the true category for display across Web, SuperAdmin, and Instagram:
 * prefers the explicit `<!-- cat:... -->` tag in `full_story` when present,
 * otherwise uses the DB `category` column.
 */
export function resolveEffectiveCategory(dbCategory?: string | null, fullStory?: string | null): NewsCategory {
  const fromStory = extractCategoryFromStory(fullStory);
  if (fromStory) return fromStory;
  return normalizeNewsCategoryLabel(dbCategory);
}

export function isCategoryCheckConstraintError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === '23514' ||
    /community_events_category_check/i.test(err.message || '')
  );
}

const POLICE_SIGNALS = [
  '/policiales/',
  'secuestraron un auto',
  'secuestraron un vehiculo',
  'incautan un vehiculo',
  'picadas clandestinas',
  'picadas ilegales',
  'brutal ataque',
  'ataco en patota',
  'ataque en patota',
  'violencia en patota',
  'ataque armado',
  'herido de bala',
  'arma de fuego',
  'baleada',
  'baleado',
  'balearon',
  'homicidio',
  'asesinato',
  'femicidio',
  'inseguridad',
  'delincuentes',
  'roban ',
  'robo ',
  'asalto',
  'asaltaron',
  'detenido',
  'detuvieron',
  'aprehendido',
  'allanamiento',
  'narcotrafico',
  'droga',
  'pipas de drogas',
  'rastrillajes',
  'paradero de',
  'sustraida',
  'bebe presuntamente sustraida',
  'prision preventiva',
  'condena',
  'caso trigatti',
];

const INTERNATIONAL_SIGNALS = [
  'estrecho de ormuz',
  'fuego amigo',
  'misiles',
  'cumbre del g20',
  'territorio polaco',
  'altos mandos militares',
  'complejo nuclear',
];

const WEATHER_SIGNALS = [
  'alerta meteorologica',
  'servicio meteorologico',
  'alerta amarilla',
  'alerta naranja',
  'alerta roja',
  'tormentas fuertes',
  'tormentas severas',
  'tormentas',
  'temporal ',
  'volo el techo',
  'fuertes rafagas',
  'clima da un respiro',
  'jornada inestable',
  'pronostico',
  'granizo',
  'repunte del rio',
  'repunte del parana',
  'rio parana volvera a subir',
  'nivel de alerta',
  'nivel de evacuacion',
  'crecida del parana',
  'bajante',
  'inundacion',
];

const POLITICS_SIGNALS = [
  '/politica/',
  'peronismo',
  'partido justicialista',
  'estrategia electoral',
  'hoja de ruta electoral',
  'elecciones',
  'elecciones 2027',
  'libertad avanza',
  'cruce politico',
  'legislatura',
  'sesiones extraordinarias',
  'extraordinarias',
  'camara de diputados',
  'senadores',
  'congreso partidario',
  'asuncion presidencial',
  'cumbre del g20',
  'gobierno nacional',
  'javier milei',
  'axel kicillof',
  'patricia bullrich',
  'diego santilli',
  'lula da silva',
  'serguei lavrov',
  'acto oficial',
  'proyecto de ley',
  'ley de ',
  'reforma del banco central',
];

const ECONOMY_SIGNALS = [
  '/economia/',
  'escenario economico',
  'sector minero',
  'industria y la construccion',
  'indec',
  'presupuesto',
  'oferta presupuestaria',
  'pobreza de la uca',
  'acuerdo comercial',
  'mercosur y la union europea',
  'tension bancaria',
  'commerzbank',
  'unicredit',
  'semiconductores',
  'sk hynix',
  'etanol',
  'industria cafetera',
  'inflacion',
  'dolar',
  'paritaria',
  'salario',
  'inversion millonaria',
  'exportacion',
  'importa ',
  'bancos ',
  'fintech',
];

const SPORTS_SIGNALS = [
  '/deportes/',
  'final por el ascenso',
  'juventud unida',
  'torneo regional',
  'torneo federal',
  'copa argentina',
  'superliga',
  'liga profesional',
  'primera nacional',
  'maraton',
  'boxeo',
  'alcides sagarra',
  'seleccion argentina',
  'futbol profesional',
  'entrenador',
  'director tecnico',
  'estadio',
  'goleada',
  'campeonato',
  'clasico santafesino',
  'clasico rosarino',
  'colon de santa fe',
  'union de santa fe',
  'newell',
  'rosario central',
  'patronato',
  'atletico rafaela',
  'final del reducido',
  'tristan suarez',
  'deportivo moron',
  'empatar ante',
  'empate y obligacion',
];

const GASTRONOMY_SIGNALS = [
  'gastronom',
  'bodega',
  'enoturismo',
  'cerveza artesanal',
  'plato tipico',
  'receta',
  'sopa crema',
  'guiso de',
  'pizza casera',
  'restaurante',
  'cocina regional',
  'degustacion',
  'asado',
  'quesos artesanales',
];

const FESTIVAL_SIGNALS = [
  'festival ',
  'fiesta nacional',
  'fiesta provincial',
  'fiesta de la',
  'recital',
  'concierto',
  'carnaval',
  'escenario mayor',
  'cartelera artistica',
];

const TOURISM_SIGNALS = [
  '/turismo/',
  'termas de',
  'complejo termal',
  'fin de semana largo',
  'temporada de verano',
  'ocupacion hotelera',
  'balneario',
  'costanera',
  'sendero turistico',
  'destino turistico',
  'escapada',
];

const CULTURE_SIGNALS = [
  'fundacion ',
  'museo',
  'teatro ',
  'orquesta',
  'muestra de arte',
  'exposicion',
  'feria del libro',
  'patrimonio historico',
  'centro cultural',
  'obra teatral',
  'cine independiente',
  'roger waters',
];

const SOCIETY_SIGNALS = [
  '/sociedad/',
  '/informaciongeneral/',
  'normativa de transporte',
  'perdida de equipaje',
  'aeropuertos',
  'paros en',
  'universidades',
  'consejo interuniversitario',
  'rectores',
  'frenar un desalojo',
  'desalojo',
  'violencia de genero',
  'hospital ',
  'salud publica',
  'transporte publico',
  'boleto urbano',
  'jubilados',
  'corte suprema',
];

function hasAny(haystack: string, needles: string[]): boolean {
  return needles.some((needle) => haystack.includes(needle));
}

export interface ClassifyNewsInput {
  title: string;
  excerpt?: string;
  content?: string;
  sourceUrl?: string;
  aiCategory?: string | null;
  isReuters?: boolean;
}

/**
 * Classifies a news article accurately into `NewsCategory`, combining explicit
 * source URL hints, high-precision domain keywords, and the AI category suggestion.
 * Prevents police/crime, weather, or politics stories from being mislabeled as Cultura or Deportes.
 */
export function classifyNewsCategory(input: ClassifyNewsInput): NewsCategory {
  const urlNorm = normalizeText(input.sourceUrl || '');
  const titleNorm = normalizeText(input.title || '');
  const excerptNorm = normalizeText(input.excerpt || '');
  const combined = `${urlNorm} ${titleNorm} ${excerptNorm}`;

  // 1. High-priority domain & URL checks (override confused AI tags)
  if (hasAny(combined, POLICE_SIGNALS)) return 'Policiales';
  if (input.isReuters && hasAny(combined, INTERNATIONAL_SIGNALS)) return 'Internacional';
  if (hasAny(combined, WEATHER_SIGNALS)) return 'Clima';
  if (hasAny(combined, POLITICS_SIGNALS)) return 'Política';
  if (hasAny(combined, ECONOMY_SIGNALS)) return 'Economía';
  if (hasAny(combined, SPORTS_SIGNALS)) return 'Deportes';
  if (hasAny(combined, SOCIETY_SIGNALS)) return 'Sociedad';
  if (hasAny(combined, GASTRONOMY_SIGNALS)) return 'Gastronomía';
  if (hasAny(combined, FESTIVAL_SIGNALS)) return 'Festival';
  if (hasAny(combined, TOURISM_SIGNALS)) return 'Turismo';
  if (hasAny(combined, CULTURE_SIGNALS)) return 'Cultura';

  // 2. Fallback to AI suggestion when valid and not blatantly mismatched
  const aiNorm = normalizeText(input.aiCategory || '');
  if (aiNorm) {
    const mappedAi = normalizeNewsCategoryLabel(input.aiCategory);
    if (mappedAi !== 'Actualidad') {
      return mappedAi;
    }
  }

  // 3. Final safe fallback
  return input.isReuters ? 'Internacional' : 'Actualidad';
}
