import { createServerFn } from "@tanstack/react-start";

const API = "https://redeflixapi.store";
const TMDB = "https://api.themoviedb.org/3";
const IMAGE = "https://image.tmdb.org/t/p/w500";

export type CatalogKind = "movie" | "tv" | "anime" | "dorama";
export type CatalogItem = {
  id: string;
  title: string;
  year?: string | undefined;
  overview?: string | undefined;
  poster?: string | undefined;
  backdrop?: string | undefined;
  rating?: number | undefined;
  kind: CatalogKind;
  seasons?: Record<string, Record<string, string>>;
  category?: string;
  playerUrl?: string;
};
export type CatalogDetails = CatalogItem & { playerUrl: string };

const safeText = (v: unknown) => typeof v === "string" && v.trim() ? v.trim() : undefined;
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(18000) });
  if (!response.ok) throw new Error(`Serviço de catálogo respondeu HTTP ${response.status}`);
  return response.json();
}
async function getText(url: string): Promise<string> {
  const response = await fetch(url, { headers: { Accept: "text/plain, application/json" }, signal: AbortSignal.timeout(18000) });
  if (!response.ok) throw new Error(`Lista de catálogo respondeu HTTP ${response.status}`);
  return response.text();
}

function extractNumericIds(raw: string): string[] {
  // A lista oficial é TXT com um ID por linha; também toleramos JSON ou separadores variados.
  const source = raw["replace"](/^\uFEFF/, "");
  const values = source.match(/\b\d{1,12}\b/g) ?? [];
  return [...new Set(values)];
}

function parseListRows(raw: unknown): Record<string, any>[] {
  if (Array.isArray(raw)) return raw["filter"](object);
  if (!object(raw)) return [];
  if (Array.isArray(raw["items"])) return raw["items"].filter(object);
  if (Array.isArray(raw["results"])) return raw["results"].filter(object);
  if (Array.isArray(raw["data"])) return raw["data"].filter(object);
  return [];
}
function tmdbCredentials() {
  if (typeof process === "undefined") return {};
  return {
    apiKey: process.env["TMDB_API_KEY"],
    accessToken: process.env["TMDB_ACCESS_TOKEN"],
  };
}

async function getTmdbJson(path: string): Promise<unknown> {
  const { apiKey, accessToken } = tmdbCredentials();
  if (!apiKey && !accessToken) throw new Error("Configure TMDB_API_KEY ou TMDB_ACCESS_TOKEN no ambiente do servidor.");
  const url = new URL(`${TMDB}/${path}`);
  url.searchParams.set("language", "pt-BR");
  if (apiKey) url.searchParams.set("api_key", apiKey);
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw new Error(`TMDB respondeu HTTP ${response.status}`);
  return response.json();
}

async function enrichWithTmdb(item: CatalogItem): Promise<CatalogItem> {
  const { apiKey, accessToken } = tmdbCredentials();
  if (!apiKey && !accessToken) return item;
  try {
    const endpoint = item.kind === "movie" ? "movie" : "tv";
    const raw = await getTmdbJson(`${endpoint}/${encodeURIComponent(item.id)}`);
    if (!object(raw)) return item;
    return {
      ...item,
      title: safeText(raw["title"]) ?? safeText(raw["name"]) ?? item.title,
      year: (safeText(raw["release_date"]) ?? safeText(raw["first_air_date"]) ?? item.year)?.slice(0, 4),
      overview: safeText(raw["overview"]) ?? item.overview,
      poster: safeText(raw["poster_path"]) ? `${IMAGE}${raw["poster_path"]}` : item.poster,
      backdrop: safeText(raw["backdrop_path"]) ? `https://image.tmdb.org/t/p/w1280${raw["backdrop_path"]}` : item.backdrop,
      rating: typeof raw["vote_average"] === "number" ? raw["vote_average"] : item.rating,
    };
  } catch {
    return item;
  }
}

