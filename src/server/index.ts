import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { olvidarAviso, olvidarAvisoInicio, sincronizarAvisoInicio, sincronizarAvisoSerie } from "./aviso.ts";
import { all, get, migrate, run, tx } from "./db.ts";
import { ranking, type Jugador, type Serie } from "./ranking.ts";

const TZ = "America/Santo_Domingo";
const BLOCK_MS = 45 * 60 * 1000;
const SESSION_MS = 12 * 60 * 60 * 1000;

type Torneo = {
  id: number;
  name: string;
  modality: string;
  venue: string;
  starts_on: string;
  ends_on: string;
  race_to: number;
  prize_places: number;
};

type Rack = { id: number; serie_id: number; n: number; winner_id: number };

const SEMILLA: Array<[string, string | null, string | null]> = [
  ["Darwuil Acosta", "El Chamo", "Venezolano"],
  ["Carlos Castañeda", null, "Dominicano"],
  ["Franklin Franco", null, "Dominicano"],
  ["Induveca", null, null],
  ["El mejor", null, null],
  ["Jose Luis", null, null],
  ["David Flores", null, null],
  ["Koichi", null, null],
  ["fermin", null, null],
];

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function checkPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

function seedClave(rol: string, envName: string) {
  const password = process.env[envName] || "";
  if (!password) return;
  if (!get("SELECT rol FROM clave WHERE rol = ?", rol)) {
    run("INSERT INTO clave (rol, password_hash) VALUES (?, ?)", rol, hashPassword(password));
  } else {
    run("UPDATE clave SET password_hash = ? WHERE rol = ?", hashPassword(password), rol);
  }
}

function seed() {
  const password = process.env.ADMIN_PASSWORD || "";
  if (!get("SELECT id FROM admin WHERE id = 1")) {
    run("INSERT INTO admin (id, password_hash) VALUES (1, ?)", hashPassword(password || "navidad"));
  } else if (password) {
    run("UPDATE admin SET password_hash = ? WHERE id = 1", hashPassword(password));
  }
  seedClave("operador", "OPERATOR_PASSWORD");
  if (get("SELECT id FROM torneo WHERE id = 1")) return;
  tx(() => {
    run(
      `INSERT INTO torneo (id, name, modality, venue, starts_on, ends_on, race_to, prize_places)
       VALUES (1, 'Torneo de Billar Navidad 2026', 'Bola 10', 'Motopsycho Workshop & Pub', '2026-12-04', '2026-12-20', 11, 3)`,
    );
    for (const [name, nickname, nationality] of SEMILLA) {
      run(
        "INSERT INTO jugador (name, nickname, nationality, active) VALUES (?, ?, ?, 1)",
        name,
        nickname,
        nationality,
      );
    }
    const ids = all<{ id: number }>("SELECT id FROM jugador WHERE active = 1 ORDER BY id").map(
      (row) => row.id,
    );
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const a = ids[i]!;
        const b = ids[j]!;
        run(
          `INSERT INTO serie (player_a, player_b, status, racks_a, racks_b)
           VALUES (?, ?, 'pendiente', 0, 0)`,
          Math.min(a, b),
          Math.max(a, b),
        );
      }
    }
  });
}

function estado() {
  const torneo = get<Torneo>("SELECT * FROM torneo WHERE id = 1");
  const jugadores = all<Jugador>("SELECT * FROM jugador ORDER BY id");
  const series = all<Serie>("SELECT * FROM serie ORDER BY id");
  const racks = all<Rack>("SELECT * FROM rack ORDER BY serie_id, n");
  return {
    torneo,
    jugadores,
    series,
    racks,
    ranking: ranking(jugadores, series),
  };
}

function dayKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function inTournament(iso: string, torneo: Torneo): boolean {
  const day = dayKey(iso);
  return day >= torneo.starts_on && day <= torneo.ends_on;
}

function overlaps(startIso: string, exceptId: number): boolean {
  const start = new Date(startIso).getTime();
  const end = start + BLOCK_MS;
  const rows = all<{ id: number; scheduled_start: string }>(
    `SELECT id, scheduled_start FROM serie
     WHERE status IN ('programado', 'en_curso') AND scheduled_start IS NOT NULL AND id != ?`,
    exceptId,
  );
  return rows.some((row) => {
    const other = new Date(row.scheduled_start).getTime();
    return start < other + BLOCK_MS && other < end;
  });
}

