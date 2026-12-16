import { NextRequest, NextResponse } from 'next/server';
import type {
  MarineForecastResult,
  TideExtremum,
  TideForecastSummary,
  TidePoint,
  TideState,
  VisibilityEstimate,
  VisibilityFactor,
  VisibilityGrade,
  WaveComponent,
} from '@/types/marine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 250;
const FETCH_TIMEOUT_MS = 12_000;

interface CacheEntry {
  expiresAt: number;
  data: MarineForecastResult;
}

const forecastCache = new Map<string, CacheEntry>();

const COMPASS_16 = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
] as const;

function degToCompass(deg: number | null | undefined): string | null {
  if (deg === null || deg === undefined || !Number.isFinite(deg)) return null;
  const normalized = ((deg % 360) + 360) % 360;
  return COMPASS_16[Math.round(normalized / 22.5) % 16];
}

function finiteOrNull(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return v;
}

function round1(v: number | null): number | null {
  return v === null ? null : Math.round(v * 10) / 10;
}

function round2(v: number | null): number | null {
  return v === null ? null : Math.round(v * 100) / 100;
}

interface OpenMeteoMarineResponse {
  latitude: number;
  longitude: number;
  timezone?: string;
  current_units?: Record<string, string>;
  current?: {
    time: string;
    wave_height?: number | null;
    wave_direction?: number | null;
    wave_period?: number | null;
    swell_wave_height?: number | null;
    swell_wave_direction?: number | null;
    swell_wave_period?: number | null;
    secondary_swell_wave_height?: number | null;
    secondary_swell_wave_direction?: number | null;
    secondary_swell_wave_period?: number | null;
    ocean_current_velocity?: number | null;
    ocean_current_direction?: number | null;
    sea_level_height_msl?: number | null;
    sea_surface_temperature?: number | null;
  };
  hourly?: {
    time: string[];
    wave_height?: Array<number | null>;
    wave_direction?: Array<number | null>;
    wave_period?: Array<number | null>;
    swell_wave_height?: Array<number | null>;
    swell_wave_direction?: Array<number | null>;
    swell_wave_period?: Array<number | null>;
    secondary_swell_wave_height?: Array<number | null>;
    secondary_swell_wave_direction?: Array<number | null>;
    secondary_swell_wave_period?: Array<number | null>;
    ocean_current_velocity?: Array<number | null>;
    ocean_current_direction?: Array<number | null>;
    sea_level_height_msl?: Array<number | null>;
    sea_surface_temperature?: Array<number | null>;
  };
  error?: boolean;
  reason?: string;
}