async function readSeriesList(kind: Exclude<CatalogKind, "movie">, enrich = true): Promise<CatalogItem[]> {
  const endpoint = kind === "tv" ? "list-tv-ids.txt" : kind === "anime" ? "list-anime-ids.txt" : "list-dorama-ids.txt";
  const raw = await getJson(`${API}/${endpoint}`);
  const rows = parseListRows(raw);
  const items: CatalogItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!object(row)) continue;
    const id = String(row["id_tmdb"] ?? row["id"] ?? "").trim();
    if (!/^\d+$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    const seasons: Record<string, Record<string, string>> = {};
    const episodesRaw = object(row["episodios"]) ? row["episodios"] : {};
    for (const [season, episodes] of Object.entries(episodesRaw)) {
      if (!object(episodes)) continue;
      seasons[season] = {};
      for (const [episode, url] of Object.entries(episodes)) {
        if (typeof url === "string" && /^https:\/\/redeflixapi\.store\/serie\/\d+\/\d+\/\d+/.test(url)) (seasons[season] ??= {})[episode] = url;
      }
    }
    const posterValue = safeText(row["poster"]) ?? safeText(row["poster_path"]);
    items.push({
      id,
      title: safeText(row["nome"]) ?? `Série ${id}`,
      year: row["ano"] == null ? undefined : String(row["ano"]),
      poster: posterValue?.startsWith("/") ? `${IMAGE}${posterValue}` : posterValue,
      overview: safeText(row["sinopse"]) ?? safeText(row["overview"]),
      kind,
      seasons,
    });
  }
  const selected = items.slice(0, 120);
  const { apiKey, accessToken } = tmdbCredentials();
  if (!enrich || (!apiKey && !accessToken)) return selected;
  const enriched: CatalogItem[] = [];
  for (let i = 0; i < selected.length; i += 6) enriched.push(...await Promise.all(selected.slice(i, i + 6).map(enrichWithTmdb)));
  return enriched;
}

async function readMovies(): Promise<CatalogItem[]> {
  const raw = await getJson("https://embed.bugoumods.com/?api=1&t=vod&c=all");
  if (!object(raw)) throw new Error("A API BugouMods não retornou um catálogo de filmes válido.");

  const items: CatalogItem[] = [];
  const seen = new Set<string>();
  for (const [category, values] of Object.entries(raw)) {
    if (!Array.isArray(values)) continue;
    for (const value of values) {
      if (!object(value)) continue;
      const id = String(value["id"] ?? "").trim();
      const title = safeText(value["nome"]) ?? safeText(value["name"]);
      const playerUrl = safeText(value["link"]);
      if (!/^\d+$/.test(id) || !title || !playerUrl || seen.has(id)) continue;
      let parsedPlayer: URL;
      try {
        parsedPlayer = new URL(playerUrl);
        if (parsedPlayer.protocol !== "https:" && parsedPlayer.protocol !== "http:") continue;
      } catch {
        continue;
      }
      const poster = safeText(value["capa"]);
      let safePoster: string | undefined;
      if (poster) {
        try {
          const parsedPoster = new URL(poster);
          if (parsedPoster.protocol === "https:" || parsedPoster.protocol === "http:") safePoster = parsedPoster.href;
        } catch { /* capa inválida: mantém o card sem imagem */ }
      }
      seen.add(id);
      items.push({
        id,
        title,
        poster: safePoster,
        kind: "movie",
        category: safeText(value["categoria"]) ?? category,
        playerUrl: parsedPlayer.href,
      });
    }
  }
  if (!items.length) throw new Error("A API BugouMods não retornou filmes com ID, nome e link de reprodução válidos.");
  return items;
}

export const fetchMovies = createServerFn({ method: "GET" }).handler(async () => readMovies());
export const fetchSeries = createServerFn({ method: "GET" }).handler(async () => readSeriesList("tv"));
export const fetchAnime = createServerFn({ method: "GET" }).handler(async () => readSeriesList("anime"));
export const fetchDorama = createServerFn({ method: "GET" }).handler(async () => readSeriesList("dorama"));

export const fetchMovieDetails = createServerFn({ method: "GET" }).inputValidator((input: { id: string }) => input).handler(async ({ data }) => {
  if (!/^\d+$/.test(data.id)) throw new Error("ID de filme inválido");
  const item = (await readMovies()).find((entry) => entry.id === data.id);
  if (!item?.playerUrl) throw new Error("Filme não encontrado no catálogo BugouMods.");
  return { ...item, playerUrl: item.playerUrl } satisfies CatalogDetails;
});

export const fetchSeriesDetails = createServerFn({ method: "GET" }).inputValidator((input: { id: string; kind?: "tv" | "anime" | "dorama" }) => input).handler(async ({ data }) => {
  if (!/^\d+$/.test(data.id)) throw new Error("ID TMDB inválido");
  const kind = data.kind ?? "tv";
  const lists = await readSeriesList(kind, false);
  const item = lists.find((entry) => entry.id === data.id) ?? { id: data.id, title: `Série ${data.id}`, kind, seasons: {} };
  const enriched = await enrichWithTmdb(item);
  return { ...enriched, playerUrl: `${API}/serie/${data.id}/1/1` } satisfies CatalogDetails;
});
