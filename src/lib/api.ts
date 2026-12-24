import { createServerFn } from "@tanstack/react-start";
import { queryOptions } from "@tanstack/react-query";
import { GLOBO_REGIONAIS_CATEGORY_ID, normalizeChannels, normalizeEpg, normalizeEvents, normalizeGloboRegionais, normalizeSportsOption2 } from "./normalize";

const BASE = "https://embedtv.my/api";

// Cache em memória do servidor: evita consultar a API externa em toda navegação.
// Quando expira, devolve o último valor disponível enquanto atualiza em segundo plano.
type CacheEntry = { value?: unknown; expiresAt: number; pending?: Promise<unknown> };
const responseCache = new Map<string, CacheEntry>();

// O catálogo permanece em cache até as 04:00 no fuso de Brasília/Bahia.
// Após esse horário, a primeira requisição serve o cache antigo e dispara
// uma atualização em segundo plano (stale-while-revalidate).
const CACHE_TIME_ZONE = "America/Bahia";
const cacheTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: CACHE_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function millisecondsUntilDailyChannelRefresh(now = Date.now()): number {
  const parts = Object.fromEntries(
    cacheTimeFormatter.formatToParts(new Date(now))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;

  // Representa 04:00 da data local como UTC e corrige pelo offset real
  // do fuso informado pelo Intl (sem depender do fuso do servidor).
  const localTarget = Date.UTC(parts.year, parts.month - 1, parts.day, 4, 0, 0);
  const offsetAt = (timestamp: number) => {
    const zoned = Object.fromEntries(
      cacheTimeFormatter.formatToParts(new Date(timestamp))
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, Number(part.value)]),
    ) as Record<string, number>;
    return Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute, zoned.second) - timestamp;
  };

  let nextReset = localTarget - offsetAt(localTarget);
  if (nextReset <= now) {
    const tomorrowLocalTarget = localTarget + 24 * 60 * 60 * 1000;
    nextReset = tomorrowLocalTarget - offsetAt(tomorrowLocalTarget);
  }
  return Math.max(1_000, nextReset - now);
}

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const entry = responseCache.get(key) as CacheEntry | undefined;
  if (entry?.value !== undefined && entry.expiresAt > now) return entry.value as T;
  if (entry?.pending) {
    if (entry.value !== undefined) return entry.value as T;
    return entry.pending as Promise<T>;
  }

  const pending = load().then((value) => {
    responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
  }).catch((error) => {
    // Se a API falhar, conserva o último resultado para evitar derrubar o catálogo.
    if (entry?.value !== undefined) {
      responseCache.set(key, { value: entry.value, expiresAt: Date.now() + Math.min(ttlMs, 30_000) });
      return entry.value as T;
    }
    responseCache.delete(key);
    throw error;
  });

  responseCache.set(key, { value: entry?.value, expiresAt: entry?.expiresAt ?? 0, pending });
  if (entry?.value !== undefined) {
    void pending.catch(() => undefined);
    return entry.value as T;
  }
  return pending;
}

