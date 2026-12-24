import type { Category, Channel, ChannelsData, EpgMap, Program, SportEvent } from "./types";

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const isObj = (v: unknown): v is any => !!v && typeof v === "object";

export function normalizeChannels(raw: unknown): ChannelsData {
  if (!isObj(raw)) throw new Error("Resposta inválida da API de canais");
  const categories: Category[] = [];
  const seenCat = new Set<number>();
  const hiddenCategoryIds = new Set<number>();
  const isHiddenCategory = (name: string) => /filmes?|s[eé]ries?|a\\s*fazenda(?:\\s*\\d+)?/i.test(name);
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
    const streamId = str(String(c.stream_id ?? c.streamId ?? ""));
    const id = str(String(c.id ?? streamId ?? ""));
    const name = str(c.name) ?? id;
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const cats = Array.isArray(c.categories)
      ? [...new Set((c.categories as unknown[]).map(Number).filter((categoryId) => Number.isFinite(categoryId) && !hiddenCategoryIds.has(categoryId)))]
      : [];
    channels.push({
      id,
      streamId,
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

function safeImageUrl(value: unknown): string | undefined {
  const candidate = str(value);
  if (!candidate) return undefined;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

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
 * Normaliza os canais regionais usando diretamente o link de reprodução
 * fornecido pela API. Nenhuma URL de player é montada manualmente.
 */
export function normalizeGloboRegionais(raw: unknown, categoryId = GLOBO_REGIONAIS_CATEGORY_ID, idNamespace = "bugoumods", allowMissingPlayback = false, playerType?: "live_streams"): Channel[] {
  const records: Record<string, unknown>[] = [];
  const visited = new Set<object>();
  // A API BugouMods pode envolver os registros em diferentes níveis
  // (data, results, streams, vod_streams, live_streams etc.). Percorre
  // todos os objetos/arrays até localizar registros com id, nome e link.
  const isChannelRecord = (value: unknown): value is Record<string, unknown> => {
    if (!isObj(value)) return false;
    const id = value.id ?? value.stream_id ?? value.streamId ?? value.channel_id ?? value.channelId;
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
    // Não limita os nomes dos contêineres: a API pode mudar a chave externa
    // sem mudar os campos dos itens (id, nome, capa e link).
    for (const child of Object.values(value)) {
      if (Array.isArray(child) || isObj(child)) visit(child);
    }
  };
  visit(raw);

  const channels: Channel[] = [];
  const seen = new Set<string>();
  for (const item of records) {
    const rawId = item.id ?? item.stream_id ?? item.streamId ?? item.channel_id ?? item.channelId;
    const id = str(String(rawId ?? ""));
    const name = str(item.nome) ?? str(item.name) ?? str(item.title) ?? str(item.titulo);
    // Alguns provedores enviam a primeira chave vazia e a URL válida em outra.
    // Testa cada campo separadamente para não descartar um player válido por causa de "".
    // BugouMods pode fornecer capas em HTTP (ex.: bbzap.xyz).
    // Mantém a URL original para compor o parâmetro img do player externo.
    const image = [item.capa, item.image, item.logo, item.thumbnail, item.stream_icon, item.cover]
      .map(safeImageUrl)
      .find((value): value is string => Boolean(value));
    const directPlaybackUrl = [item.link, item.url, item.stream_url, item.streamUrl, item.direct_source, item.stream_source]
      .map(safeHttpsUrl)
      .find((value): value is string => Boolean(value));
    // A categoria 24H Anime fornece stream_id, nome, imagem e extensão,
    // mas não direct_source. Nesse caso, usa o player oficial do provedor.
    const generatedPlayerUrl = playerType === "live_streams"
      ? safeHttpsUrl(`https://embed.bugoumods.com/player.php?type=live_streams&id=${encodeURIComponent(id)}&ext=${encodeURIComponent(str(item.container_extension) ?? "ts")}&name=${encodeURIComponent(name)}&img=${encodeURIComponent(image ?? "")}`)
      : undefined;
    const apiPlaybackUrl = directPlaybackUrl ?? generatedPlayerUrl;
    if (!id || !name || (!apiPlaybackUrl && !allowMissingPlayback) || seen.has(id)) continue;
    seen.add(id);
    channels.push({
      id: `${idNamespace}-${id}`,
      streamId: id,
      name,
      image,
      preview: image,
      url: apiPlaybackUrl,
      categories: [categoryId],
      provider: "bugoumods",
      providerUrl: apiPlaybackUrl,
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