function liveId(): number | undefined {
  return get<{ id: number }>("SELECT id FROM serie WHERE status = 'en_curso'")?.id;
}

type Rol = "admin" | "operador";

function sessionRol(req: FastifyRequest): Rol | null {
  const token = req.cookies.pizarra;
  if (!token) return null;
  const row = get<{ role: string | null }>(
    "SELECT role FROM sesion WHERE id = ? AND expires_at > ?",
    token,
    new Date().toISOString(),
  );
  if (!row) return null;
  return row.role === "operador" ? "operador" : "admin";
}

function requireRol(req: FastifyRequest, reply: FastifyReply, permitido: Rol): boolean {
  const rol = sessionRol(req);
  if (rol !== permitido && !(permitido === "operador" && rol === "admin")) {
    const token = req.cookies.pizarra;
    reply.code(401).send({
      error: token ? "La sesión venció. Entra de nuevo" : "Entra para usar la mesa",
    });
    return false;
  }
  return true;
}

function requireAdmin(req: FastifyRequest, reply: FastifyReply): boolean {
  const rol = sessionRol(req);
  if (rol === "admin") return true;
  const token = req.cookies.pizarra;
  reply.code(401).send({
    error: rol === "operador"
      ? "Eso lo hace el administrador"
      : token
        ? "La sesión venció. Entra de nuevo"
        : "Entra como administrador",
  });
  return false;
}

function requireMesa(req: FastifyRequest, reply: FastifyReply): boolean {
  return requireRol(req, reply, "operador");
}

function serieOr404(id: number, reply: FastifyReply): Serie | undefined {
  const serie = get<Serie>("SELECT * FROM serie WHERE id = ?", id);
  if (!serie) reply.code(404).send({ error: "Esa serie no está en el rol" });
  return serie;
}

const hits = new Map<string, number[]>();
const rackHits = new Map<string, number[]>();

function pace(bucket: Map<string, number[]>, ip: string, max: number): boolean {
  const now = Date.now();
  const recent = (bucket.get(ip) ?? []).filter((stamp) => now - stamp < 60_000);
  if (recent.length >= max) {
    bucket.set(ip, recent);
    return true;
  }
  recent.push(now);
  bucket.set(ip, recent);
  return false;
}

function limited(ip: string): boolean {
  return pace(hits, ip, 12);
}

function limitedRack(ip: string): boolean {
  return pace(rackHits, ip, 40);
}

function anotarRack(id: number, winnerId: number, reply: FastifyReply): boolean {
  const serie = serieOr404(id, reply);
  if (!serie) return false;
  if (serie.status !== "en_curso") {
    reply.code(409).send({ error: "Abre la serie antes de anotar" });
    return false;
  }
  if (winnerId !== serie.player_a && winnerId !== serie.player_b) {
    reply.code(400).send({ error: "El rack es de uno de los dos" });
    return false;
  }
  const torneo = get<Torneo>("SELECT * FROM torneo WHERE id = 1")!;
  const racksA = serie.racks_a + (winnerId === serie.player_a ? 1 : 0);
  const racksB = serie.racks_b + (winnerId === serie.player_b ? 1 : 0);
  const n = (get<{ c: number }>("SELECT COUNT(*) AS c FROM rack WHERE serie_id = ?", id)?.c ?? 0) + 1;
  const done = racksA >= torneo.race_to || racksB >= torneo.race_to;
  tx(() => {
    run("INSERT INTO rack (serie_id, n, winner_id) VALUES (?, ?, ?)", id, n, winnerId);
    run(
      "UPDATE serie SET racks_a = ?, racks_b = ?, status = ?, winner_id = ? WHERE id = ?",
      racksA,
      racksB,
      done ? "finalizado" : "en_curso",
      done ? winnerId : null,
      id,
    );
  });
  return true;
}

