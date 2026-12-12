/**
 * Idempotent repair script for existing news categories in Supabase `community_events`.
 * Reclassifies automated news articles accurately (e.g. Policiales, Política, Economía,
 * Clima, Sociedad, Deportes, Cultura, Turismo, Gastronomía, Festival, Emprendedores,
 * Internacional, Actualidad) using source URL + title + excerpt + Gemini confirmation,
 * embeds `<!-- cat:... -->` in `full_story` (so both Web & Instagram resolve the true
 * category immediately even before `20261212_expand_news_categories.sql` is executed),
 * and updates `category` when permitted by the DB constraint.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnv() {
  const candidates = ['.env.local', '.env'];
  const env = {};
  for (const fname of candidates) {
    const p = path.resolve(process.cwd(), fname);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^([^#=]+)=(.*)$/);
      if (m) {
        const key = m[1].trim();
        if (!(key in env)) {
          env[key] = m[2].trim().replace(/^['"]|['"]$/g, '');
        }
      }
    }
  }
  return env;
}

function normalizeText(value) {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeCategory(raw) {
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
  return 'Actualidad';
}

function toLegacyDbCategory(cat) {
  if (['Festival', 'Gastronomía', 'Cultura', 'Deportes', 'Turismo', 'Emprendedores'].includes(cat)) return cat;
  if (cat === 'Economía') return 'Emprendedores';
  if (cat === 'Clima') return 'Turismo';
  return 'Cultura';
}

function embedCategoryInStory(fullStory, category) {
  const cleaned = (fullStory || '').replace(/\n?<!--\s*cat:[^>\n]*?-->/gi, '').trimEnd();
  if (!cleaned) return `<!-- cat:${category} -->`;
  return `${cleaned}\n\n<!-- cat:${category} -->`;
}

const POLICE_SIGNALS = [
  '/policiales/', 'secuestraron un auto', 'secuestraron un vehiculo', 'incautan un vehiculo',
  'picadas clandestinas', 'picadas ilegales', 'brutal ataque', 'ataco en patota', 'ataque en patota',
  'violencia en patota', 'ataque armado', 'herido de bala', 'arma de fuego', 'baleada', 'baleado',
  'balearon', 'homicidio', 'asesinato', 'femicidio', 'inseguridad', 'delincuentes', 'roban ',
  'robo ', 'asalto', 'asaltaron', 'detenido', 'detuvieron', 'aprehendido', 'allanamiento',
  'narcotrafico', 'droga', 'pipas de drogas', 'rastrillajes', 'paradero de', 'sustraida',
  'bebe presuntamente sustraida', 'prision preventiva', 'condena', 'caso trigatti',
];

const INTERNATIONAL_SIGNALS = [
  'estrecho de ormuz', 'fuego amigo', 'misiles', 'cumbre del g20', 'territorio polaco',
  'altos mandos militares', 'complejo nuclear',
];

const WEATHER_SIGNALS = [
  'alerta meteorologica', 'servicio meteorologico', 'alerta amarilla', 'alerta naranja',
  'alerta roja', 'tormentas fuertes', 'tormentas severas', 'tormentas', 'temporal ',
  'volo el techo', 'fuertes rafagas', 'clima da un respiro', 'jornada inestable', 'pronostico',
  'granizo', 'repunte del rio', 'repunte del parana', 'rio parana volvera a subir',
  'nivel de alerta', 'nivel de evacuacion', 'crecida del parana', 'bajante', 'inundacion',
];

const POLITICS_SIGNALS = [
  '/politica/', 'peronismo', 'partido justicialista', 'estrategia electoral', 'hoja de ruta electoral',
  'elecciones', 'libertad avanza', 'cruce politico', 'legislatura', 'sesiones extraordinarias',
  'extraordinarias', 'camara de diputados', 'senadores', 'congreso partidario', 'asuncion presidencial',
  'gobierno nacional', 'javier milei', 'axel kicillof', 'patricia bullrich', 'diego santilli',
  'lula da silva', 'serguei lavrov', 'acto oficial', 'proyecto de ley', 'reforma del banco central',
];

const ECONOMY_SIGNALS = [
  '/economia/', 'escenario economico', 'sector minero', 'industria y la construccion', 'indec',
  'presupuesto', 'oferta presupuestaria', 'pobreza de la uca', 'acuerdo comercial',
  'mercosur y la union europea', 'tension bancaria', 'commerzbank', 'unicredit',
  'semiconductores', 'sk hynix', 'etanol', 'industria cafetera', 'inflacion', 'dolar',
  'paritaria', 'salario', 'inversion millonaria', 'exportacion', 'importa ',
];

const SPORTS_SIGNALS = [
  '/deportes/', 'final por el ascenso', 'juventud unida', 'torneo regional', 'torneo federal',
  'copa argentina', 'superliga', 'liga profesional', 'primera nacional', 'maraton', 'boxeo',
  'alcides sagarra', 'seleccion argentina', 'futbol profesional', 'entrenador', 'director tecnico',
  'estadio', 'goleada', 'campeonato', 'clasico santafesino', 'clasico rosarino',
];

const SOCIETY_SIGNALS = [
  '/sociedad/', '/informaciongeneral/', 'normativa de transporte', 'perdida de equipaje',
  'aeropuertos', 'paros en', 'universidades', 'consejo interuniversitario', 'rectores',
  'frenar un desalojo', 'desalojo', 'violencia de genero', 'hospital ', 'salud publica',
  'transporte publico', 'boleto urbano', 'jubilados', 'corte suprema',
];

const CULTURE_SIGNALS = [
  'fundacion ', 'museo', 'teatro ', 'orquesta', 'muestra de arte', 'exposicion',
  'feria del libro', 'patrimonio historico', 'centro cultural', 'obra teatral', 'cine independiente',
  'roger waters',
];

const hasAny = (hay, needles) => needles.some((n) => hay.includes(n));

function deterministicClassify(row, sourceUrl, isReuters) {
  const combined = `${normalizeText(sourceUrl)} ${normalizeText(row.title)} ${normalizeText(row.excerpt)}`;
  if (hasAny(combined, POLICE_SIGNALS)) return 'Policiales';
  if (isReuters && hasAny(combined, INTERNATIONAL_SIGNALS)) return 'Internacional';
  if (hasAny(combined, WEATHER_SIGNALS)) return 'Clima';
  if (hasAny(combined, POLITICS_SIGNALS)) return 'Política';
  if (hasAny(combined, ECONOMY_SIGNALS)) return 'Economía';
  if (hasAny(combined, SPORTS_SIGNALS)) return 'Deportes';
  if (hasAny(combined, SOCIETY_SIGNALS)) return 'Sociedad';
  if (hasAny(combined, CULTURE_SIGNALS)) return 'Cultura';
  return null;
}

async function classifyWithGemini(row, sourceUrl, isReuters, apiKey) {
  if (!apiKey) return isReuters ? 'Internacional' : 'Actualidad';
  const prompt = `Clasificá esta noticia periodística en EXACTAMENTE UNA de estas categorías:
Policiales, Política, Economía, Sociedad, Clima, Deportes, Turismo, Gastronomía, Cultura, Festival, Emprendedores, Internacional, Actualidad.

Reglas:
- Policiales: delitos, robos, ataques, picadas clandestinas, secuestro de autos, búsquedas, homicidios, operativos policiales.
- Clima: tormentas, alertas meteorológicas, crecida/bajante del río.
- Política: elecciones, gobierno, partidos, legislatura, funcionarios.
- Economía: precios, bancos, empresas, comercio, presupuestos, industria.
- Sociedad: educación, universidades, salud, transporte, reclamos vecinales, justicia civil.
- Deportes: únicamente deportes competitivos, partidos, atletas, torneos.
- Cultura: únicamente arte, museos, música, teatro, libros, fundaciones culturales.

Título: ${row.title}
Bajada: ${row.excerpt || ''}
URL de referencia: ${sourceUrl || 'N/A'}

Respondé SOLO con el nombre exacto de la categoría (una palabra).`;

  for (const model of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1 },
          }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const raw = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        return normalizeCategory(raw);
      }
    } catch {}
  }
  return isReuters ? 'Internacional' : 'Actualidad';
}

async function main() {
  const env = loadEnv();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const geminiKey = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY;

  if (!supabaseUrl || !serviceKey) {
    console.error('Missing Supabase env vars');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: rows, error } = await supabase
    .from('community_events')
    .select('id, date, title, excerpt, category, city_name, full_story, ig_status, ig_card_url')
    .order('created_at', { ascending: false })
    .limit(250);

  if (error) throw error;

  let updated = 0;
  const igCardsToRefresh = [];

  for (const row of rows || []) {
    const portalMatch = (row.full_story || '').match(/<!--\s*portal:([a-z0-9_-]+)\s+url:([^\s]+)\s*-->/i);
    if (!portalMatch) continue; // Only reclassify scraped news articles

    const portalId = portalMatch[1].toLowerCase();
    const sourceUrl = portalMatch[2];
    const isReuters = portalId === 'reuters' || (row.city_name || '').toLowerCase().includes('reuters');

    let targetCat = deterministicClassify(row, sourceUrl, isReuters);
    if (!targetCat) {
      targetCat = await classifyWithGemini(row, sourceUrl, isReuters, geminiKey);
    }

    const existingCatMatch = (row.full_story || '').match(/<!--\s*cat:([^>\n]+?)\s*-->/i);
    const currentEffective = existingCatMatch?.[1]?.trim() || row.category;

    if (currentEffective === targetCat && existingCatMatch) {
      continue;
    }

    const newFullStory = embedCategoryInStory(row.full_story, targetCat);
    let upd = await supabase
      .from('community_events')
      .update({ category: targetCat, full_story: newFullStory })
      .eq('id', row.id);

    if (upd.error && (upd.error.code === '23514' || /community_events_category_check/i.test(upd.error.message || ''))) {
      upd = await supabase
        .from('community_events')
        .update({ category: toLegacyDbCategory(targetCat), full_story: newFullStory })
        .eq('id', row.id);
    }

    if (upd.error) {
      console.warn(`[FAIL] ${row.id}: ${upd.error.message}`);
      continue;
    }

    updated++;
    console.log(`[UPDATED] [${row.date}] ${row.id.slice(0, 8)}: ${currentEffective} -> ${targetCat} | ${row.title}`);
    if (row.ig_status === 'PUBLISHED' || row.ig_card_url) {
      igCardsToRefresh.push({ id: row.id, date: row.date, title: row.title, category: targetCat, isReuters });
    }
  }

  console.log(`\nSummary: updated=${updated}, igCardsToRefresh=${igCardsToRefresh.length}`);
  if (igCardsToRefresh.length > 0) {
    console.log('IG_REFRESH_JSON=' + JSON.stringify(igCardsToRefresh));
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