interface OpenMeteoWeatherResponse {
  latitude: number;
  longitude: number;
  timezone?: string;
  current?: {
    time: string;
    wind_speed_10m?: number | null;
    wind_gusts_10m?: number | null;
    wind_direction_10m?: number | null;
    precipitation?: number | null;
  };
  hourly?: {
    time: string[];
    wind_speed_10m?: Array<number | null>;
    wind_gusts_10m?: Array<number | null>;
    wind_direction_10m?: Array<number | null>;
    precipitation?: Array<number | null>;
  };
  daily?: {
    time: string[];
    precipitation_sum?: Array<number | null>;
  };
  error?: boolean;
  reason?: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'SpearChart/1.0' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Finds the hourly index closest to (and <=) the current timestamp string (YYYY-MM-DDTHH:MM).
 */
function findCurrentHourIndex(hourlyTimes: string[], currentTimeStr?: string): number {
  if (hourlyTimes.length === 0) return 0;
  if (!currentTimeStr) return Math.floor(hourlyTimes.length / 2);

  const hourPrefix = currentTimeStr.slice(0, 13); // "YYYY-MM-DDTHH"
  const exact = hourlyTimes.findIndex((t) => t.startsWith(hourPrefix));
  if (exact !== -1) return exact;

  // Fallback: last hourly timestamp <= currentTimeStr (ISO strings compare lexicographically in same timezone)
  let best = 0;
  for (let i = 0; i < hourlyTimes.length; i++) {
    if (hourlyTimes[i] <= currentTimeStr) best = i;
  }
  return best;
}

/**
 * Adds a fractional hour offset to an Open-Meteo local ISO timestamp ("YYYY-MM-DDTHH:MM").
 */
function addMinutesToLocalIso(isoLocal: string, deltaMinutes: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(isoLocal);
  if (!match) return isoLocal;
  const [, y, mo, d, h, mi] = match;
  const utcMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  const shifted = new Date(utcMs + Math.round(deltaMinutes) * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/**
 * Extracts local high/low tide extrema (with parabolic sub-hour refinement),
 * current tide state (Incoming / Outgoing / Slack), and 48h sparkline points.
 */
function analyzeTideSeries(
  hourlyTimes: string[],
  hourlySeaLevel: Array<number | null>,
  nowIdx: number,
  currentSeaLevel: number | null
): TideForecastSummary {
  const safeNow = Math.max(0, Math.min(hourlyTimes.length - 1, nowIdx));
  const startSpark = safeNow;
  const endSpark = Math.min(hourlyTimes.length, safeNow + 49);

  const sparkline: TidePoint[] = [];
  for (let i = startSpark; i < endSpark; i++) {
    const val = finiteOrNull(hourlySeaLevel[i]);
    if (val !== null) {
      sparkline.push({
        time: hourlyTimes[i],
        heightM: Math.round(val * 100) / 100,
      });
    }
  }

  // Scan slightly before now (-6h) through +48h to locate previous & upcoming extrema
  const scanStart = Math.max(1, safeNow - 8);
  const scanEnd = Math.min(hourlyTimes.length - 2, safeNow + 52);

  interface RawExtremum extends TideExtremum {
    idxFloat: number;
  }

  const allExtrema: RawExtremum[] = [];

  for (let i = scanStart; i <= scanEnd; i++) {
    const prev = finiteOrNull(hourlySeaLevel[i - 1]);
    const curr = finiteOrNull(hourlySeaLevel[i]);
    const next = finiteOrNull(hourlySeaLevel[i + 1]);
    if (prev === null || curr === null || next === null) continue;

    const isPeak = curr >= prev && curr > next;
    const isTrough = curr <= prev && curr < next;
    if (!isPeak && !isTrough) continue;

    // Require minimum 3-hour spacing between same-type or noisy extrema
    const last = allExtrema[allExtrema.length - 1];
    if (last && i - last.idxFloat < 3) {
      if (isPeak && last.type === 'high' && curr > last.heightM) {
        allExtrema.pop();
      } else if (isTrough && last.type === 'low' && curr < last.heightM) {
        allExtrema.pop();
      } else {
        continue;
      }
    }

    // Parabolic vertex refinement for ~5-minute time precision
    const denom = prev - 2 * curr + next;
    let deltaHours = 0;
    let refinedHeight = curr;
    if (Math.abs(denom) > 1e-6) {
      deltaHours = Math.max(-0.5, Math.min(0.5, (0.5 * (prev - next)) / denom));
      refinedHeight = curr - 0.25 * (prev - next) * deltaHours;
    }

    allExtrema.push({
      type: isPeak ? 'high' : 'low',
      time: addMinutesToLocalIso(hourlyTimes[i], deltaHours * 60),
      heightM: Math.round(refinedHeight * 100) / 100,
      idxFloat: i + deltaHours,
    });
  }

  const upcoming = allExtrema.filter((e) => e.idxFloat >= safeNow - 0.1);
  const previous = [...allExtrema].reverse().find((e) => e.idxFloat < safeNow - 0.1);
  const nextOne = upcoming[0];

  // Determine current tide slope & phase progress
  const hPrev = finiteOrNull(hourlySeaLevel[Math.max(0, safeNow - 1)]);
  const hCurr = currentSeaLevel ?? finiteOrNull(hourlySeaLevel[safeNow]);
  const hNext = finiteOrNull(hourlySeaLevel[Math.min(hourlySeaLevel.length - 1, safeNow + 1)]);

  let slopePerHour = 0;
  if (hPrev !== null && hNext !== null) {
    slopePerHour = (hNext - hPrev) / 2;
  } else if (hCurr !== null && hNext !== null) {
    slopePerHour = hNext - hCurr;
  }

  let phaseProgress = 0.5;
  if (previous && nextOne && nextOne.idxFloat > previous.idxFloat) {
    phaseProgress = Math.max(
      0,
      Math.min(1, (safeNow - previous.idxFloat) / (nextOne.idxFloat - previous.idxFloat))
    );
  }

  const nearExtremum =
    (nextOne && nextOne.idxFloat - safeNow <= 0.55) ||
    (previous && safeNow - previous.idxFloat <= 0.55);

  let state: TideState;
  let stateLabel: string;
  if (Math.abs(slopePerHour) < 0.025 || nearExtremum) {
    state = 'slack';
    const isHighSlack =
      (nextOne && nextOne.idxFloat - safeNow <= 0.55 && nextOne.type === 'high') ||
      (previous && safeNow - previous.idxFloat <= 0.55 && previous.type === 'high');
    stateLabel = isHighSlack ? '高平潮 Slack High' : '平潮 Slack';
  } else if (slopePerHour > 0) {
    state = 'incoming';
    stateLabel = '涨潮 Incoming';
  } else {
    state = 'outgoing';
    stateLabel = '退潮 Outgoing';
  }

  const heights = sparkline.map((p) => p.heightM);
  const minHeightM = heights.length > 0 ? Math.min(...heights) : -0.6;
  const maxHeightM = heights.length > 0 ? Math.max(...heights) : 0.6;

  return {
    state,
    stateLabel,
    currentHeightM: round2(hCurr),
    phaseProgress: Math.round(phaseProgress * 100) / 100,
    nextExtrema: upcoming.slice(0, 4).map(({ type, time, heightM }) => ({
      type,
      time,
      heightM,
    })),
    sparkline,
    minHeightM,
    maxHeightM,
  };
}

/**
 * Rule-based underwater visibility estimator tailored to the Australian East Coast (NSW).
 * Cloud-independent: combines 72h rainfall runoff (35%), 48h swell resuspension (35%),
 * current tide phase (15%), and offshore/onshore wind regime (15%).
 */
function computeVisibilityEstimate(params: {
  rain72hMm: number;
  maxWave48hM: number | null;
  peakSwellPeriod48hS: number | null;
  tide: TideForecastSummary;
  windSpeedKn: number | null;
  windDirectionDeg: number | null;
}): VisibilityEstimate {
  const { rain72hMm, maxWave48hM, peakSwellPeriod48hS, tide, windSpeedKn, windDirectionDeg } =
    params;

  // 1. Past 72h Rainfall (35%)
  const rainRounded = Math.round(rain72hMm * 10) / 10;
  let rainScore: number;
  let rainReason: string;
  let rainImpact: VisibilityFactor['impact'];
  if (rainRounded < 1.5) {
    rainScore = 98;
    rainReason = `近72h基本无雨 (${rainRounded}mm) · 无径流浑浊`;
    rainImpact = 'positive';
  } else if (rainRounded < 6) {
    rainScore = 82;
    rainReason = `近72h微量降雨 (${rainRounded}mm) · 影响轻微`;
    rainImpact = 'neutral';
  } else if (rainRounded < 18) {
    rainScore = 58;
    rainReason = `近72h轻中降雨 (${rainRounded}mm) · 河口轻度变浑`;
    rainImpact = 'negative';
  } else if (rainRounded < 40) {
    rainScore = 32;
    rainReason = `近72h较大降雨 (${rainRounded}mm) · 河口径流浑浊`;
    rainImpact = 'negative';
  } else {
    rainScore = 10;
    rainReason = `近72h强降雨 (${rainRounded}mm) · 严重泥沙径流`;
    rainImpact = 'negative';
  }

  // 2. Past 48h Max Wave Height & Swell Period (35%)
  const waveVal = maxWave48hM ?? 1.0;
  const periodVal = peakSwellPeriod48hS ?? 8.0;
  let waveScore: number;
  if (waveVal <= 0.8) waveScore = 96;
  else if (waveVal <= 1.2) waveScore = 82;
  else if (waveVal <= 1.7) waveScore = 64;
  else if (waveVal <= 2.4) waveScore = 40;
  else waveScore = 18;

  // Long-period groundswell penetrates deeper to the seabed and lifts fine sand
  if (waveVal >= 1.2 && periodVal >= 12) {
    waveScore = Math.max(8, waveScore - 16);
  } else if (waveVal >= 1.4 && periodVal >= 10) {
    waveScore = Math.max(10, waveScore - 8);
  }

  let waveReason: string;
  let waveImpact: VisibilityFactor['impact'];
  if (waveScore >= 78) {
    waveReason = `近48h浪涌温和 (${waveVal.toFixed(1)}m / ${periodVal.toFixed(0)}s) · 少翻沙`;
    waveImpact = 'positive';
  } else if (waveScore >= 55) {
    waveReason = `近48h中等涌浪 (${waveVal.toFixed(1)}m / ${periodVal.toFixed(0)}s) · 近岸微搅沙`;
    waveImpact = 'neutral';
  } else {
    waveReason = `近48h大涌翻沙 (${waveVal.toFixed(1)}m / ${periodVal.toFixed(0)}s) · 能见度下降`;
    waveImpact = 'negative';
  }

  // 3. Current Tide Phase (15%)
  let tideScore: number;
  let tideReason: string;
  let tideImpact: VisibilityFactor['impact'];
  if (tide.state === 'incoming' && tide.phaseProgress >= 0.4) {
    tideScore = 94;
    tideReason = '涨潮中后段 · 外海清水推入';
    tideImpact = 'positive';
  } else if (tide.state === 'slack' && tide.stateLabel.includes('高')) {
    tideScore = 88;
    tideReason = '高平潮窗口 · 清水稳态';
    tideImpact = 'positive';
  } else if (tide.state === 'incoming') {
    tideScore = 68;
    tideReason = '初涨潮 · 外海清水逐步替换';
    tideImpact = 'neutral';
  } else if (tide.state === 'slack') {
    tideScore = 52;
    tideReason = '低平潮 · 近岸回水略浑';
    tideImpact = 'neutral';
  } else if (tide.phaseProgress < 0.4) {
    tideScore = 44;
    tideReason = '初退潮 · 湾内水体开始外排';
    tideImpact = 'negative';
  } else {
    tideScore = 22;
    tideReason = '退潮中后段 · 内湾/河口浑水外泄';
    tideImpact = 'negative';
  }

  // 4. Current Wind Direction & Speed — Australian East Coast orientation (15%)
  // Offshore = West sector (225°–315°), Onshore = East sector (45°–135°)
  const windKn = windSpeedKn ?? 8;
  const windDeg = windDirectionDeg !== null ? ((windDirectionDeg % 360) + 360) % 360 : null;
  const windCompass = degToCompass(windDeg) ?? '—';

  let windScore: number;
  let windReason: string;
  let windImpact: VisibilityFactor['impact'];

  if (windKn < 5.5) {
    windScore = 86;
    windReason = `海面微风 (${windCompass} ${windKn.toFixed(0)}kt) · 表面平静`;
    windImpact = 'positive';
  } else if (windDeg !== null && windDeg >= 225 && windDeg <= 315) {
    if (windKn <= 16) {
      windScore = 95;
      windReason = `偏西离岸风 (${windCompass} ${windKn.toFixed(0)}kt) · 压浪利清水`;
      windImpact = 'positive';
    } else {
      windScore = 70;
      windReason = `较强离岸风 (${windCompass} ${windKn.toFixed(0)}kt) · 表层起流`;
      windImpact = 'neutral';
    }
  } else if (windDeg !== null && windDeg >= 45 && windDeg <= 135) {
    if (windKn <= 12) {
      windScore = 44;
      windReason = `偏东向岸风 (${windCompass} ${windKn.toFixed(0)}kt) · 轻度起碎浪`;
      windImpact = 'negative';
    } else {
      windScore = 16;
      windReason = `强偏东向岸风 (${windCompass} ${windKn.toFixed(0)}kt) · 卷浪混浊`;
      windImpact = 'negative';
    }
  } else {
    if (windKn <= 14) {
      windScore = 62;
      windReason = `顺岸风 (${windCompass} ${windKn.toFixed(0)}kt) · 影响中性`;
      windImpact = 'neutral';
    } else {
      windScore = 36;
      windReason = `较强顺岸风 (${windCompass} ${windKn.toFixed(0)}kt) · 涌浪偏乱`;
      windImpact = 'negative';
    }
  }

  const totalScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(rainScore * 0.35 + waveScore * 0.35 + tideScore * 0.15 + windScore * 0.15)
    )
  );

  let grade: VisibilityGrade;
  let rangeMeters: string;
  let summary: string;

  if (totalScore >= 82) {
    grade = '清澈';
    rangeMeters = '12–20m+';
    summary = '水体通透条件极佳，适合深水岩礁与远射观察';
  } else if (totalScore >= 65) {
    grade = '良好';
    rangeMeters = '8–14m';
    summary = '能见度较好，主流岩礁与断崖边缘视野清晰';
  } else if (totalScore >= 48) {
    grade = '中等';
    rangeMeters = '5–9m';
    summary = '局部存在微悬沙或潮水浑带，建议优选外突岬角或深水侧';
  } else if (totalScore >= 30) {
    grade = '较差';
    rangeMeters = '2–5m';
    summary = '受涌浪翻沙、降雨径流或向岸风影响明显，近岸偏浑';
  } else {
    grade = '极差';
    rangeMeters = '< 3m';
    summary = '水体浑浊风险高，不建议在河口及浅滩区下水';
  }

  const factors: VisibilityFactor[] = [
    {
      id: 'rain72h',
      label: '72h 降雨',
      weightPct: 35,
      score: rainScore,
      valueText: `${rainRounded} mm`,
      reasonTag: rainReason,
      impact: rainImpact,
    },
    {
      id: 'wave48h',
      label: '48h 浪涌',
      weightPct: 35,
      score: waveScore,
      valueText: `${waveVal.toFixed(1)}m / ${periodVal.toFixed(0)}s`,
      reasonTag: waveReason,
      impact: waveImpact,
    },
    {
      id: 'tidePhase',
      label: '潮汐相位',
      weightPct: 15,
      score: tideScore,
      valueText: tide.stateLabel.split(' ')[0],
      reasonTag: tideReason,
      impact: tideImpact,
    },
    {
      id: 'wind',
      label: '风向风速',
      weightPct: 15,
      score: windScore,
      valueText: `${windCompass} ${windKn.toFixed(0)}kt`,
      reasonTag: windReason,
      impact: windImpact,
    },
  ];

  return {
    score: totalScore,
    grade,
    rangeMeters,
    summary,
    factors,
  };
}

function buildWaveComponent(
  h: unknown,
  p: unknown,
  d: unknown
): WaveComponent {
  const heightM = round2(finiteOrNull(h));
  const periodS = round1(finiteOrNull(p));
  const directionDeg = finiteOrNull(d);
  return {
    heightM,
    periodS,
    directionDeg: directionDeg !== null ? Math.round(directionDeg) : null,
    directionCompass: degToCompass(directionDeg),
  };
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const lat = Number.parseFloat(sp.get('lat') ?? '');
  const lng = Number.parseFloat(sp.get('lng') ?? '');

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return NextResponse.json(
      { error: 'Invalid or missing "lat" / "lng" query parameters' },
      { status: 400 }
    );
  }

  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = forecastCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(
      { ...cached.data, cached: true },
      {
        headers: {
          'Cache-Control': 'public, max-age=600, s-maxage=600, stale-while-revalidate=1200',
        },
      }
    );
  }

  const marineFields = [
    'wave_height',
    'wave_direction',
    'wave_period',
    'swell_wave_height',
    'swell_wave_direction',
    'swell_wave_period',
    'secondary_swell_wave_height',
    'secondary_swell_wave_direction',
    'secondary_swell_wave_period',
    'ocean_current_velocity',
    'ocean_current_direction',
    'sea_level_height_msl',
    'sea_surface_temperature',
  ].join(',');

  const weatherFields = [
    'wind_speed_10m',
    'wind_gusts_10m',
    'wind_direction_10m',
    'precipitation',
  ].join(',');

  const marineParams = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    cell_selection: 'sea',
    past_days: '2',
    forecast_days: '3',
    timezone: 'auto',
    current: marineFields,
    hourly: marineFields,
  });

  const weatherParams = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    past_days: '3',
    forecast_days: '3',
    wind_speed_unit: 'kn',
    timezone: 'auto',
    current: weatherFields,
    hourly: weatherFields,
    daily: 'precipitation_sum',
  });

  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?${marineParams.toString()}`;
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?${weatherParams.toString()}`;

  try {
    const [marine, weather] = await Promise.all([
      fetchJson<OpenMeteoMarineResponse>(marineUrl),
      fetchJson<OpenMeteoWeatherResponse>(weatherUrl),
    ]);

    if (marine.error) {
      throw new Error(marine.reason || 'Open-Meteo Marine API error');
    }
    if (weather.error) {
      throw new Error(weather.reason || 'Open-Meteo Weather API error');
    }

    const marineTimes = marine.hourly?.time ?? [];
    const marineNowIdx = findCurrentHourIndex(marineTimes, marine.current?.time);

    const weatherTimes = weather.hourly?.time ?? [];
    const weatherNowIdx = findCurrentHourIndex(weatherTimes, weather.current?.time);

    // 1) Past 72h rainfall sum (from hourly precipitation over [weatherNowIdx - 72 .. weatherNowIdx])
    const hourlyPrecip = weather.hourly?.precipitation ?? [];
    let rainPast72hMm = 0;
    let rainSamples = 0;
    const rainStart = Math.max(0, weatherNowIdx - 72);
    for (let i = rainStart; i <= weatherNowIdx && i < hourlyPrecip.length; i++) {
      const p = finiteOrNull(hourlyPrecip[i]);
      if (p !== null) {
        rainPast72hMm += Math.max(0, p);
        rainSamples += 1;
      }
    }
    if (rainSamples === 0 && weather.daily?.precipitation_sum) {
      // Fallback to first 3 daily sums (past 3 days)
      for (const v of weather.daily.precipitation_sum.slice(0, 3)) {
        const p = finiteOrNull(v);
        if (p !== null) rainPast72hMm += Math.max(0, p);
      }
    }
    rainPast72hMm = Math.round(rainPast72hMm * 10) / 10;

    // 2) Past 48h max wave height & corresponding/peak swell period
    const hourlyWaves = marine.hourly?.wave_height ?? [];
    const hourlySwellPeriods = marine.hourly?.swell_wave_period ?? [];
    const hourlyWavePeriods = marine.hourly?.wave_period ?? [];
    const waveStart = Math.max(0, marineNowIdx - 48);
    let maxWavePast48hM: number | null = null;
    let peakSwellPeriodPast48hS: number | null = null;

    for (let i = waveStart; i <= marineNowIdx && i < hourlyWaves.length; i++) {
      const wh = finiteOrNull(hourlyWaves[i]);
      const spVal = finiteOrNull(hourlySwellPeriods[i]) ?? finiteOrNull(hourlyWavePeriods[i]);
      if (wh !== null && (maxWavePast48hM === null || wh > maxWavePast48hM)) {
        maxWavePast48hM = wh;
        if (spVal !== null) {
          peakSwellPeriodPast48hS = spVal;
        }
      }
      if (
        spVal !== null &&
        wh !== null &&
        wh >= 0.8 &&
        (peakSwellPeriodPast48hS === null || spVal > peakSwellPeriodPast48hS)
      ) {
        peakSwellPeriodPast48hS = spVal;
      }
    }
    maxWavePast48hM = round2(maxWavePast48hM);
    peakSwellPeriodPast48hS = round1(peakSwellPeriodPast48hS);

    // 3) Unit conversions for current wind & ocean current
    const windSpeedKn = round1(finiteOrNull(weather.current?.wind_speed_10m));
    const windGustsKn = round1(finiteOrNull(weather.current?.wind_gusts_10m));
    const windSpeedKmh = windSpeedKn !== null ? round1(windSpeedKn * 1.852) : null;
    const windGustsKmh = windGustsKn !== null ? round1(windGustsKn * 1.852) : null;
    const windDirectionDeg = finiteOrNull(weather.current?.wind_direction_10m);

    // Open-Meteo Marine returns ocean_current_velocity in km/h by default; inspect current_units safely
    const rawCurrentVel = finiteOrNull(marine.current?.ocean_current_velocity);
    const currentVelUnit = (marine.current_units?.ocean_current_velocity ?? 'km/h').toLowerCase();
    let currentVelocityMs: number | null = null;
    let currentVelocityKn: number | null = null;
    if (rawCurrentVel !== null) {
      if (currentVelUnit.includes('m/s')) {
        currentVelocityMs = round2(rawCurrentVel);
        currentVelocityKn = round2(rawCurrentVel * 1.94384);
      } else if (currentVelUnit.includes('kn')) {
        currentVelocityKn = round2(rawCurrentVel);
        currentVelocityMs = round2(rawCurrentVel * 0.514444);
      } else {
        // km/h
        currentVelocityMs = round2(rawCurrentVel / 3.6);
        currentVelocityKn = round2(rawCurrentVel / 1.852);
      }
    }
    const currentDirectionDeg = finiteOrNull(marine.current?.ocean_current_direction);

    // 4) Tide analysis (48h sparkline + peak/trough schedule)
    const tide = analyzeTideSeries(
      marineTimes,
      marine.hourly?.sea_level_height_msl ?? [],
      marineNowIdx,
      finiteOrNull(marine.current?.sea_level_height_msl)
    );

    // 5) Underwater visibility rule engine
    const visibilityEstimate = computeVisibilityEstimate({
      rain72hMm: rainPast72hMm,
      maxWave48hM: maxWavePast48hM,
      peakSwellPeriod48hS: peakSwellPeriodPast48hS,
      tide,
      windSpeedKn,
      windDirectionDeg,
    });

    const result: MarineForecastResult = {
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5)),
      timezone: marine.timezone || weather.timezone || 'Australia/Sydney',
      updatedAt: new Date().toISOString(),
      current: {
        time: marine.current?.time || weather.current?.time || new Date().toISOString(),
        windSpeedKn,
        windSpeedKmh,
        windGustsKn,
        windGustsKmh,
        windDirectionDeg: windDirectionDeg !== null ? Math.round(windDirectionDeg) : null,
        windDirectionCompass: degToCompass(windDirectionDeg),
        precipitationMm: round1(finiteOrNull(weather.current?.precipitation)),
        wave: buildWaveComponent(
          marine.current?.wave_height,
          marine.current?.wave_period,
          marine.current?.wave_direction
        ),
        primarySwell: buildWaveComponent(
          marine.current?.swell_wave_height,
          marine.current?.swell_wave_period,
          marine.current?.swell_wave_direction
        ),
        secondarySwell: buildWaveComponent(
          marine.current?.secondary_swell_wave_height,
          marine.current?.secondary_swell_wave_period,
          marine.current?.secondary_swell_wave_direction
        ),
        currentVelocityKn,
        currentVelocityMs,
        currentDirectionDeg:
          currentDirectionDeg !== null ? Math.round(currentDirectionDeg) : null,
        currentDirectionCompass: degToCompass(currentDirectionDeg),
        seaSurfaceTempC: round1(finiteOrNull(marine.current?.sea_surface_temperature)),
        seaLevelMslM: round2(finiteOrNull(marine.current?.sea_level_height_msl)),
      },
      history: {
        rainPast72hMm,
        maxWavePast48hM,
        peakSwellPeriodPast48hS,
      },
      tide,
      visibilityEstimate,
    };

    // Maintain bounded cache size
    if (forecastCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = forecastCache.keys().next().value;
      if (oldestKey) forecastCache.delete(oldestKey);
    }
    forecastCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: result,
    });

    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'public, max-age=600, s-maxage=600, stale-while-revalidate=1200',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch marine forecast';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