function deshacerRack(id: number, reply: FastifyReply): boolean {
  const serie = serieOr404(id, reply);
  if (!serie) return false;
  const last = get<Rack>("SELECT * FROM rack WHERE serie_id = ? ORDER BY n DESC LIMIT 1", id);
  if (!last) {
    reply.code(409).send({ error: "Esta serie todavía no tiene racks" });
    return false;
  }
  const otra = liveId();
  if (serie.status === "finalizado" && otra && otra !== id) {
    reply.code(409).send({ error: "Hay otra serie en la mesa. Ciérrala antes de corregir esta" });
    return false;
  }
  if (serie.status !== "en_curso" && serie.status !== "finalizado") {
    reply.code(409).send({ error: "Esa serie no se puede corregir" });
    return false;
  }
  const racksA = serie.racks_a - (last.winner_id === serie.player_a ? 1 : 0);
  const racksB = serie.racks_b - (last.winner_id === serie.player_b ? 1 : 0);
  tx(() => {
    run("DELETE FROM rack WHERE id = ?", last.id);
    run(
      "UPDATE serie SET racks_a = ?, racks_b = ?, status = 'en_curso', winner_id = NULL WHERE id = ?",
      racksA,
      racksB,
      id,
    );
  });
  return true;
}

async function avisarSerie(id: number) {
  try {
    await sincronizarAvisoSerie(id, app.log);
  } catch (error) {
    app.log.error({ serieId: id, err: error }, "Falló el aviso de WhatsApp");
  }
}

async function avisarInicio(id: number) {
  try {
    await sincronizarAvisoInicio(id, app.log);
  } catch (error) {
    app.log.error({ serieId: id, err: error }, "Falló el aviso de inicio de la mesa");
  }
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function bodyOf(req: FastifyRequest): Record<string, unknown> {
  return req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
}

const app = Fastify({ logger: true });
await app.register(cookie);

app.get("/api/salud", async () => ({ ok: true }));

app.get("/api/estado", async (req) => {
  const data = estado();
  if (sessionRol(req)) return data;
  const series = data.series.filter(
    (serie) => serie.status === "en_curso" || serie.status === "programado" || serie.status === "finalizado",
  );
  const ids = new Set(series.map((serie) => serie.id));
  return {
    ...data,
    series,
    racks: data.racks.filter((rack) => ids.has(rack.serie_id)),
  };
});

app.post("/api/admin/entrar", async (req, reply) => {
  const body = bodyOf(req);
  const password = text(body.password, 200);
  const rol: Rol = text(body.rol, 20) === "operador" ? "operador" : "admin";
  const stored = rol === "operador"
    ? get<{ password_hash: string }>("SELECT password_hash FROM clave WHERE rol = 'operador'")
    : get<{ password_hash: string }>("SELECT password_hash FROM admin WHERE id = 1");
  if (!stored || !checkPassword(password, stored.password_hash)) {
    return reply.code(401).send({ error: "Clave incorrecta" });
  }
  const id = randomBytes(24).toString("hex");
  const expires = new Date(Date.now() + SESSION_MS).toISOString();
  run("INSERT INTO sesion (id, expires_at, role) VALUES (?, ?, ?)", id, expires, rol);
  reply.setCookie("pizarra", id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MS / 1000,
  });
  return { ok: true, rol };
});

app.post("/api/admin/salir", async (req, reply) => {
  const token = req.cookies.pizarra;
  if (token) run("DELETE FROM sesion WHERE id = ?", token);
  reply.clearCookie("pizarra", { path: "/" });
  return { ok: true };
});

app.get("/api/admin/yo", async (req, reply) => {
  const rol = sessionRol(req);
  if (!rol) {
    reply.code(401).send({ error: "Entra de nuevo" });
    return;
  }
  return { ok: true, rol };
});

