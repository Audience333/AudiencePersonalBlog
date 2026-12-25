// 天气来自 Open-Meteo（主）与 wttr.in（回退）；进程内缓存 15 分钟，失败时返回上次结果
import { getThemeConfig } from "./theme-config.js";

const TTL = 15 * 60 * 1000;
let cache = { data: null, at: 0, key: "" };

function weatherConfig() {
  const widgets = getThemeConfig().widgets;
  return { city: widgets.weather_city, lat: widgets.weather_lat, lon: widgets.weather_lon };
}

export function clearWeatherCache() {
  cache = { data: null, at: 0, key: "" };
}

const GROUPS = {
  0: ["clear", "晴"], 1: ["partly", "晴间多云"], 2: ["partly", "多云"], 3: ["cloudy", "阴"],
  45: ["fog", "雾"], 48: ["fog", "雾凇"],
  51: ["rain", "小毛毛雨"], 53: ["rain", "毛毛雨"], 55: ["rain", "大毛毛雨"],
  56: ["rain", "冻毛毛雨"], 57: ["rain", "强冻毛毛雨"], 61: ["rain", "小雨"], 63: ["rain", "中雨"], 65: ["rain", "大雨"],
  66: ["rain", "冻雨"], 67: ["rain", "强冻雨"], 71: ["snow", "小雪"], 73: ["snow", "中雪"], 75: ["snow", "大雪"],
  77: ["snow", "雪粒"], 80: ["rain", "阵雨"], 81: ["rain", "强阵雨"], 82: ["rain", "暴雨"],
  85: ["snow", "阵雪"], 86: ["snow", "强阵雪"], 95: ["storm", "雷阵雨"], 96: ["storm", "雷雨伴冰雹"], 99: ["storm", "强雷雨伴冰雹"],
};

function wmo(code) {
  return GROUPS[Number(code)] || ["cloudy", "多云"];
}

// WWO 天气代码（wttr.in）映射到统一分组
function wwo(code) {
  const n = Number(code);
  if (n === 113) return ["clear", "晴"];
  if ([116, 119, 122].includes(n)) return ["partly", "多云"];
  if ([143, 248, 260].includes(n)) return ["fog", "雾"];
  if ([200, 386, 389, 392, 395].includes(n)) return ["storm", "雷雨"];
  if ([179, 182, 185, 227, 230, 317, 320, 323, 326, 329, 332, 335, 338, 362, 365, 368, 371, 374, 377].includes(n)) return ["snow", "雪"];
  if ([176, 263, 266, 293, 296, 299, 302, 305, 308, 353, 356, 359].includes(n)) return ["rain", "雨"];
  return ["cloudy", "多云"];
}

async function fetchOpenMeteo(cfg) {
  const params = new URLSearchParams({
    latitude: String(cfg.lat), longitude: String(cfg.lon),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
    timezone: "Asia/Shanghai",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
    signal: AbortSignal.timeout(6000),
    headers: { "user-agent": "audience.ink/1.0" },
  });
  if (!res.ok) throw new Error(`open-meteo HTTP ${res.status}`);
  const json = await res.json();
  const cur = json.current;
  if (!cur || cur.temperature_2m == null) throw new Error("open-meteo empty");
  const [group, text] = wmo(cur.weather_code);
  return {
    city: cfg.city,
    temp: Math.round(Number(cur.temperature_2m)),
    feels: Math.round(Number(cur.apparent_temperature)),
    humidity: Math.round(Number(cur.relative_humidity_2m)),
    wind: Math.round(Number(cur.wind_speed_10m)),
    code: Number(cur.weather_code),
    group, text,
    source: "open-meteo",
    updatedAt: new Date().toISOString(),
  };
}

async function fetchWttr(cfg) {
  const res = await fetch(`https://wttr.in/${encodeURIComponent(cfg.city)}?format=j1&lang=zh`, {
    signal: AbortSignal.timeout(6000),
    headers: { "user-agent": "curl/8" },
  });
  if (!res.ok) throw new Error(`wttr HTTP ${res.status}`);
  const json = await res.json();
  const cur = json.current_condition && json.current_condition[0];
  if (!cur || cur.temp_C == null) throw new Error("wttr empty");
  const [group, text] = wwo(cur.weatherCode);
  return {
    city: cfg.city,
    temp: Math.round(Number(cur.temp_C)),
    feels: Math.round(Number(cur.FeelsLikeC)),
    humidity: Math.round(Number(cur.humidity)),
    wind: Math.round(Number(cur.windspeedKmph)),
    code: Number(cur.weatherCode),
    group, text,
    source: "wttr.in",
    updatedAt: new Date().toISOString(),
  };
}

export async function getWeather() {
  const cfg = weatherConfig();
  const key = `${cfg.city}|${cfg.lat}|${cfg.lon}`;
  if (cache.data && cache.key === key && Date.now() - cache.at < TTL) return { ...cache.data, cached: true };
  if (cache.key !== key) cache = { data: null, at: 0, key };
  let lastError = null;
  for (const fetcher of [fetchOpenMeteo, fetchWttr]) {
    try {
      const data = await fetcher(cfg);
      cache = { data, at: Date.now(), key };
      return data;
    } catch (err) {
      lastError = err;
    }
  }
  if (cache.data) return { ...cache.data, stale: true };
  throw lastError || new Error("weather unavailable");
}

export function weatherDescriptor() {
  const cfg = weatherConfig();
  return { city: cfg.city, lat: cfg.lat, lon: cfg.lon };
}
