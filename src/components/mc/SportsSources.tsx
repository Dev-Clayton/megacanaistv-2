import { Link } from "@tanstack/react-router";
import { Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function SportsSources({ option2 = false }: { option2?: boolean }) {
  return (
    <nav aria-label="Opções de esportes" className="flex flex-wrap gap-2">
      <Button asChild variant={option2 ? "outline" : "default"} size="lg">
        <Link to="/esportes" aria-current={!option2 ? "page" : undefined}><Trophy /> Esportes — Opção 1</Link>
      </Button>
      <Button asChild variant={option2 ? "default" : "outline"} size="lg">
        <Link to="/esportes2" aria-current={option2 ? "page" : undefined}><Trophy /> Esportes — Opção 2</Link>
      </Button>
    </nav>
  );
}