app.patch("/api/admin/torneo", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const body = bodyOf(req);
  const name = text(body.name, 80);
  const modality = text(body.modality, 40);
  const venue = text(body.venue, 80);
  const startsOn = text(body.startsOn, 10);
  const endsOn = text(body.endsOn, 10);
  const raceTo = Number(body.raceTo);
  if (!name || !modality || !venue) {
    return reply.code(400).send({ error: "Faltan el nombre, la modalidad o la sede" });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn) || endsOn < startsOn) {
    return reply.code(400).send({ error: "Revisa las fechas del torneo" });
  }
  if (!Number.isInteger(raceTo) || raceTo < 1 || raceTo > 21) {
    return reply.code(400).send({ error: "La carrera va de 1 a 21 racks" });
  }
  if (liveId()) {
    return reply.code(409).send({ error: "Cierra la serie que está en la mesa antes de cambiar el torneo" });
  }
  run(
    `UPDATE torneo SET name = ?, modality = ?, venue = ?, starts_on = ?, ends_on = ?, race_to = ? WHERE id = 1`,
    name,
    modality,
    venue,
    startsOn,
    endsOn,
    raceTo,
  );
  return estado();
});

app.post("/api/admin/jugadores", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const body = bodyOf(req);
  const name = text(body.name, 80);
  const nickname = text(body.nickname, 40) || null;
  const nationality = text(body.nationality, 40) || null;
  if (!name && !nickname) return reply.code(400).send({ error: "Escribe un nombre o un apodo" });
  run(
    "INSERT INTO jugador (name, nickname, nationality, active) VALUES (?, ?, ?, 1)",
    name || nickname,
    nickname,
    nationality,
  );
  return estado();
});

app.patch("/api/admin/jugadores/:id", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const jugador = get<Jugador>("SELECT * FROM jugador WHERE id = ?", id);
  if (!jugador) return reply.code(404).send({ error: "Ese jugador no está" });
  const body = bodyOf(req);
  const name = text(body.name, 80);
  const nickname = text(body.nickname, 40) || null;
  const nationality = text(body.nationality, 40) || null;
  if (!name && !nickname) return reply.code(400).send({ error: "Escribe un nombre o un apodo" });
  run(
    "UPDATE jugador SET name = ?, nickname = ?, nationality = ? WHERE id = ?",
    name || nickname,
    nickname,
    nationality,
    id,
  );
  return estado();
});

app.post("/api/admin/rol", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const ids = all<{ id: number }>("SELECT id FROM jugador WHERE active = 1 ORDER BY id").map(
    (row) => row.id,
  );
  if (ids.length < 2) return reply.code(400).send({ error: "Hacen falta dos jugadores" });
  let created = 0;
  tx(() => {
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const a = Math.min(ids[i]!, ids[j]!);
        const b = Math.max(ids[i]!, ids[j]!);
        const exists = get("SELECT id FROM serie WHERE player_a = ? AND player_b = ?", a, b);
        if (exists) continue;
        run(
          `INSERT INTO serie (player_a, player_b, status, racks_a, racks_b) VALUES (?, ?, 'pendiente', 0, 0)`,
          a,
          b,
        );
        created += 1;
      }
    }
  });
  return { created, ...estado() };
});

app.post("/api/series/:id/pedir", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  if (limited(req.ip)) return reply.code(429).send({ error: "Espera un momento y vuelve a agendar la hora" });
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.status !== "pendiente" && serie.status !== "solicitado") {
    return reply.code(409).send({ error: "Esa serie ya tiene horario" });
  }
  const body = bodyOf(req);
  const playerId = Number(body.playerId);
  if (playerId !== serie.player_a && playerId !== serie.player_b) {
    return reply.code(400).send({ error: "Elige a uno de los dos jugadores de la serie" });
  }
  const start = typeof body.start === "string" ? body.start : "";
  const when = new Date(start);
  if (Number.isNaN(when.getTime())) return reply.code(400).send({ error: "Elige día y hora" });
  const torneo = get<Torneo>("SELECT * FROM torneo WHERE id = 1")!;
  const iso = when.toISOString();
  if (!inTournament(iso, torneo)) {
    return reply.code(400).send({ error: "Esa hora queda fuera de las fechas del torneo" });
  }
  if (overlaps(iso, id)) return reply.code(409).send({ error: "La mesa ya está ocupada a esa hora" });
  run(
    "UPDATE serie SET status = 'solicitado', proposed_start = ? WHERE id = ?",
    iso,
    id,
  );
  return estado();
});

