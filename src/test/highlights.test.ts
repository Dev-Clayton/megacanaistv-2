import { describe, expect, it } from "vitest";
import { selectHomeHighlights } from "@/lib/highlights";
import type { Channel } from "@/lib/types";

const channel = (id: string, name: string, preview = `https://example.com/${id}.jpg`): Channel => ({
  id,
  name,
  image: `https://example.com/${id}-logo.png`,
  preview,
  url: `https://example.com/${id}`,
  categories: [],
});

const channels = [
  channel("fazenda", "A Fazenda"),
  channel("globo", "TV Globo"),
  channel("sbt", "SBT"),
  channel("record", "Record"),
  channel("band", "Band"),
  channel("cultura", "TV Cultura"),
];

describe("home highlights", () => {
  it("keeps A Fazenda out of the hero and featured carousel without removing it from the catalog", () => {
    const result = selectHomeHighlights(channels, "2026-12-22T15");

    expect(result.hero?.name).not.toMatch(/a fazenda/i);
    expect(result.featured.some((item) => /a fazenda/i.test(item.name))).toBe(false);
    expect(channels).toHaveLength(6);
  });

  it("keeps the same order within an hour and varies it in another hour", () => {
    const first = selectHomeHighlights(channels, "2026-12-22T15").featured.map((item) => item.id);
    const repeated = selectHomeHighlights(channels, "2026-12-22T15").featured.map((item) => item.id);
    const nextHour = selectHomeHighlights(channels, "2026-12-22T16").featured.map((item) => item.id);

    expect(repeated).toEqual(first);
    expect(nextHour).not.toEqual(first);
  });
});
