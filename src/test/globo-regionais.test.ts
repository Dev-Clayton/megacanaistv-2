import { describe, expect, it } from "vitest";
import { GLOBO_REGIONAIS_CATEGORY_ID, normalizeGloboRegionais } from "@/lib/normalize";

describe("normalizeGloboRegionais", () => {
  const channel = {
    id: 5504706,
    nome: "Globo TV Brasília SD",
    capa: "https://bbzap.xyz/images/channel.png",
    link: "https://embed.bugoumods.com/player.php?type=live_streams&id=5504706",
    categoria: "GLOBO CAPITAL",
  };

  it("normalizes a single API record and builds a dynamic V3D player URL", () => {
    const [result] = normalizeGloboRegionais(channel);
    expect(result).toMatchObject({
      id: "bugoumods-5504706",
      name: "Globo TV Brasília SD",
      image: channel.capa,
      categories: [GLOBO_REGIONAIS_CATEGORY_ID],
      provider: "bugoumods",
      providerUrl: channel.link,
    });
    const player = new URL(result!.url!);
    expect(player.hostname).toBe("v3d.bugoumods.com");
    expect(player.searchParams.get("type")).toBe("live_streams");
    expect(player.searchParams.get("id")).toBe("5504706");
    expect(player.searchParams.get("name")).toBe(channel.nome);
    expect(player.searchParams.get("img")).toBe(channel.capa);
  });

  it("accepts arrays, removes duplicate IDs and ignores invalid records", () => {
    const result = normalizeGloboRegionais([channel, channel, { id: 1 }, null]);
    expect(result).toHaveLength(1);
  });

  it("rejects non-HTTPS image and provider URLs", () => {
    const [result] = normalizeGloboRegionais({
      ...channel,
      capa: "http://insecure.example/image.png",
      link: "javascript:alert(1)",
    });
    expect(result!.image).toBeUndefined();
    expect(result!.providerUrl).toBeUndefined();
    expect(new URL(result!.url!).searchParams.has("img")).toBe(false);
  });
});