app.post("/api/series/:id/rack", async (req, reply) => {
  if (!requireMesa(req, reply)) return;
  if (limitedRack(req.ip)) return reply.code(429).send({ error: "Espera un momento para anotar otro rack" });
  const id = Number((req.params as { id: string }).id);
  if (!anotarRack(id, Number(bodyOf(req).winnerId), reply)) return;
  await avisarInicio(id);
  await avisarSerie(id);
  return estado();
});

app.post("/api/series/:id/deshacer", async (req, reply) => {
  if (!requireMesa(req, reply)) return;
  if (limitedRack(req.ip)) return reply.code(429).send({ error: "Espera un momento para corregir el marcador" });
  const id = Number((req.params as { id: string }).id);
  if (!deshacerRack(id, reply)) return;
  await avisarInicio(id);
  await avisarSerie(id);
  return estado();
});

app.post("/api/admin/series/:id/programar", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  const racks = serie.racks_a + serie.racks_b;
  if ((serie.status === "finalizado" || serie.status === "no_presentado") && racks > 0) {
    return reply.code(409).send({ error: "Quita el resultado antes de mover esta serie" });
  }
  const body = bodyOf(req);
  const start = typeof body.start === "string" && body.start ? body.start : serie.proposed_start;
  if (!start) return reply.code(400).send({ error: "Elige día y hora" });
  const when = new Date(start);
  if (Number.isNaN(when.getTime())) return reply.code(400).send({ error: "Elige día y hora" });
  const torneo = get<Torneo>("SELECT * FROM torneo WHERE id = 1")!;
  const iso = when.toISOString();
  if (!inTournament(iso, torneo)) {
    return reply.code(400).send({ error: "Esa hora queda fuera de las fechas del torneo" });
  }
  if (overlaps(iso, id)) return reply.code(409).send({ error: "La mesa ya está ocupada a esa hora" });
  if (serie.status === "en_curso") {
    run("UPDATE serie SET scheduled_start = ? WHERE id = ?", iso, id);
  } else {
    run(
      "UPDATE serie SET status = 'programado', scheduled_start = ?, proposed_start = NULL, winner_id = NULL WHERE id = ?",
      iso,
      id,
    );
  }
  await avisarSerie(id);
  return estado();
});

app.post("/api/admin/series/:id/cancelar", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.racks_a + serie.racks_b > 0) {
    return reply.code(409).send({ error: "Hay racks anotados. Deshazlos antes de cancelar la hora" });
  }
  if (serie.status === "finalizado") {
    return reply.code(409).send({ error: "Quita el resultado antes de cancelar la serie" });
  }
  run(
    "UPDATE serie SET status = 'pendiente', proposed_start = NULL, scheduled_start = NULL, winner_id = NULL WHERE id = ?",
    id,
  );
  return estado();
});

app.post("/api/admin/series/:id/sacar", async (req, reply) => {
  if (!requireMesa(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.status !== "en_curso") {
    return reply.code(409).send({ error: "Esa serie no está en la mesa" });
  }
  if (serie.racks_a + serie.racks_b > 0) {
    return reply.code(409).send({ error: "Deshaz los racks antes de sacarla de la mesa" });
  }
  const status = serie.scheduled_start ? "programado" : "pendiente";
  run("UPDATE serie SET status = ?, winner_id = NULL WHERE id = ?", status, id);
  olvidarAvisoInicio(id);
  return estado();
});

app.post("/api/admin/series/:id/eliminar", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.racks_a + serie.racks_b > 0) {
    return reply.code(409).send({ error: "Tiene racks anotados. Deshazlos antes de eliminarla" });
  }
  tx(() => {
    run("DELETE FROM aviso_whatsapp WHERE serie_id = ?", id);
    run("DELETE FROM aviso_inicio_whatsapp WHERE serie_id = ?", id);
    run("DELETE FROM rack WHERE serie_id = ?", id);
    run("DELETE FROM serie WHERE id = ?", id);
  });
  olvidarAviso(id);
  olvidarAvisoInicio(id);
  return estado();
});

app.post("/api/admin/series/:id/rechazar", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.status !== "solicitado" && serie.status !== "programado") {
    return reply.code(409).send({ error: "Esa serie no tiene una hora por quitar" });
  }
  run(
    "UPDATE serie SET status = 'pendiente', proposed_start = NULL, scheduled_start = NULL WHERE id = ?",
    id,
  );
  return estado();
});

