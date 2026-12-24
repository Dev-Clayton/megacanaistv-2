import { createServerFn } from "@tanstack/react-start";
import { queryOptions } from "@tanstack/react-query";
import { GLOBO_REGIONAIS_CATEGORY_ID, normalizeChannels, normalizeEpg, normalizeEvents, normalizeGloboRegionais, normalizeSportsOption2 } from "./normalize";

const BASE = "https://embedtv.my/api";

// Cache em memória do servidor: evita consultar a API externa em toda navegação.
// Quando expira, devolve o último valor disponível enquanto atualiza em segundo plano.
type CacheEntry = { value?: unknown; expiresAt: number; pending?: Promise<unknown> };
const responseCache = new Map<string, CacheEntry>();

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
        headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 MegaCanaisTV" },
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
  { id: 5197, name: "24h Anime" },
  { id: 5199, name: "24h Doramas" },
  { id: 5200, name: "24h Desenhos" },
] as const;

async function loadAllChannels() {
  const base = normalizeChannels(await getJson([`${BASE}/getcanais.json`, `${BASE}/channels`]));
  const categories = [...base.categories];
  const channels = [...base.channels];
  const existingIds = new Set(channels.map((channel) => channel.id));

  // Mantém a integração Globo Regionais existente.
  try {
    const regional = normalizeGloboRegionais(await getJson([
      "https://embed.bugoumods.com/?api=1&t=live&c=491,492",
    ]));
    if (regional.length) {
      const regionalIds = new Set(regional.map((channel) => channel.id));
      for (let i = categories.length - 1; i >= 0; i--) {
        if (categories[i]?.id === GLOBO_REGIONAIS_CATEGORY_ID) categories.splice(i, 1);
      }
      categories.push({ id: GLOBO_REGIONAIS_CATEGORY_ID, name: "Globo Regionais" });
      for (const channel of regional) {
        if (!existingIds.has(channel.id)) {
          channels.push(channel);
          existingIds.add(channel.id);
        }
      }
    }
  } catch (error) {
    console.warn("[Mega Canais] API Globo Regionais indisponível:", error);
  }

  // Cada categoria 24h é consultada de forma independente para que a falha
  // de um endpoint não impeça a exibição das outras categorias nem do catálogo base.
  const results = await Promise.all(BUGOUMODS_CATEGORIES.map(async (category) => {
    try {
      const endpoint = new URL("https://embed.bugoumods.com/index.php");
      endpoint.searchParams.set("ajax", "1");
      endpoint.searchParams.set("type", "live_streams");
      endpoint.searchParams.set("cat", String(category.id));
      endpoint.searchParams.set("_t", String(Date.now()));
      const raw = await getJson([endpoint.toString()]);
      const normalized = normalizeGloboRegionais(raw, category.id, `bugoumods-${category.id}`);
      return { category, channels: normalized };
    } catch (error) {
      console.warn(`[Mega Canais] API ${category.name} indisponível:`, error);
      return { category, channels: [] };
    }
  }));

  for (const { category, channels: categoryChannels } of results) {
    // A categoria só aparece quando a API realmente devolve canais válidos.
    if (!categoryChannels.length) continue;
    if (!categories.some((item) => item.id === category.id)) {
      categories.push({ id: category.id, name: category.name });
    }
    for (const channel of categoryChannels) {
      if (existingIds.has(channel.id)) continue;
      channels.push(channel);
      existingIds.add(channel.id);
    }
  }

  return { categories, channels };
}

export const fetchChannels = createServerFn({ method: "GET" }).handler(async () =>
  cached("channels", 5 * 60 * 1000, loadAllChannels),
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
    cached("channels", 5 * 60 * 1000, loadAllChannels),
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
