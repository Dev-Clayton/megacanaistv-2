import type { Channel } from "./types";

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  }
  return result >>> 0;
}

/** Ordem pseudoaleatória estável durante a mesma hora, sem divergir entre servidor e navegador. */
export function selectHomeHighlights(channels: Channel[], seed: string) {
  const shuffled = channels
    .filter((channel) => !/\ba\s+fazenda\b/i.test(channel.name))
    .map((channel) => ({ channel, score: hash(`${seed}:${channel.id}`) }))
    .sort((a, b) => b.score - a.score || a.channel.id.localeCompare(b.channel.id))
    .map(({ channel }) => channel);

  const withPreview = shuffled.filter((channel) => channel.preview);
  return {
    hero: withPreview[0] ?? shuffled[0],
    featured: (withPreview.length >= 6 ? withPreview : shuffled).slice(0, 14),
  };
}