app.post("/api/admin/series/:id/abrir", async (req, reply) => {
  if (!requireMesa(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.status !== "programado" && serie.status !== "pendiente" && serie.status !== "solicitado") {
    return reply.code(409).send({ error: "Esa serie no se puede abrir" });
  }
  const otra = liveId();
  if (otra && otra !== id) {
    return reply.code(409).send({ error: "Ya hay una serie en la mesa. Ciérrala antes de abrir otra" });
  }
  run("UPDATE serie SET status = 'en_curso' WHERE id = ?", id);
  await avisarInicio(id);
  return estado();
});

app.post("/api/admin/series/:id/rack", async (req, reply) => {
  if (!requireMesa(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  if (!anotarRack(id, Number(bodyOf(req).winnerId), reply)) return;
  await avisarInicio(id);
  await avisarSerie(id);
  return estado();
});

app.post("/api/admin/series/:id/deshacer", async (req, reply) => {
  if (!requireMesa(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  if (!deshacerRack(id, reply)) return;
  await avisarInicio(id);
  await avisarSerie(id);
  return estado();
});

app.post("/api/admin/series/:id/cerrar", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.status !== "en_curso") return reply.code(409).send({ error: "La serie no está en la mesa" });
  if (serie.racks_a === serie.racks_b) {
    return reply.code(409).send({ error: "Están iguales. Anota un rack o márcala como no presentada" });
  }
  const winnerId = serie.racks_a > serie.racks_b ? serie.player_a : serie.player_b;
  run("UPDATE serie SET status = 'finalizado', winner_id = ? WHERE id = ?", winnerId, id);
  await avisarSerie(id);
  return estado();
});

app.post("/api/admin/series/:id/resultado", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.status === "en_curso") {
    return reply.code(409).send({ error: "Esa serie está en la mesa. Ciérrala con el marcador" });
  }
  const winnerId = Number(bodyOf(req).winnerId);
  if (!winnerId) {
    if (serie.racks_a + serie.racks_b > 0) {
      return reply.code(409).send({ error: "Ya hay racks anotados. Deshazlos antes de quitar el resultado" });
    }
    const status = serie.scheduled_start ? "programado" : "pendiente";
    run("UPDATE serie SET status = ?, winner_id = NULL WHERE id = ?", status, id);
    await avisarSerie(id);
    return estado();
  }
  if (winnerId !== serie.player_a && winnerId !== serie.player_b) {
    return reply.code(400).send({ error: "El ganador es uno de los dos" });
  }
  run("UPDATE serie SET status = 'finalizado', winner_id = ? WHERE id = ?", winnerId, id);
  await avisarSerie(id);
  return estado();
});

app.post("/api/admin/series/:id/ausente", async (req, reply) => {
  if (!requireAdmin(req, reply)) return;
  const id = Number((req.params as { id: string }).id);
  const serie = serieOr404(id, reply);
  if (!serie) return;
  if (serie.racks_a + serie.racks_b > 0) {
    return reply.code(409).send({ error: "Ya hay racks anotados. Deshazlos o cierra con el marcador" });
  }
  if (serie.status === "finalizado" || serie.status === "no_presentado") {
    return reply.code(409).send({ error: "Esa serie ya está cerrada" });
  }
  run(
    "UPDATE serie SET status = 'no_presentado', proposed_start = NULL, winner_id = NULL WHERE id = ?",
    id,
  );
  return estado();
});

if (process.env.NODE_ENV === "production") {
  await app.register(fastifyStatic, { root: join(process.cwd(), "dist") });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api")) return reply.code(404).send({ error: "No existe" });
    return reply.sendFile("index.html");
  });
}

function loadEnv() {
  let text = "";
  try {
    text = readFileSync(".env", "utf8");
  } catch {
    return;
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (process.env[key] !== undefined) continue;
    process.env[key] = trimmed.slice(eq + 1).trim();
  }
}

loadEnv();
migrate();
seed();

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || "127.0.0.1";
await app.listen({ port, host });