async function getJson(urls: string[]): Promise<unknown> {
  let lastErr: unknown;
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: {
          Accept: "application/json, text/plain, */*",
          "User-Agent": "Mozilla/5.0 MegaCanaisTV",
          "X-Requested-With": "XMLHttpRequest",
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return JSON.parse(await res.text());
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Falha ao conectar à API (${String((lastErr as Error)?.message ?? lastErr)})`);
}

const BUGOUMODS_CATEGORIES = [
  {
    id: 5197,
    name: "24H Anime",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=5197",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
  {
    id: 5199,
    name: "24H Doramas",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=5199",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
  {
    id: 5621,
    name: "24H Programas TV",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=5621",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
  {
    id: 5623,
    name: "Canais de Portugal",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=5623",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
  {
    id: 3555,
    name: "NBA",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=3555",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
  {
    id: 8,
    name: "Canais PPV",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=8",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
  {
    id: 80,
    name: "Canais Record TV",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=80",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
  {
    id: 14,
    name: "Canais Religiosos",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=14",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
  {
    id: 5200,
    name: "Canais Infantil",
    endpoint: "https://embed.bugoumods.com/index.php?ajax=1&type=live_streams&cat=5200",
    allowMissingPlayback: false,
    playerType: "live_streams",
  },
] as const;

async function loadAllChannels() {
  // Dispara todas as fontes ao mesmo tempo: o tempo total deixa de somar
  // a espera da API base + Globo + categoria 24h.
  const [baseResult, regionalResult, ...categoryResults] = await Promise.all([
    getJson([`${BASE}/getcanais.json`, `${BASE}/channels`]).catch((error) => {
      // A API principal não pode impedir o catálogo de abrir quando uma fonte
      // externa (Globo/BugouMods) ainda está disponível.
      console.warn("[Mega Canais] API principal indisponível:", error);
      return { categories: [], channels: [] };
    }),
    getJson(["https://embed.bugoumods.com/?api=1&t=live&c=491,492"])
      .then((raw) => ({ ok: true as const, channels: normalizeGloboRegionais(raw) }))
      .catch((error) => {
        console.warn("[Mega Canais] API Globo Regionais indisponível:", error);
        return { ok: false as const, channels: [] };
      }),
    ...BUGOUMODS_CATEGORIES.map(async (category) => {
      try {
        const endpoint = `${category.endpoint}&_t=${Date.now()}`;
        const raw = await getJson([endpoint]);
        return { category, channels: normalizeGloboRegionais(raw, category.id, `bugoumods-${category.id}`, category.allowMissingPlayback, category.playerType) };
      } catch (error) {
        console.warn(`[Mega Canais] API ${category.name} indisponível:`, error);
        return { category, channels: [] };
      }
    }),
  ]);

  const base = normalizeChannels(baseResult);
  const categories = [...base.categories];
  const channels = [...base.channels];
  const existingIds = new Set(channels.map((channel) => channel.id));

  if (regionalResult.ok && regionalResult.channels.length) {
    for (let i = categories.length - 1; i >= 0; i--) {
      if (categories[i]?.id === GLOBO_REGIONAIS_CATEGORY_ID) categories.splice(i, 1);
    }
    categories.push({ id: GLOBO_REGIONAIS_CATEGORY_ID, name: "Globo Regionais" });
    for (const channel of regionalResult.channels) {
      if (existingIds.has(channel.id)) continue;
      channels.push(channel);
      existingIds.add(channel.id);
    }
  }

  for (const result of categoryResults) {
    const { category, channels: categoryChannels } = result;
    if (!categories.some((item) => item.id === category.id)) {
      categories.push({ id: category.id, name: category.name });
    }
    for (const channel of categoryChannels) {
      if (existingIds.has(channel.id)) continue;
      channels.push(channel);
      existingIds.add(channel.id);
    }
  }

  // Remove transmissões relacionadas ao reality show A Fazenda de todas as fontes.
  const visibleChannels = channels.filter((channel) => !/\ba\s*fazenda\b/i.test(channel.name));

  return { categories, channels: visibleChannels };
}

export const fetchChannels = createServerFn({ method: "GET" }).handler(async () =>
  cached("channels-v5", millisecondsUntilDailyChannelRefresh(), loadAllChannels),
);
export const fetchSportsOption2 = createServerFn({ method: "GET" }).handler(async () =>
  cached("sports-option2", 60 * 1000, async () => normalizeSportsOption2(await getJson(["https://api.reidoscanais.love/sports/"]))),
);

export const sportsOption2Query = queryOptions({
  queryKey: ["sports-option2"],
  queryFn: () => fetchSportsOption2(),
  staleTime: 60 * 1000,
  refetchInterval: 60 * 1000,
});

export const fetchEvents = createServerFn({ method: "GET" }).handler(async () =>
  cached("events", 60 * 1000, async () => normalizeEvents(await getJson([`${BASE}/events`]))),
);
export const fetchEpg = createServerFn({ method: "GET" }).handler(async () =>
  cached("epg", 10 * 60 * 1000, async () => normalizeEpg(await getJson([`${BASE}/epg_all`]))),
);

// Shared server implementation: HTTP handlers must not call server-function RPC stubs.
export async function loadRecommendationSchedule() {
  const [channels, epg] = await Promise.all([
    cached("channels-v5", millisecondsUntilDailyChannelRefresh(), loadAllChannels),
    cached("epg", 10 * 60 * 1000, async () => normalizeEpg(await getJson([`${BASE}/epg_all`]))),
  ]);
  return { channels: channels.channels, categories: channels.categories, epg, scheduleAvailable: true };
}

export const channelsQuery = queryOptions({
  queryKey: ["channels"],
  queryFn: () => fetchChannels(),
  staleTime: 10 * 60 * 1000,
});
export const eventsQuery = queryOptions({
  queryKey: ["events"],
  queryFn: () => fetchEvents(),
  staleTime: 2 * 60 * 1000,
  refetchInterval: 2 * 60 * 1000,
});
export const epgQuery = queryOptions({
  queryKey: ["epg"],
  queryFn: () => fetchEpg(),
  staleTime: 15 * 60 * 1000,
});
