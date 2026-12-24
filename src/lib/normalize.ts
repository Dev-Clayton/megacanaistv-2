import type { Category, Channel, ChannelsData, EpgMap, Program, SportEvent } from "./types";

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const isObj = (v: unknown): v is any => !!v && typeof v === "object";

export function normalizeChannels(raw: unknown): ChannelsData {
  if (!isObj(raw)) throw new Error("Resposta inválida da API de canais");
  const categories: Category[] = [];
  const seenCat = new Set<number>();
  const hiddenCategoryIds = new Set<number>();
  const isHiddenCategory = (name: string) => /filmes?|s[eé]ries?/i.test(name);
  for (const c of Array.isArray(raw.categories) ? raw.categories : []) {
    if (!isObj(c)) continue;
    const id = Number(c.id);
    const name = str(c.name);
    if (!Number.isFinite(id) || !name || seenCat.has(id)) continue;
    seenCat.add(id);
    // Não exibir categorias de filmes/séries no catálogo de canais ao vivo.
    if (isHiddenCategory(name)) {
      hiddenCategoryIds.add(id);
      continue;
    }
    categories.push({ id, name });
  }
  if (!seenCat.has(0) && !categories.some((c) => c.id === 0)) categories.unshift({ id: 0, name: "Todos" });

  const channels: Channel[] = [];
  const seen = new Set<string>();
  for (const c of Array.isArray(raw.channels) ? raw.channels : []) {
    if (!isObj(c)) continue;
    const id = str(String(c.id ?? ""));
    const name = str(c.name) ?? id;
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const cats = Array.isArray(c.categories)
      ? [...new Set((c.categories as unknown[]).map(Number).filter((categoryId) => Number.isFinite(categoryId) && !hiddenCategoryIds.has(categoryId)))]
      : [];
    channels.push({
      id,
      name,
      image: str(c.image),
      preview: str(c.preview),
      url: str(c.url),
      categories: cats,
    });
  }
  return { categories, channels };
}

export function normalizeEvents(raw: unknown): SportEvent[] {
  if (!Array.isArray(raw)) throw new Error("Resposta inválida da API de eventos");
  const out: SportEvent[] = [];
  for (const e of raw) {
    if (!isObj(e)) continue;
    const title = str(e.title);
    if (!title) continue;
    const league = isObj(e.league) ? e.league : {};
    const teams = isObj(e.teams) ? e.teams : {};
    const team = (t: unknown) => ({
      name: (isObj(t) && str(t.name)) || "A definir",
      image: isObj(t) ? str(t.image) : undefined,
    });
    const id = String(e.id ?? title);
    out.push({
      id,
      slug: str(e.slug) ?? id,
      title,
      league: { name: str(league.name) ?? "Outros", image: str(league.image) },
      home: team(teams.home),
      away: team(teams.away),
      start: str(e.time_start),
      end: str(e.time_end),
      players: Array.isArray(e.players) ? (e.players as unknown[]).map(str).filter((p): p is string => !!p) : [],
    });
  }
  return out;
}

export function normalizeEpg(raw: unknown): EpgMap {
  if (!Array.isArray(raw)) throw new Error("Resposta inválida da API de programação");
  const map: EpgMap = {};
  for (const r of raw) {
    if (!isObj(r)) continue;
    const id = str(String(r.id ?? ""));
    if (!id || !Array.isArray(r.data)) continue;
    const progs: Program[] = [];
    for (const p of r.data) {
      if (!isObj(p)) continue;
      const title = str(p.title);
      const start = str(p.start_date);
      if (!title || !start || Number.isNaN(Date.parse(start))) continue;
      progs.push({ title, desc: str(p.desc), start });
    }
    progs.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    map[id] = progs;
  }
  return map;
}


// Identificador reservado para a categoria agregadora dos canais da API regional.
export const GLOBO_REGIONAIS_CATEGORY_ID = -491;

