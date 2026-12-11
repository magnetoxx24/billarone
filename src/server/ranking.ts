export type Jugador = {
  id: number;
  name: string;
  nickname: string | null;
  nationality: string | null;
  active: number;
};

export type Serie = {
  id: number;
  player_a: number;
  player_b: number;
  status: string;
  proposed_start: string | null;
  scheduled_start: string | null;
  racks_a: number;
  racks_b: number;
  winner_id: number | null;
};

export type Fila = Jugador & {
  won: number;
  racksFor: number;
  racksAgainst: number;
  played: number;
  pending: number;
  diff: number;
};

export function nombre(p: { name: string; nickname: string | null }): string {
  return p.name.trim() || p.nickname?.trim() || "Jugador";
}

export function apodo(p: { name: string; nickname: string | null }): string {
  const nick = p.nickname?.trim() ?? "";
  if (!nick || nick === p.name.trim()) return "";
  return nick;
}

function cruce(series: Serie[], x: number, y: number): number {
  const serie = series.find(
    (item) =>
      item.status === "finalizado" &&
      ((item.player_a === x && item.player_b === y) ||
        (item.player_a === y && item.player_b === x)),
  );
  if (!serie?.winner_id) return 0;
  if (serie.winner_id === x) return -1;
  if (serie.winner_id === y) return 1;
  return 0;
}

export function ranking(jugadores: Jugador[], series: Serie[]): Fila[] {
  const base = new Map<number, Omit<Fila, keyof Jugador | "diff">>();
  for (const jugador of jugadores) {
    base.set(jugador.id, {
      won: 0,
      racksFor: 0,
      racksAgainst: 0,
      played: 0,
      pending: 0,
    });
  }

  for (const serie of series) {
    const a = base.get(serie.player_a);
    const b = base.get(serie.player_b);
    if (!a || !b) continue;
    if (serie.status === "finalizado" || serie.status === "no_presentado") {
      a.played += 1;
      b.played += 1;
    }
    if (serie.status !== "finalizado" && serie.status !== "no_presentado") {
      a.pending += 1;
      b.pending += 1;
    }
    if (serie.status === "finalizado") {
      a.racksFor += serie.racks_a;
      a.racksAgainst += serie.racks_b;
      b.racksFor += serie.racks_b;
      b.racksAgainst += serie.racks_a;
      if (serie.winner_id === serie.player_a) a.won += 1;
      if (serie.winner_id === serie.player_b) b.won += 1;
    }
  }

  const filas = jugadores
    .filter((jugador) => jugador.active)
    .map((jugador) => {
      const stats = base.get(jugador.id)!;
      return { ...jugador, ...stats, diff: stats.racksFor - stats.racksAgainst };
    });

  filas.sort((x, y) => {
    if (y.won !== x.won) return y.won - x.won;
    if (y.diff !== x.diff) return y.diff - x.diff;
    const directo = cruce(series, x.id, y.id);
    if (directo !== 0) return directo;
    return nombre(x).localeCompare(nombre(y), "es");
  });
  return filas;
}
