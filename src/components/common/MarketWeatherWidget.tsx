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
  // 3. PRIMARY TWO-CARD COMPACT SINGLE-ROW DASHBOARD (variant === 'banner')
  // =========================================================================
  const SHORT_DOLAR_LABELS: Record<string, string> = {
    blue: 'Blue',
    oficial: 'Oficial',
    bolsa: 'MEP',
    contadoconliqui: 'CCL',
    cripto: 'Cripto',
    mayorista: 'Mayorista',
    tarjeta: 'Tarjeta',
  };

  const weatherTitle = weather
    ? `${weather.cityName}: ${weather.temperature}°C (${weather.conditionText}), Humedad ${weather.humidity}%, Viento ${weather.windSpeed} km/h` +
      (weather.forecast.length > 0
        ? ` | Próx: ${weather.forecast
            .map((d) => `${d.dayLabel} ${d.tempMax}°/${d.tempMin}°`)
            .join(' · ')}`
        : '')
    : 'Clima Regional';

  return (
    <div className={`w-full grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch ${className}`}>
      {/* =================================================================== */}
      {/* CARD 1: DÓLAR HOY — 7 TIPOS EN UNA SOLA LÍNEA                       */}
      {/* =================================================================== */}
      <section
        aria-label="Cotización del Dólar Hoy"
        className="lg:col-span-9 bg-white rounded-2xl border border-slate-200/90 shadow-xs px-3.5 py-2.5 flex flex-col justify-between gap-2 min-w-0"
      >
        {/* Compact single-line header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-5 h-5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <DollarSign className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
            <h3 className="text-xs font-black text-slate-900 tracking-tight whitespace-nowrap">
              Dólar Hoy
            </h3>
            <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-wider shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              En vivo
            </span>
            {dolar?.brechaPercent !== null && dolar?.brechaPercent !== undefined && (
              <span className="hidden sm:inline-flex items-center gap-1 bg-slate-100 text-slate-700 text-[10px] font-bold px-2 py-0.5 rounded-md tabular-nums shrink-0">
                <TrendingUp className="w-3 h-3 text-emerald-600" />
                Brecha {dolar.brechaPercent >= 0 ? '+' : ''}
                {dolar.brechaPercent.toFixed(1).replace('.', ',')}%
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {dolar && (
              <span className="text-[10px] font-bold text-slate-500 tabular-nums whitespace-nowrap">
                Act. {dolar.updatedAtLabel}
              </span>
            )}
            <button
              type="button"
              onClick={handleRefreshDolar}
              disabled={refreshingDolar}
              aria-label="Actualizar cotizaciones del dólar"
              title="Actualizar cotizaciones"
              className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-500 hover:text-[#0047BA] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${refreshingDolar ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Single horizontal row of all 7 dollar rates */}
        {loadingDolar && !dolar ? (
          <div className="flex lg:grid lg:grid-cols-7 gap-1.5 overflow-x-auto scrollbar-none">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-[54px] min-w-[104px] lg:min-w-0 shrink-0 rounded-xl bg-slate-100 animate-pulse"
              />
            ))}
          </div>
        ) : !dolar ? (
          <div className="flex items-center justify-between gap-2 py-2 px-1">
            <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-slate-400 shrink-0" />
              No pudimos obtener las cotizaciones.
            </span>
            <button
              type="button"
              onClick={handleRefreshDolar}
              className="inline-flex items-center gap-1 bg-[#0047BA] hover:bg-[#002878] text-white text-[11px] font-black px-3 py-1 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Reintentar</span>
            </button>
          </div>
        ) : (
          <div className="flex lg:grid lg:grid-cols-7 gap-1.5 overflow-x-auto scrollbar-none">
            {dolar.rates.map((rate) => {
              const isBlue = rate.casa === 'blue';
              const shortLabel = SHORT_DOLAR_LABELS[rate.casa] || rate.label;
              return (
                <div
                  key={rate.casa}
                  title={`${rate.label} (${rate.sublabel}) — Compra: ${formatArs(rate.compra)} | Venta: ${formatArs(rate.venta)}`}
                  className={`min-w-[104px] lg:min-w-0 shrink-0 rounded-xl px-2 xl:px-2.5 py-1.5 border flex flex-col justify-between transition-all ${
                    isBlue
                      ? 'bg-emerald-50/90 border-emerald-200/90'
                      : 'bg-slate-50/85 hover:bg-white border-slate-200/80 hover:border-[#0047BA]/35'
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${rate.accentDotClass}`} />
                    <span
                      className={`text-[10px] font-black uppercase tracking-wide truncate ${
                        isBlue ? 'text-emerald-800' : 'text-slate-600'
                      }`}
                    >
                      {shortLabel}
                    </span>
                  </div>

                  <div className="mt-0.5">
                    <span
                      className={`text-xs xl:text-sm font-black tabular-nums leading-tight whitespace-nowrap block ${
                        isBlue ? 'text-emerald-950' : 'text-slate-900'
                      }`}
                    >
                      {formatArs(rate.venta)}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 tabular-nums leading-tight whitespace-nowrap block">
                      C: {formatArs(rate.compra)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* =================================================================== */}
      {/* CARD 2: CLIMA COMPACTO EN UNA SOLA FILA                             */}
      {/* =================================================================== */}
      <section
        aria-label="Clima y Pronóstico Regional"
        title={weatherTitle}
        className="lg:col-span-3 bg-gradient-to-br from-[#002878] via-[#0047BA] to-[#0086A8] text-white rounded-2xl border border-[#0047BA]/30 shadow-xs px-3.5 py-2.5 flex flex-col justify-between gap-2 relative overflow-hidden min-w-0"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-8 -right-8 w-28 h-28 rounded-full bg-cyan-300/20 blur-xl"
        />

        {/* Compact header: city tabs + today max/min */}
        <div className="relative z-10 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <div
              role="tablist"
              aria-label="Seleccionar ciudad del clima"
              className="flex items-center gap-0.5 bg-slate-950/25 p-0.5 rounded-lg border border-white/10"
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
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black transition-all cursor-pointer whitespace-nowrap ${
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

          {weather && (
            <span className="text-[10px] font-bold text-cyan-200 tabular-nums whitespace-nowrap shrink-0">
              {weather.tempMaxToday}°/{weather.tempMinToday}°
            </span>
          )}
        </div>

        {/* Compact weather body */}
        {loadingWeather && !weather ? (
          <div className="relative z-10 flex items-center justify-between gap-2 h-[54px]">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-white/15 animate-pulse" />
              <div className="space-y-1">
                <div className="h-5 w-12 rounded bg-white/15 animate-pulse" />
                <div className="h-3 w-16 rounded bg-white/15 animate-pulse" />
              </div>
            </div>
            <div className="h-10 w-16 rounded-lg bg-white/12 animate-pulse" />
          </div>
        ) : !weather ? (
          <div className="relative z-10 flex items-center justify-between gap-2 h-[54px]">
            <span className="text-[11px] font-bold text-white/90">Clima no disponible</span>
            <button
              type="button"
              onClick={handleRetryWeather}
              className="inline-flex items-center gap-1 bg-white text-[#0047BA] text-[10px] font-black px-2.5 py-1 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Reintentar</span>
            </button>
          </div>
        ) : (
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                <WeatherConditionIcon
                  code={weather.weatherCode}
                  isDay={weather.isDay}
                  className="w-5 h-5"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl xl:text-[26px] font-black leading-none tracking-tight tabular-nums">
                    {weather.temperature}°
                  </span>
                  <span className="text-[10px] font-semibold text-cyan-200/90 tabular-nums whitespace-nowrap">
                    ST {weather.apparentTemperature}°
                  </span>
                </div>
                <span className="text-[10px] font-bold text-cyan-100 block truncate max-w-[110px]">
                  {weather.conditionText}
                </span>
              </div>
            </div>

            {/* Compact vertical metrics column */}
            <div className="flex flex-col items-end justify-center gap-0.5 text-[10px] font-bold text-cyan-100 tabular-nums shrink-0 leading-tight">
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Droplets className="w-2.5 h-2.5 text-cyan-200 shrink-0" />
                {weather.humidity}%
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Wind className="w-2.5 h-2.5 text-cyan-200 shrink-0" />
                {weather.windSpeed} km/h
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <CloudRain className="w-2.5 h-2.5 text-cyan-200 shrink-0" />
                {weather.rainProbToday}%
              </span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
