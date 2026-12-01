'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  DollarSign,
  MapPin,
  RefreshCw,
  Droplets,
  Wind,
  CloudRain,
  Sun,
  Moon,
  CloudSun,
  Cloud,
  CloudFog,
  CloudDrizzle,
  CloudLightning,
  TrendingUp,
  AlertCircle,
} from 'lucide-react';

export interface DolarRate {
  casa: string;
  label: string;
  sublabel: string;
  compra: number;
  venta: number;
  fechaActualizacion?: string;
  accentDotClass: string;
}

export interface DolarSnapshot {
  rates: DolarRate[];
  updatedAtLabel: string;
  brechaPercent: number | null;
}

export interface DailyForecastItem {
  date: string;
  dayLabel: string;
  weatherCode: number;
  tempMax: number;
  tempMin: number;
  rainProb: number;
}

export interface WeatherSnapshot {
  cityId: WeatherCityId;
  cityName: string;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  windSpeed: number;
  rainProbToday: number;
  tempMaxToday: number;
  tempMinToday: number;
  isDay: boolean;
  weatherCode: number;
  conditionText: string;
  forecast: DailyForecastItem[];
}

export type WeatherCityId = 'santa-fe' | 'rosario' | 'parana';

interface CityConfig {
  id: WeatherCityId;
  shortLabel: string;
  fullName: string;
  lat: number;
  lon: number;
}

const WEATHER_CITIES: CityConfig[] = [
  { id: 'santa-fe', shortLabel: 'Santa Fe', fullName: 'Santa Fe Capital', lat: -31.6333, lon: -60.7 },
  { id: 'rosario', shortLabel: 'Rosario', fullName: 'Rosario', lat: -32.9468, lon: -60.6393 },
  { id: 'parana', shortLabel: 'Paraná', fullName: 'Paraná', lat: -31.732, lon: -60.5238 },
];

const DOLAR_ORDER: Array<{
  casa: string;
  label: string;
  sublabel: string;
  accentDotClass: string;
}> = [
  { casa: 'blue', label: 'Dólar Blue', sublabel: 'Informal', accentDotClass: 'bg-emerald-500' },
  { casa: 'oficial', label: 'Dólar Oficial', sublabel: 'Banco Nación', accentDotClass: 'bg-sky-500' },
  { casa: 'bolsa', label: 'Dólar MEP', sublabel: 'Bolsa', accentDotClass: 'bg-indigo-500' },
  { casa: 'contadoconliqui', label: 'Dólar CCL', sublabel: 'Contado c/ Liq.', accentDotClass: 'bg-violet-500' },
  { casa: 'cripto', label: 'Dólar Cripto', sublabel: 'USDT / 24hs', accentDotClass: 'bg-amber-500' },
  { casa: 'mayorista', label: 'Mayorista', sublabel: 'MULC', accentDotClass: 'bg-cyan-500' },
  { casa: 'tarjeta', label: 'Dólar Tarjeta', sublabel: 'Turista', accentDotClass: 'bg-rose-500' },
];

const DOLAR_TTL_MS = 5 * 60 * 1000;
const WEATHER_TTL_MS = 10 * 60 * 1000;

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

let dolarCache: CacheEntry<DolarSnapshot> | null = null;
let dolarInflight: Promise<DolarSnapshot | null> | null = null;
const dolarListeners = new Set<(data: DolarSnapshot | null) => void>();

const weatherCache = new Map<WeatherCityId, CacheEntry<WeatherSnapshot>>();
const weatherInflight = new Map<WeatherCityId, Promise<WeatherSnapshot | null>>();
const weatherListeners = new Set<(cityId: WeatherCityId, data: WeatherSnapshot | null) => void>();

function formatArs(value: number): string {
  if (!Number.isFinite(value)) return '-';
  const isInt = Math.abs(value - Math.round(value)) < 0.005;
  return '$' + value.toLocaleString('es-AR', {
    minimumFractionDigits: isInt ? 0 : 2,
    maximumFractionDigits: isInt ? 0 : 2,
  });
}

