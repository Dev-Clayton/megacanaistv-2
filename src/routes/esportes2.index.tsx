import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { sportsOption2Query } from "@/lib/api";
import { EmptyState, ErrorState, EventCard } from "@/components/mc/ui";
import { SportsSources } from "@/components/mc/SportsSources";
import { eventStatus, type EventStatus } from "@/lib/time";
import { useNow } from "@/hooks/use-now";

export const Route = createFileRoute("/esportes2/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(sportsOption2Query),
  head: () => ({ meta: [
    { title: "Esportes — Opção 2 | Mega Canais TV" },
    { name: "description", content: "Segunda opção de jogos e eventos esportivos na Mega Canais TV, com transmissões alternativas e agenda por competição." },
    { property: "og:title", content: "Esportes — Opção 2 | Mega Canais TV" },
    { property: "og:description", content: "Confira a segunda agenda de esportes e suas opções de transmissão." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  errorComponent: ({ reset }) => <div className="px-4 py-8 md:px-10"><SportsSources option2 /><ErrorState onRetry={reset} /></div>,
  component: SportsOption2,
});

const groups: { key: EventStatus; title: string }[] = [
  { key: "live", title: "Ao vivo agora" },
  { key: "upcoming", title: "Próximos eventos" },
  { key: "unknown", title: "Horário a confirmar" },
  { key: "ended", title: "Encerrados" },
];

function SportsOption2() {
  const { data } = useSuspenseQuery(sportsOption2Query);
  const now = useNow();
  const [q, setQ] = useState("");
  const [league, setLeague] = useState("");
  const leagues = [...new Set(data.map((e) => e.league.name))].sort();
  const list = data.filter((e) => (!league || e.league.name === league) && e.title.toLocaleLowerCase("pt-BR").includes(q.toLocaleLowerCase("pt-BR")))
    .sort((a, b) => Date.parse(a.start ?? "") - Date.parse(b.start ?? ""));
  return (
    <div className="space-y-8 px-4 py-8 md:px-10">
      <SportsSources option2 />
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <h1 className="text-3xl font-extrabold md:text-4xl">Esportes — Opção 2</h1>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar confronto…" aria-label="Buscar confronto" className="h-11 min-w-0 rounded-full border bg-card px-5 text-sm outline-none focus:ring-2 focus:ring-ring sm:w-64" />
          <select value={league} onChange={(e) => setLeague(e.target.value)} aria-label="Filtrar por competição" className="h-11 min-w-0 rounded-full border bg-card px-4 text-sm outline-none focus:ring-2 focus:ring-ring sm:w-60">
            <option value="">Todas as competições</option>
            {leagues.map((l) => <option key={l}>{l}</option>)}
          </select>
        </div>
      </div>
      {!list.length ? <EmptyState title="Nenhum evento encontrado" text="Altere a busca ou a competição." /> : groups.map((g) => {
        const items = list.filter((e) => eventStatus(e, now) === g.key);
        if (!items.length) return null;
        return <section key={g.key} className="space-y-3">
          <h2 className="text-xl font-bold">{g.title} <span className="text-sm text-muted-foreground">({items.length})</span></h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {(g.key === "ended" ? [...items].reverse() : items).map((e) => <EventCard key={e.id} event={e} now={now} />)}
          </div>
        </section>;
      })}
    </div>
  );
}