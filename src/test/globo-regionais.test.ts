import { describe, expect, it } from "vitest";
import { GLOBO_REGIONAIS_CATEGORY_ID, normalizeGloboRegionais } from "@/lib/normalize";

describe("normalizeGloboRegionais", () => {
  const channel = {
    id: 5504706,
    nome: "Globo TV Brasília SD",
    capa: "https://bbzap.xyz/images/channel.png",
    link: "https://embed.bugoumods.com/player.php?type=live_streams&id=5504706&token=api-token",
    categoria: "GLOBO CAPITAL",
  };

  it("uses the exact playback URL returned by the API", () => {
    const [result] = normalizeGloboRegionais(channel);
    expect(result).toMatchObject({
      id: "bugoumods-5504706",
      name: "Globo TV Brasília SD",
      image: channel.capa,
      categories: [GLOBO_REGIONAIS_CATEGORY_ID],
      provider: "bugoumods",
      providerUrl: channel.link,
      url: channel.link,
    });
  });

  it("accepts arrays, removes duplicate IDs and ignores invalid records", () => {
    const result = normalizeGloboRegionais([channel, channel, { id: 1 }, null]);
    expect(result).toHaveLength(1);
  });

  it("rejects non-HTTPS image and playback URLs", () => {
    const [result] = normalizeGloboRegionais({
      ...channel,
      capa: "http://insecure.example/image.png",
      link: "javascript:alert(1)",
    });
    expect(result).toBeUndefined();
    expect(normalizeGloboRegionais({ ...channel, link: "http://insecure.example/player" })).toHaveLength(0);
  });

  it("reads channels grouped by regional category names", () => {
    const result = normalizeGloboRegionais({
      "GLOBO CAPITAL": [channel],
      "GLOBO INTERIOR": [{
        id: 5504707,
        nome: "Globo TV Campinas",
        capa: "https://bbzap.xyz/images/campinas.png",
        link: "https://embed.bugoumods.com/player.php?id=5504707",
      }],
    });
    expect(result).toHaveLength(2);
    expect(result.map((item) => item.name)).toEqual(["Globo TV Brasília SD", "Globo TV Campinas"]);
    expect(result[1]?.id).toBe("bugoumods-5504707");
    expect(result[1]?.url).toBe("https://embed.bugoumods.com/player.php?id=5504707");
  });

  it("reads category groups nested inside API envelopes", () => {
    const result = normalizeGloboRegionais({
      success: true,
      data: { categories: { "GLOBO CAPITAL": { canais: [channel] } } },
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe(channel.nome);
    expect(result[0]?.url).toBe(channel.link);
  });

  it("supports channel aliases and deduplicates IDs across groups", () => {
    const result = normalizeGloboRegionais({
      data: [
        { id: 12, name: "Regional 12", image: "https://cdn.example/12.png", url: "https://stream.example/12" },
        { id: 12, nome: "Regional duplicado", link: "https://stream.example/duplicate" },
      ],
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: "bugoumods-12",
      name: "Regional 12",
      providerUrl: "https://stream.example/12",
      url: "https://stream.example/12",
    });
  });

  it("normalizes each 24h API category with its own category ID and unique channel namespace", () => {
    const raw = {
      data: [{
        id: 77,
        name: "Anime 24h",
        image: "https://cdn.example/anime.png",
        link: "https://embed.bugoumods.com/player.php?id=77",
      }],
    };
    const anime = normalizeGloboRegionais(raw, 5197, "bugoumods-5197");
    const doramas = normalizeGloboRegionais(raw, 5199, "bugoumods-5199");
    const desenhos = normalizeGloboRegionais(raw, 5200, "bugoumods-5200");

    expect(anime[0]).toMatchObject({ id: "bugoumods-5197-77", categories: [5197] });
    expect(doramas[0]).toMatchObject({ id: "bugoumods-5199-77", categories: [5199] });
    expect(desenhos[0]).toMatchObject({ id: "bugoumods-5200-77", categories: [5200] });
    expect(new Set([anime[0]?.id, doramas[0]?.id, desenhos[0]?.id]).size).toBe(3);
  });

  it("does not fabricate a player URL when the API omits its playback link", () => {
    expect(normalizeGloboRegionais({ id: 99, nome: "Canal sem link" })).toHaveLength(0);
  });
});