function formatArgentinaTime(isoList: Array<string | undefined>): string {
  const validTimestamps = isoList
    .filter((v): v is string => Boolean(v))
    .map((v) => Date.parse(v))
    .filter((t) => Number.isFinite(t));

  if (validTimestamps.length === 0) {
    return new Intl.DateTimeFormat('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'America/Argentina/Buenos_Aires',
    }).format(new Date()) + ' hs';
  }

  const latest = new Date(Math.max(...validTimestamps));
  return (
    new Intl.DateTimeFormat('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'America/Argentina/Buenos_Aires',
    }).format(latest) + ' hs'
  );
}

function getWeatherConditionText(code: number, isDay = true): string {
  if (code === 0) return isDay ? 'Despejado' : 'Noche despejada';
  if (code === 1) return 'Mayormente despejado';
  if (code === 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if (code >= 45 && code <= 48) return 'Neblina';
  if (code >= 51 && code <= 55) return 'Llovizna';
  if (code >= 56 && code <= 57) return 'Llovizna helada';
  if (code >= 61 && code <= 65) return 'Lluvia';
  if (code >= 66 && code <= 67) return 'Lluvia helada';
  if (code >= 71 && code <= 77) return 'Nieve';
  if (code >= 80 && code <= 82) return 'Chaparrones';
  if (code >= 95) return 'Tormenta eléctrica';
  return 'Agradable';
}

function WeatherConditionIcon({
  code,
  isDay = true,
  className = 'w-6 h-6',
}: {
  code: number;
  isDay?: boolean;
  className?: string;
}) {
  if (code === 0) {
    return isDay ? (
      <Sun className={`${className} text-amber-300`} />
    ) : (
      <Moon className={`${className} text-cyan-200`} />
    );
  }
  if (code === 1 || code === 2) {
    return <CloudSun className={`${className} text-amber-200`} />;
  }
  if (code === 3) {
    return <Cloud className={`${className} text-slate-100`} />;
  }
  if (code >= 45 && code <= 48) {
    return <CloudFog className={`${className} text-slate-200`} />;
  }
  if (code >= 51 && code <= 57) {
    return <CloudDrizzle className={`${className} text-cyan-200`} />;
  }
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain className={`${className} text-cyan-300`} />;
  }
  if (code >= 95) {
    return <CloudLightning className={`${className} text-amber-300`} />;
  }
  return <CloudSun className={`${className} text-amber-200`} />;
}

