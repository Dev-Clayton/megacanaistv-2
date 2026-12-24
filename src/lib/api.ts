import { createServerFn } from "@tanstack/react-start";
import { queryOptions } from "@tanstack/react-query";
import { GLOBO_REGIONAIS_CATEGORY_ID, normalizeChannels, normalizeEpg, normalizeEvents, normalizeGloboRegionais, normalizeSportsOption2 } from "./normalize";
import ppvEsporte from "./pvpesporte.json";
import appleTv from "./appletv.json";
import religiosos from "./religiosos.json";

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
  {
    id: 5200,
    name: "24h Desenhos",
    endpoint: "https://embed.bugoumods.com/?api=1&t=vod&c=all",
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
        const raw = await getJson([category.endpoint]);
        return { category, channels: normalizeGloboRegionais(raw, category.id, `bugoumods-${category.id}`) };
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

  // PPV ESPORTE é carregado do catálogo versionado no próprio repositório.
  const ppvCategoryId = ppvEsporte.category.id;
  if (!categories.some((item) => item.id === ppvCategoryId)) {
    categories.push({ id: ppvCategoryId, name: ppvEsporte.category.name });
  }
  for (const item of ppvEsporte.channels) {
    const id = `ppv-${item.stream_id}`;
    if (existingIds.has(id)) continue;
    channels.push({
      id,
      streamId: String(item.stream_id),
      name: item.name,
      image: item.stream_icon || undefined,
      preview: item.stream_icon || undefined,
      url: item.direct_source || undefined,
      categories: [ppvCategoryId],
      provider: "bugoumods",
      providerUrl: item.direct_source || undefined,
    });
    existingIds.add(id);
  }

  // Apple TV é mantido em um JSON versionado no próprio repositório.
  const appleTvCategoryId = appleTv.category.id;
  const appleTvCategoryIndex = categories.findIndex((item) => item.id === appleTvCategoryId);
  if (appleTvCategoryIndex >= 0) {
    categories[appleTvCategoryIndex] = { id: appleTvCategoryId, name: appleTv.category.name };
  } else {
    categories.push({ id: appleTvCategoryId, name: appleTv.category.name });
  }
  for (const item of appleTv.channels) {
    const id = `apple-tv-${item.stream_id}`;
    if (existingIds.has(id)) continue;
    channels.push({
      id,
      streamId: String(item.stream_id),
      name: item.name,
      image: item.stream_icon || undefined,
      preview: item.stream_icon || undefined,
      url: item.direct_source || undefined,
      categories: [appleTvCategoryId],
      provider: "bugoumods",
      providerUrl: item.direct_source || undefined,
    });
    existingIds.add(id);
  }

  // Canais religiosos são carregados do catálogo JSON versionado no repositório.
  const religiososCategoryId = religiosos.category.id;
  const religiososCategoryIndex = categories.findIndex((item) => item.id === religiososCategoryId);
  if (religiososCategoryIndex >= 0) {
    categories[religiososCategoryIndex] = { id: religiososCategoryId, name: religiosos.category.name };
  } else {
    categories.push({ id: religiososCategoryId, name: religiosos.category.name });
  }
  for (const item of religiosos.channels) {
    const id = `religiosos-${item.stream_id}`;
    if (existingIds.has(id)) continue;
    channels.push({
      id,
      streamId: String(item.stream_id),
      name: item.name,
      image: item.stream_icon || undefined,
      preview: item.stream_icon || undefined,
      url: item.direct_source || undefined,
      categories: [religiososCategoryId],
      provider: "bugoumods",
      providerUrl: item.direct_source || undefined,
    });
    existingIds.add(id);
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
