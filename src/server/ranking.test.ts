import assert from "node:assert/strict";
import test from "node:test";
import { ranking, type Jugador, type Serie } from "./ranking.ts";

const jugadores: Jugador[] = [
  { id: 1, name: "Ana", nickname: null, nationality: null, active: 1 },
  { id: 2, name: "Beto", nickname: null, nationality: null, active: 1 },
  { id: 3, name: "Ciro", nickname: "El mejor", nationality: null, active: 1 },
];

test("ordena por series ganadas y luego por diferencia de racks", () => {
  const series: Serie[] = [
    {
      id: 1,
      player_a: 1,
      player_b: 2,
      status: "finalizado",
      proposed_start: null,
      scheduled_start: null,
      racks_a: 11,
      racks_b: 7,
      winner_id: 1,
    },
    {
      id: 2,
      player_a: 2,
      player_b: 3,
      status: "finalizado",
      proposed_start: null,
      scheduled_start: null,
      racks_a: 11,
      racks_b: 4,
      winner_id: 2,
    },
  ];
  const filas = ranking(jugadores, series);
  assert.deepEqual(
    filas.map((fila) => fila.name),
    ["Ana", "Beto", "Ciro"],
  );
  assert.equal(filas[0]?.won, 1);
  assert.equal(filas[1]?.diff, 11 - 4 - (11 - 7));
  assert.equal(filas[2]?.pending, 0);
});

test("a igualdad de series y racks manda el enfrentamiento directo", () => {
  const cuatro: Jugador[] = [
    ...jugadores,
    { id: 4, name: "Dario", nickname: null, nationality: null, active: 1 },
  ];
  const series: Serie[] = [
    serie(1, 1, 2, 11, 9, 1),
    serie(2, 1, 3, 9, 11, 3),
    serie(3, 2, 4, 11, 9, 2),
  ];
  const filas = ranking(cuatro, series);
  const ana = filas.find((fila) => fila.id === 1);
  const beto = filas.find((fila) => fila.id === 2);
  assert.ok(ana && beto);
  assert.equal(ana.won, beto.won);
  assert.equal(ana.diff, beto.diff);
  assert.ok(filas.findIndex((fila) => fila.id === 1) < filas.findIndex((fila) => fila.id === 2));
});

function serie(
  id: number,
  player_a: number,
  player_b: number,
  racks_a: number,
  racks_b: number,
  winner_id: number,
): Serie {
  return {
    id,
    player_a,
    player_b,
    status: "finalizado",
    proposed_start: null,
    scheduled_start: null,
    racks_a,
    racks_b,
    winner_id,
  };
}
