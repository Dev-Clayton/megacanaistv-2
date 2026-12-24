import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, Play } from "lucide-react";
import { sportsOption2Query } from "@/lib/api";
import { Player } from "@/components/mc/Player";
import { SportsSources } from "@/components/mc/SportsSources";
import { EmptyState, ErrorState, EventCard, StatusBadge } from "@/components/mc/ui";
import { Button } from "@/components/ui/button";
import { eventStatus, formatDay, formatTime } from "@/lib/time";
import { useNow } from "@/hooks/use-now";

export const Route = createFileRoute("/esportes2/$slug")({
  loader: async ({ context, params }) => {
    const events = await context.queryClient.ensureQueryData(sportsOption2Query);
    const ev = events.find((e) => e.slug === params.slug);
    if (!ev) throw notFound();
    return { title: ev.title, league: ev.league.name };
  },
  head: ({ loaderData }) => {
    const title = `${loaderData?.title ?? "Evento indisponível"} — Opção 2 | Mega Canais TV`;
    const description = `Transmissões da segunda opção de esportes${loaderData ? `: ${loaderData.title} pela ${loaderData.league}` : ""}.`;
    return { meta: [
      { title }, { name: "description", content: description },
      { property: "og:title", content: title }, { property: "og:description", content: description },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
    ] };
  },
  errorComponent: ({ reset }) => <div className="px-4 py-8 md:px-10"><SportsSources option2 /><ErrorState onRetry={reset} /></div>,
  notFoundComponent: () => <div className="px-4 py-8 md:px-10"><SportsSources option2 /><EmptyState title="Evento não encontrado" /><Button asChild><Link to="/esportes2">Ver agenda — Opção 2</Link></Button></div>,
  component: EventOption2,
});

function EventOption2() {
  const { slug } = Route.useParams();
  const { data } = useSuspenseQuery(sportsOption2Query);
  const now = useNow();
  const [src, setSrc] = useState(0);
  const ev = data.find((e) => e.slug === slug);
  if (!ev) return <EmptyState title="Evento não encontrado" />;
  const index = Math.min(src, Math.max(0, ev.players.length - 1));
  const related = data.filter((e) => e.id !== ev.id && e.league.name === ev.league.name).slice(0, 8);
  return (
    <div className="space-y-6 px-4 py-6 md:px-10">
      <SportsSources option2 />
      <Button asChild variant="secondary"><Link to="/esportes2"><ArrowLeft /> Agenda — Opção 2</Link></Button>
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{ev.league.name}</p>
        <h1 className="break-words text-2xl font-extrabold md:text-3xl">{ev.title}</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm"><StatusBadge status={eventStatus(ev, now)} /><span className="capitalize text-muted-foreground">{formatDay(ev.start)} · {formatTime(ev.start)}</span></div>
      </div>
      <div className="max-w-6xl space-y-4">
        <Player key={`${ev.id}-${index}`} src={ev.players[index]} title={ev.title} />
        {ev.players.length > 0 && <div role="group" aria-label="Transmissões" className="flex flex-wrap gap-2">
          {ev.players.map((url, i) => <Button key={url} variant={i === index ? "default" : "outline"} aria-pressed={i === index} onClick={() => setSrc(i)} className="h-auto min-h-11 max-w-full whitespace-normal text-left"><Play />{ev.playerLabels?.[i] ?? `Opção ${i + 1}`}</Button>)}
        </div>}
      </div>
      {!!related.length && <section className="space-y-3"><h2 className="text-xl font-bold">Outros eventos</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{related.map((e) => <EventCard key={e.id} event={e} now={now} />)}</div></section>}
    </div>
  );
}