function getForecastDayLabel(isoDate: string, offsetIndex: number): string {
  if (offsetIndex === 1) return 'Mañana';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const label = new Intl.DateTimeFormat('es-AR', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(dt);
  return label.replace('.', '').replace(/^\w/, (c) => c.toUpperCase());
}

async function fetchDolarSnapshot(force = false): Promise<DolarSnapshot | null> {
  if (!force && dolarCache && Date.now() - dolarCache.fetchedAt < DOLAR_TTL_MS) {
    return dolarCache.data;
  }
  if (!force && dolarInflight) {
    return dolarInflight;
  }

  const run = (async (): Promise<DolarSnapshot | null> => {
    try {
      const res = await fetch('https://dolarapi.com/v1/dolares', {
        cache: force ? 'no-store' : 'default',
      });
      if (!res.ok) return null;
      const raw = (await res.json()) as Array<{
        casa?: string;
        compra?: number | null;
        venta?: number | null;
        fechaActualizacion?: string;
      }>;
      if (!Array.isArray(raw)) return null;

      const byCasa = new Map(raw.map((item) => [(item.casa || '').toLowerCase(), item]));
      const rates: DolarRate[] = [];

      for (const spec of DOLAR_ORDER) {
        const hit = byCasa.get(spec.casa);
        if (!hit || typeof hit.venta !== 'number') continue;
        rates.push({
          casa: spec.casa,
          label: spec.label,
          sublabel: spec.sublabel,
          compra: typeof hit.compra === 'number' ? hit.compra : hit.venta,
          venta: hit.venta,
          fechaActualizacion: hit.fechaActualizacion,
          accentDotClass: spec.accentDotClass,
        });
      }

      if (rates.length === 0) return null;

      const blue = rates.find((r) => r.casa === 'blue');
      const oficial = rates.find((r) => r.casa === 'oficial');
      const brechaPercent =
        blue && oficial && oficial.venta > 0
          ? ((blue.venta - oficial.venta) / oficial.venta) * 100
          : null;

      const snapshot: DolarSnapshot = {
        rates,
        updatedAtLabel: formatArgentinaTime(rates.map((r) => r.fechaActualizacion)),
        brechaPercent,
      };

      dolarCache = { data: snapshot, fetchedAt: Date.now() };
      dolarListeners.forEach((cb) => cb(snapshot));
      return snapshot;
    } catch (err) {
      console.warn('Error fetching dolarapi:', err);
      return null;
    } finally {
      dolarInflight = null;
    }
  })();

  dolarInflight = run;
  return run;
}

async function fetchWeatherSnapshot(
  cityId: WeatherCityId,
  force = false
): Promise<WeatherSnapshot | null> {
  const existing = weatherCache.get(cityId);
  if (!force && existing && Date.now() - existing.fetchedAt < WEATHER_TTL_MS) {
    return existing.data;
  }
  const inflight = weatherInflight.get(cityId);
  if (!force && inflight) {
    return inflight;
  }

  const city = WEATHER_CITIES.find((c) => c.id === cityId) || WEATHER_CITIES[0];

  const run = (async (): Promise<WeatherSnapshot | null> => {
    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
        `&timezone=America%2FArgentina%2FCordoba&forecast_days=4`;

      const res = await fetch(url, { cache: force ? 'no-store' : 'default' });
      if (!res.ok) return null;
      const json = await res.json();
      const cur = json?.current;
      const daily = json?.daily;
      if (!cur) return null;

      const isDay = cur.is_day !== 0;
      const forecast: DailyForecastItem[] = [];
      if (Array.isArray(daily?.time)) {
        for (let i = 1; i <= 3 && i < daily.time.length; i++) {
          forecast.push({
            date: daily.time[i],
            dayLabel: getForecastDayLabel(daily.time[i], i),
            weatherCode: Number(daily.weather_code?.[i] ?? 1),
            tempMax: Math.round(Number(daily.temperature_2m_max?.[i] ?? cur.temperature_2m)),
            tempMin: Math.round(Number(daily.temperature_2m_min?.[i] ?? cur.temperature_2m)),
            rainProb: Math.round(Number(daily.precipitation_probability_max?.[i] ?? 0)),
          });
        }
      }

      const snapshot: WeatherSnapshot = {
        cityId: city.id,
        cityName: city.fullName,
        temperature: Math.round(Number(cur.temperature_2m)),
        apparentTemperature: Math.round(Number(cur.apparent_temperature ?? cur.temperature_2m)),
        humidity: Math.round(Number(cur.relative_humidity_2m ?? 0)),
        windSpeed: Math.round(Number(cur.wind_speed_10m ?? 0)),
        rainProbToday: Math.round(Number(daily?.precipitation_probability_max?.[0] ?? 0)),
        tempMaxToday: Math.round(Number(daily?.temperature_2m_max?.[0] ?? cur.temperature_2m)),
        tempMinToday: Math.round(Number(daily?.temperature_2m_min?.[0] ?? cur.temperature_2m)),
        isDay,
        weatherCode: Number(cur.weather_code ?? 1),
        conditionText: getWeatherConditionText(Number(cur.weather_code ?? 1), isDay),
        forecast,
      };

      weatherCache.set(city.id, { data: snapshot, fetchedAt: Date.now() });
      weatherListeners.forEach((cb) => cb(city.id, snapshot));
      return snapshot;
    } catch (err) {
      console.warn('Error fetching open-meteo:', err);
      return null;
    } finally {
      weatherInflight.delete(cityId);
    }
  })();

  weatherInflight.set(cityId, run);
  return run;
}

interface MarketWeatherWidgetProps {
  variant?: 'compact' | 'banner' | 'drawer';
  className?: string;
}

