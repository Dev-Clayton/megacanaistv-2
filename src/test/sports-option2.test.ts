import { describe, expect, it } from "vitest";
import { normalizeSportsOption2, normalizeEvents } from "@/lib/normalize";
import { eventStatus } from "@/lib/time";

const game = {
  id: "stoke-city-x-west-bromwich-albion", title: "Stoke City x West Bromwich Albion",
  competition: "Championship", start_timestamp: 1797078600, status: "finished",
  embeds: [
    { provider: "ESPN", quality: "HD", embed_url: "https://embedzaum.st/stoke-city-x-west-bromwich-albion-1" },
    { provider: "ESPN (Alternativo)", quality: "SD", embed_url: "https://embedzaum.st/stoke-city-x-west-bromwich-albion-2" },
  ],
};

describe("second sports option", () => {
  it("keeps both supplied transmissions with their providers and qualities", () => {
    const e = normalizeSportsOption2({ success: true, data: [game] })[0];
    expect(e?.source).toBe("option2");
    expect(e?.players).toEqual(game.embeds.map((embed) => embed.embed_url));
    expect(e?.playerLabels).toEqual(["ESPN · HD", "ESPN (Alternativo) · SD"]);
  });
  it("uses the supplied timestamp without interpreting it as local browser time", () => {
    const e = normalizeSportsOption2({ success: true, data: [game] })[0];
    expect(e?.start).toBe(new Date(1797078600000).toISOString());
  });
  it("honors the provider's finished status even before its start", () => {
    const e = normalizeSportsOption2({ success: true, data: [game] })[0];
    if (!e) throw new Error("Missing event");
    expect(eventStatus(e, 0)).toBe("ended");
  });
  it("does not replace or change the first provider's event", () => {
    const first = normalizeEvents([{ id: game.id, title: game.title, players: ["https://embedtv.my/event"] }]);
    expect(first[0]?.players).toEqual(["https://embedtv.my/event"]);
    expect(first[0]?.source).toBeUndefined();
  });
  it("rejects unsafe embeds and duplicate events", () => {
    const data = normalizeSportsOption2({ success: true, data: [{ ...game, embeds: [{ embed_url: "javascript:alert(1)" }] }, game] });
    expect(data).toHaveLength(1);
    expect(data[0]?.players).toEqual([]);
  });
  it("treats provider failure as an error instead of an empty catalog", () => {
    expect(() => normalizeSportsOption2({ success: false, data: [] })).toThrow();
  });
});