function safeHttpsUrl(value: unknown): string | undefined {
  const candidate = str(value);
  if (!candidate) return undefined;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Normaliza o formato específico da API BugouMods e gera a URL do player
 * embed com os dados de cada canal (sem IDs, nomes ou imagens fixos de exemplos).
 */
export function normalizeGloboRegionais(raw: unknown): Channel[] {
  // A API pode devolver uma lista simples, um envelope (data/channels) ou
  // grupos nomeados como "GLOBO CAPITAL": [...], "GLOBO INTERIOR": [...].
  // Percorremos somente estruturas de catálogo e nunca tratamos metadados
  // arbitrários como canais.
  const records: Record<string, unknown>[] = [];
  const visited = new Set<object>();
  const wrapperKeys = new Set([
    "channels", "channel", "canais", "canal", "data", "result", "results",
    "items", "list", "lista", "categorias", "categories", "groups", "grupos",
  ]);

  const isChannelRecord = (value: unknown): value is Record<string, unknown> => {
    if (!isObj(value)) return false;
    const id = value.id ?? value.channel_id ?? value.channelId;
    const name = value.nome ?? value.name ?? value.title ?? value.titulo;
    return id !== undefined && id !== null && String(id).trim() !== "" &&
      typeof name === "string" && name.trim() !== "";
  };

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (!isObj(value) || visited.has(value)) return;
    visited.add(value);

    if (isChannelRecord(value)) {
      records.push(value);
      return;
    }

    // Envelopes e grupos explícitos da API.
    for (const [key, child] of Object.entries(value)) {
      const normalizedKey = key.toLowerCase();
      if (wrapperKeys.has(normalizedKey) || Array.isArray(child)) {
        visit(child);
      } else if (isObj(child) && (
        wrapperKeys.has(normalizedKey) ||
        /^(globo|regional|capital|interior|sul|norte|nordeste|sudeste|centro.?oeste)/i.test(key)
      )) {
        visit(child);
      }
    }
  };

  visit(raw);

  const channels: Channel[] = [];
  const seen = new Set<string>();

  for (const item of records) {
    const rawId = item.id ?? item.channel_id ?? item.channelId;
    const id = str(String(rawId ?? ""));
    const name = str(item.nome) ?? str(item.name) ?? str(item.title) ?? str(item.titulo);
    const image = safeHttpsUrl(item.capa ?? item.image ?? item.logo ?? item.thumbnail);
    const providerLink = safeHttpsUrl(item.link ?? item.url ?? item.stream_url ?? item.streamUrl);
    if (!id || !name) continue;

    // IDs podem se repetir entre grupos; a primeira ocorrência é mantida.
    if (seen.has(id)) continue;
    seen.add(id);

    const player = new URL("https://embed.bugoumods.com/");
    player.searchParams.set("play", "1");
    player.searchParams.set("type", "live_streams");
    player.searchParams.set("id", id);
    player.searchParams.set("name", name);
    if (image) player.searchParams.set("img", image);
    player.searchParams.set("back", "/tv?cat=491,492");
    player.searchParams.set("sfpreview", "1");

    channels.push({
      id: `bugoumods-${id}`,
      name,
      image,
      preview: image,
      url: player.toString(),
      categories: [GLOBO_REGIONAIS_CATEGORY_ID],
      provider: "bugoumods",
      providerUrl: providerLink,
    });
  }

  return channels;
}


/** Separate catalog for the second sports provider; never replaces the first. */
export function normalizeSportsOption2(raw: unknown): SportEvent[] {
  if (!raw || typeof raw !== "object" || !("data" in raw) || !Array.isArray(raw.data) || ("success" in raw && raw.success === false)) {
    throw new Error("Resposta inválida da segunda opção de esportes");
  }
  const out: SportEvent[] = [];
  const seen = new Set<string>();
  const safeUrl = (value: unknown) => {
    const text = str(value);
    if (!text) return undefined;
    try { const url = new URL(text); return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined; }
    catch { return undefined; }
  };
  for (const value of raw.data) {
    if (!value || typeof value !== "object") continue;
    const e = value as Record<string, unknown>;
    const id = str(e["id"]);
    const title = str(e["title"]);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const players: string[] = [];
    const playerLabels: string[] = [];
    for (const value of Array.isArray(e["embeds"]) ? e["embeds"] : []) {
      if (!value || typeof value !== "object") continue;
      const embed = value as Record<string, unknown>;
      const url = safeUrl(embed["embed_url"]);
      if (!url || players.includes(url)) continue;
      players.push(url);
      playerLabels.push((str(embed["provider"]) || ("Opção " + players.length)) + (str(embed["quality"]) ? " · " + str(embed["quality"]) : ""));
    }
    const timestamp = e["start_timestamp"];
    const fallback = str(e["start_time"]);
    const parsed = typeof timestamp === "number" && Number.isFinite(timestamp) ? timestamp * 1000 : fallback ? Date.parse(fallback.replace(" ", "T") + "-03:00") : NaN;
    const date = new Date(parsed);
    const start = Number.isNaN(date.getTime()) ? undefined : date.toISOString();
    const parts = title.split(/\s+(?:x|vs\.?)\s+/i);
    const status = e["status"] === "finished" ? "ended" : e["status"] === "live" ? "live" : e["status"] === "upcoming" || e["status"] === "scheduled" ? "upcoming" : undefined;
    out.push({ id, slug: id, title, source: "option2", poster: safeUrl(e["poster"]), league: { name: str(e["competition"]) ?? str(e["category"]) ?? "Outros Esportes" }, home: { name: parts[0] ?? title }, away: { name: parts.slice(1).join(" x ") || "A definir" }, start, players, playerLabels, ...(status ? { status } : {}) });
  }
  return out;
}