export function MarketWeatherWidget({
  variant = 'compact',
  className = '',
}: MarketWeatherWidgetProps) {
  const [selectedCity, setSelectedCity] = useState<WeatherCityId>('santa-fe');
  const [dolar, setDolar] = useState<DolarSnapshot | null>(() => dolarCache?.data || null);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(
    () => weatherCache.get('santa-fe')?.data || null
  );
  const [loadingDolar, setLoadingDolar] = useState<boolean>(() => !dolarCache?.data);
  const [loadingWeather, setLoadingWeather] = useState<boolean>(
    () => !weatherCache.get('santa-fe')?.data
  );
  const [refreshingDolar, setRefreshingDolar] = useState(false);

  useEffect(() => {
    const onDolar = (data: DolarSnapshot | null) => {
      if (data) setDolar(data);
    };
    const onWeather = (cityId: WeatherCityId, data: WeatherSnapshot | null) => {
      if (cityId === selectedCity && data) setWeather(data);
    };
    dolarListeners.add(onDolar);
    weatherListeners.add(onWeather);
    return () => {
      dolarListeners.delete(onDolar);
      weatherListeners.delete(onWeather);
    };
  }, [selectedCity]);

  useEffect(() => {
    let active = true;
    if (!dolarCache || Date.now() - dolarCache.fetchedAt >= DOLAR_TTL_MS) {
      setLoadingDolar(!dolarCache?.data);
      fetchDolarSnapshot(false).then((data) => {
        if (!active) return;
        if (data) setDolar(data);
        setLoadingDolar(false);
      });
    } else {
      setDolar(dolarCache.data);
      setLoadingDolar(false);
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const cached = weatherCache.get(selectedCity);
    if (!cached || Date.now() - cached.fetchedAt >= WEATHER_TTL_MS) {
      if (cached?.data) {
        setWeather(cached.data);
        setLoadingWeather(false);
      } else {
        setLoadingWeather(true);
      }
      fetchWeatherSnapshot(selectedCity, false).then((data) => {
        if (!active) return;
        if (data) setWeather(data);
        setLoadingWeather(false);
      });
    } else {
      setWeather(cached.data);
      setLoadingWeather(false);
    }
    return () => {
      active = false;
    };
  }, [selectedCity]);

  const handleRefreshDolar = useCallback(async () => {
    if (refreshingDolar) return;
    setRefreshingDolar(true);
    const data = await fetchDolarSnapshot(true);
    if (data) setDolar(data);
    setLoadingDolar(false);
    setRefreshingDolar(false);
  }, [refreshingDolar]);

  const handleRetryWeather = useCallback(async () => {
    setLoadingWeather(true);
    const data = await fetchWeatherSnapshot(selectedCity, true);
    if (data) setWeather(data);
    setLoadingWeather(false);
  }, [selectedCity]);

  const blueRate = dolar?.rates.find((r) => r.casa === 'blue');
  const oficialRate = dolar?.rates.find((r) => r.casa === 'oficial');
  const mepRate = dolar?.rates.find((r) => r.casa === 'bolsa');

  // =========================================================================
  // 1. COMPACT HEADER PILLS
  // =========================================================================
  if (variant === 'compact') {
    const tooltipDolar = blueRate
      ? `Dólar Blue: Venta ${formatArs(blueRate.venta)} · Oficial: ${
          oficialRate ? formatArs(oficialRate.venta) : '-'
        } · MEP: ${mepRate ? formatArs(mepRate.venta) : '-'}`
      : 'Cotización del Dólar hoy';

    const tooltipWeather = weather
      ? `${weather.cityName}: ${weather.temperature}°C (${weather.conditionText}), Humedad ${weather.humidity}%`
      : 'Clima en Santa Fe Capital';

    return (
      <div className={`flex items-center gap-1.5 sm:gap-2 select-none ${className}`}>
        <div
          className="flex items-center gap-1.5 bg-white/95 hover:bg-white text-slate-800 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl border border-slate-300/90 shadow-2xs transition-all"
          title={tooltipDolar}
        >
          <div className="w-5 h-5 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <DollarSign className="w-3.5 h-3.5 stroke-[2.5]" />
          </div>
          <div className="flex flex-col text-left leading-none">
            <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 hidden min-[400px]:block">
              DÓLAR BLUE
            </span>
            {loadingDolar && !blueRate ? (
              <span className="h-3.5 w-11 bg-slate-200 rounded animate-pulse mt-0.5" />
            ) : (
              <span className="text-xs font-black text-slate-900 tracking-tight tabular-nums">
                {blueRate ? formatArs(blueRate.venta) : '--'}
              </span>
            )}
          </div>
        </div>

        <div
          className="flex items-center gap-1.5 bg-white/95 hover:bg-white text-slate-800 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl border border-slate-300/90 shadow-2xs transition-all"
          title={tooltipWeather}
        >
          <div className="w-5 h-5 rounded-lg bg-[#0047BA] text-white flex items-center justify-center shrink-0">
            <WeatherConditionIcon
              code={weather?.weatherCode ?? 1}
              isDay={weather?.isDay ?? true}
              className="w-3.5 h-3.5"
            />
          </div>
          <div className="flex flex-col text-left leading-none">
            <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 hidden min-[400px]:block">
              SANTA FE
            </span>
            {loadingWeather && !weather ? (
              <span className="h-3.5 w-8 bg-slate-200 rounded animate-pulse mt-0.5" />
            ) : (
              <span className="text-xs font-black text-slate-900 tracking-tight tabular-nums">
                {weather ? `${weather.temperature}°C` : '--°C'}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. MOBILE DRAWER COMPACT STACKED CARDS
  // =========================================================================
  if (variant === 'drawer') {
    const drawerRates = [blueRate, oficialRate, mepRate].filter((r): r is DolarRate => Boolean(r));

    return (
      <div className={`space-y-2.5 ${className}`}>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
              Dólar Hoy
            </span>
            {dolar && (
              <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                {dolar.updatedAtLabel}
              </span>
            )}
          </div>
          {loadingDolar && drawerRates.length === 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-11 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {drawerRates.map((rate) => (
                <div
                  key={rate.casa}
                  className="bg-slate-50 border border-slate-200/80 rounded-xl px-2 py-1.5 text-center"
                >
                  <span className="block text-[10px] font-bold text-slate-500 truncate">
                    {rate.label.replace('Dólar ', '')}
                  </span>
                  <span className="block text-xs font-black text-slate-900 tabular-nums">
                    {formatArs(rate.venta)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-gradient-to-r from-[#002878] via-[#0047BA] to-[#0086A8] text-white rounded-2xl p-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <WeatherConditionIcon
                code={weather?.weatherCode ?? 1}
                isDay={weather?.isDay ?? true}
                className="w-5 h-5"
              />
            </div>
            <div>
              <span className="text-xs font-black flex items-center gap-1">
                <MapPin className="w-3 h-3 text-cyan-300" />
                {weather?.cityName || 'Santa Fe Capital'}
              </span>
              <span className="text-[11px] text-cyan-100/90 font-medium block">
                {weather ? `${weather.conditionText} · Hum ${weather.humidity}%` : 'Cargando clima...'}
              </span>
            </div>
          </div>
          <span className="text-xl font-black tabular-nums shrink-0">
            {weather ? `${weather.temperature}°C` : '--°'}
          </span>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. PRIMARY TWO-CARD DASHBOARD (variant === 'banner')
  // =========================================================================
  const secondaryRates = dolar?.rates.filter((r) => r.casa !== 'blue') || [];

  return (
    <div className={`w-full grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch ${className}`}>
      {/* =================================================================== */}
      {/* CARD 1: COTIZACIÓN DEL DÓLAR (TODOS LOS TIPOS)                     */}
      {/* =================================================================== */}
      <section
        aria-label="Cotización del Dólar Hoy"
        className="lg:col-span-8 bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col justify-between"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 flex items-center justify-center shrink-0">
              <DollarSign className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
                  Cotización del Dólar Hoy
                </h3>
                <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  En vivo
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500">
                Todas las cotizaciones oficiales, financieras y paralelas en Argentina
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {dolar && (
              <span className="text-[11px] font-bold text-slate-500 bg-slate-100/90 px-2.5 py-1 rounded-lg tabular-nums">
                Act. {dolar.updatedAtLabel}
              </span>
            )}
            <button
              type="button"
              onClick={handleRefreshDolar}
              disabled={refreshingDolar}
              aria-label="Actualizar cotizaciones del dólar"
              title="Actualizar cotizaciones"
              className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-600 hover:text-[#0047BA] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingDolar ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 flex-1 flex flex-col justify-center">
          {loadingDolar && !dolar ? (
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5">
              <div className="col-span-2 h-28 rounded-2xl bg-emerald-50/70 border border-emerald-100 animate-pulse" />
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : !dolar ? (
            <div className="py-8 text-center space-y-3">
              <AlertCircle className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs font-bold text-slate-600">
                No pudimos obtener las cotizaciones del dólar en este momento.
              </p>
              <button
                type="button"
                onClick={handleRefreshDolar}
                className="inline-flex items-center gap-1.5 bg-[#0047BA] hover:bg-[#002878] text-white text-xs font-black px-4 py-2 rounded-xl transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reintentar</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5">
              {/* Featured Tile: Dólar Blue (spans 2 cols -> 2 + 6 = 8 exact grid cells) */}
              {blueRate && (
                <div className="col-span-2 bg-gradient-to-br from-emerald-50 via-white to-teal-50/80 border border-emerald-200/90 rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between gap-3 shadow-2xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-500/15 shrink-0" />
                      <div>
                        <span className="text-sm font-black text-slate-900 block leading-tight">
                          {blueRate.label}
                        </span>
                        <span className="text-[11px] font-semibold text-emerald-700">
                          Referencia Informal
                        </span>
                      </div>
                    </div>

                    {dolar.brechaPercent !== null && (
                      <span className="inline-flex items-center gap-1 bg-white/90 border border-emerald-200 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded-lg tabular-nums shadow-2xs">
                        <TrendingUp className="w-3 h-3 text-emerald-600" />
                        Brecha {dolar.brechaPercent >= 0 ? '+' : ''}
                        {dolar.brechaPercent.toFixed(1).replace('.', ',')}%
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1 border-t border-emerald-200/60">
                    <div>
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
                        Compra
                      </span>
                      <span className="text-lg sm:text-xl font-extrabold text-slate-800 tabular-nums tracking-tight">
                        {formatArs(blueRate.compra)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 block">
                        Venta
                      </span>
                      <span className="text-xl sm:text-2xl font-black text-emerald-950 tabular-nums tracking-tight">
                        {formatArs(blueRate.venta)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Other 6 Dollar Types */}
              {secondaryRates.map((rate) => (
                <div
                  key={rate.casa}
                  className="bg-slate-50/85 hover:bg-white border border-slate-200/85 hover:border-[#0047BA]/35 rounded-2xl p-3 transition-all flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${rate.accentDotClass}`} />
                        <span className="text-xs font-black text-slate-900 truncate">
                          {rate.label}
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold text-slate-500 block pl-3.5 truncate">
                        {rate.sublabel}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1.5 pt-1.5 border-t border-slate-200/70">
                    <div className="min-w-0">
                      <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400 block">
                        Compra
                      </span>
                      <span className="text-[11px] sm:text-xs font-bold text-slate-600 tabular-nums whitespace-nowrap block">
                        {formatArs(rate.compra)}
                      </span>
                    </div>
                    <div className="min-w-0 sm:text-right">
                      <span className="text-[9px] font-extrabold uppercase tracking-wider text-[#0047BA] block">
                        Venta
                      </span>
                      <span className="text-[13px] sm:text-sm font-black text-slate-900 tabular-nums whitespace-nowrap block">
                        {formatArs(rate.venta)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-2.5 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>Valores en pesos argentinos (ARS)</span>
          <span className="font-bold text-slate-600">Fuente: DolarApi</span>
        </div>
      </section>

      {/* =================================================================== */}
      {/* CARD 2: CLIMA & PRONÓSTICO REGIONAL                                 */}
      {/* =================================================================== */}
      <section
        aria-label="Clima y Pronóstico Regional"
        className="lg:col-span-4 bg-gradient-to-br from-[#002878] via-[#0047BA] to-[#0086A8] text-white rounded-3xl border border-[#0047BA]/30 shadow-sm overflow-hidden flex flex-col justify-between p-4 sm:p-5 relative"
      >
        {/* Subtle decorative glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full bg-cyan-300/20 blur-2xl"
        />

        {/* Header + City Switcher */}
        <div className="relative z-10 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="w-4 h-4 text-cyan-300 shrink-0" />
            <h3 className="text-sm font-black text-white truncate">
              {weather?.cityName ||
                WEATHER_CITIES.find((c) => c.id === selectedCity)?.fullName ||
                'Santa Fe Capital'}
            </h3>
          </div>

          <div
            role="tablist"
            aria-label="Seleccionar ciudad del clima"
            className="flex items-center gap-1 bg-slate-950/25 p-0.5 rounded-xl border border-white/10"
          >
            {WEATHER_CITIES.map((city) => {
              const active = selectedCity === city.id;
              return (
                <button
                  key={city.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCity(city.id)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer ${
                    active
                      ? 'bg-white text-[#0047BA] shadow-2xs'
                      : 'text-white/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {city.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Weather Main Hero & Metrics */}
        {loadingWeather && !weather ? (
          <div className="relative z-10 py-6 space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-white/15 animate-pulse" />
              <div className="space-y-2 flex-1">
                <div className="h-9 w-24 rounded-lg bg-white/15 animate-pulse" />
                <div className="h-3.5 w-36 rounded bg-white/15 animate-pulse" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 rounded-xl bg-white/12 animate-pulse" />
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-16 rounded-xl bg-white/12 animate-pulse" />
              ))}
            </div>
          </div>
        ) : !weather ? (
          <div className="relative z-10 py-8 text-center space-y-3">
            <AlertCircle className="w-7 h-7 text-cyan-200 mx-auto" />
            <p className="text-xs font-bold text-white/90">
              No pudimos cargar el clima en este momento.
            </p>
            <button
              type="button"
              onClick={handleRetryWeather}
              className="inline-flex items-center gap-1.5 bg-white text-[#0047BA] text-xs font-black px-4 py-2 rounded-xl cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reintentar</span>
            </button>
          </div>
        ) : (
          <>
            {/* Center Hero */}
            <div className="relative z-10 flex items-center justify-between gap-3 py-4">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-2xl bg-white/15 border border-white/20 backdrop-blur-xs flex items-center justify-center shrink-0 shadow-xs">
                  <WeatherConditionIcon
                    code={weather.weatherCode}
                    isDay={weather.isDay}
                    className="w-8 h-8"
                  />
                </div>
                <div>
                  <div className="text-4xl sm:text-5xl font-black tracking-tight leading-none tabular-nums">
                    {weather.temperature}°
                  </div>
                  <p className="text-xs font-bold text-cyan-100 mt-1">
                    {weather.conditionText}
                  </p>
                </div>
              </div>

              <div className="text-right space-y-0.5 shrink-0">
                <span className="text-[11px] font-semibold text-white/80 block tabular-nums">
                  Sensación {weather.apparentTemperature}°
                </span>
                <span className="text-xs font-black text-cyan-200 block tabular-nums">
                  Máx {weather.tempMaxToday}° · Mín {weather.tempMinToday}°
                </span>
              </div>
            </div>

            {/* Metrics Strip */}
            <div className="relative z-10 grid grid-cols-3 gap-2">
              <div className="bg-white/12 border border-white/15 rounded-xl px-2.5 py-2 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-cyan-100/85 flex items-center gap-1">
                  <Droplets className="w-3 h-3 text-cyan-200 shrink-0" />
                  Humedad
                </span>
                <span className="text-xs sm:text-sm font-black text-white tabular-nums mt-0.5">
                  {weather.humidity}%
                </span>
              </div>

              <div className="bg-white/12 border border-white/15 rounded-xl px-2.5 py-2 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-cyan-100/85 flex items-center gap-1">
                  <Wind className="w-3 h-3 text-cyan-200 shrink-0" />
                  Viento
                </span>
                <span className="text-xs sm:text-sm font-black text-white tabular-nums mt-0.5">
                  {weather.windSpeed} km/h
                </span>
              </div>

              <div className="bg-white/12 border border-white/15 rounded-xl px-2.5 py-2 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-cyan-100/85 flex items-center gap-1">
                  <CloudRain className="w-3 h-3 text-cyan-200 shrink-0" />
                  Lluvia
                </span>
                <span className="text-xs sm:text-sm font-black text-white tabular-nums mt-0.5">
                  {weather.rainProbToday}%
                </span>
              </div>
            </div>

            {/* 3-Day Forecast Strip */}
            {weather.forecast.length > 0 && (
              <div className="relative z-10 border-t border-white/15 pt-3 mt-3 grid grid-cols-3 gap-2">
                {weather.forecast.map((day) => (
                  <div
                    key={day.date}
                    className="bg-slate-950/20 border border-white/10 rounded-xl px-2 py-2 flex flex-col items-center text-center gap-1"
                  >
                    <span className="text-[10px] font-black uppercase tracking-wider text-cyan-100">
                      {day.dayLabel}
                    </span>
                    <WeatherConditionIcon code={day.weatherCode} isDay className="w-4 h-4" />
                    <span className="text-[11px] font-black text-white tabular-nums">
                      {day.tempMax}°{' '}
                      <span className="font-semibold text-white/70">/ {day.tempMin}°</span>
                    </span>
                    {day.rainProb >= 10 && (
                      <span className="text-[9px] font-bold text-cyan-200 tabular-nums">
                        {day.rainProb}% ll.
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
