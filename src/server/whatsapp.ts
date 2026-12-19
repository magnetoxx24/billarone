import { apodo, nombre, type Jugador } from "./ranking.ts";

const GRUPO_POR_DEFECTO = "Torneo Navideño";

export type AvisoSerie = {
  torneo: string;
  modalidad: string;
  sede: string;
  ganador: Jugador;
  rival: Jugador;
  racksGanador: number;
  racksRival: number;
  correccion: boolean;
};

export type AvisoInicio = {
  torneo: string;
  modalidad: string;
  sede: string;
  jugadorA: Jugador;
  jugadorB: Jugador;
};

export type GrupoWhatsApp = {
  id: string;
  nombre: string;
};

type FetchLike = typeof fetch;

function env(name: string): string {
  return (process.env[name] || "").trim();
}

export function whatsappListo(): boolean {
  return Boolean(baseUrl() && env("WAHA_API_KEY"));
}

export function normalizarNombre(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function textoDe(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function idDeGrupo(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (!raw || typeof raw !== "object") return "";
  const row = raw as Record<string, unknown>;
  const directo = textoDe(row._serialized) || textoDe(row.id);
  if (directo) return directo;
  if (row.id && typeof row.id === "object") return idDeGrupo(row.id);
  return "";
}

export function nombreDeGrupo(raw: unknown): string {
  if (!raw || typeof raw !== "object") return "";
  const row = raw as Record<string, unknown>;
  return textoDe(row.name) || textoDe(row.subject) || textoDe(row.nombre);
}

export function gruposDesdeRespuesta(body: unknown): GrupoWhatsApp[] {
  const lista = Array.isArray(body)
    ? body
    : body && typeof body === "object" && Array.isArray((body as { groups?: unknown }).groups)
      ? (body as { groups: unknown[] }).groups
      : [];
  const grupos: GrupoWhatsApp[] = [];
  for (const item of lista) {
    const id = idDeGrupo(item && typeof item === "object" ? (item as { id?: unknown }).id ?? item : item);
    const nombreGrupo = nombreDeGrupo(item);
    if (!id.endsWith("@g.us") || !nombreGrupo) continue;
    grupos.push({ id, nombre: nombreGrupo });
  }
  return grupos;
}

export function elegirGrupo(grupos: GrupoWhatsApp[], buscado: string): GrupoWhatsApp | undefined {
  const clave = normalizarNombre(buscado);
  const exactos = grupos.filter((grupo) => normalizarNombre(grupo.nombre) === clave);
  if (exactos.length === 1) return exactos[0];
  if (exactos.length > 1) return undefined;
  const parciales = grupos.filter((grupo) => normalizarNombre(grupo.nombre).includes(clave));
  return parciales.length === 1 ? parciales[0] : undefined;
}

function cartelJugador(jugador: Jugador): string {
  const nick = apodo(jugador);
  const base = nombre(jugador);
  return nick ? `${base} (${nick})` : base;
}

export function urlPizarra(): string {
  const configured = env("PUBLIC_URL").replace(/\/$/, "");
  return configured || "https://billarone.app";
}

function lineaPizarra(): string {
  return `Pizarra y resultados: ${urlPizarra()}`;
}

function detalleTorneo(modalidad: string, sede: string): string {
  return [modalidad, sede].filter(Boolean).join(" · ");
}

export function textoAviso(aviso: AvisoSerie): string {
  const lineas = [
    aviso.correccion ? "*Corrección de resultado*" : `*${aviso.torneo}*`,
    `Ganó *${cartelJugador(aviso.ganador)}*`,
  ];
  if (aviso.racksGanador + aviso.racksRival > 0) {
    lineas.push(`${aviso.racksGanador} — ${aviso.racksRival} contra ${cartelJugador(aviso.rival)}`);
  } else {
    lineas.push(`contra ${cartelJugador(aviso.rival)}`);
  }
  const detalle = detalleTorneo(aviso.modalidad, aviso.sede);
  if (detalle) lineas.push(detalle);
  lineas.push(lineaPizarra());
  return lineas.join("\n");
}

export function textoInicioMesa(aviso: AvisoInicio): string {
  const lineas = [
    `*${aviso.torneo}*`,
    "Empieza la mesa",
    `*${cartelJugador(aviso.jugadorA)}* vs *${cartelJugador(aviso.jugadorB)}*`,
  ];
  const detalle = detalleTorneo(aviso.modalidad, aviso.sede);
  if (detalle) lineas.push(detalle);
  lineas.push(lineaPizarra());
  return lineas.join("\n");
}

function headers(): Record<string, string> {
  return {
    Accept: "application/json",
    "Content-Type": "application/json",
    "X-Api-Key": env("WAHA_API_KEY"),
  };
}

function baseUrl(): string {
  const configured = env("WAHA_URL").replace(/\/$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV === "production" && env("WAHA_API_KEY")) {
    return "http://host.docker.internal:3001";
  }
  return "";
}

function sesion(): string {
  return env("WAHA_SESSION") || "default";
}

async function pedir(fetchImpl: FetchLike, url: string, init?: RequestInit): Promise<unknown> {
  const respuesta = await fetchImpl(url, {
    ...init,
    headers: { ...headers(), ...(init?.headers || {}) },
    signal: AbortSignal.timeout(15_000),
  });
  const cuerpo = await respuesta.text();
  if (!respuesta.ok) {
    throw new Error(`WAHA ${respuesta.status}: ${cuerpo.slice(0, 180)}`);
  }
  if (!cuerpo) return null;
  try {
    return JSON.parse(cuerpo) as unknown;
  } catch {
    return cuerpo;
  }
}

export async function listarGrupos(fetchImpl: FetchLike = fetch): Promise<GrupoWhatsApp[]> {
  const grupos: GrupoWhatsApp[] = [];
  const vistos = new Set<string>();
  for (let offset = 0; offset < 1000; offset += 100) {
    const url = `${baseUrl()}/api/${encodeURIComponent(sesion())}/groups?limit=100&offset=${offset}&exclude=participants`;
    const pagina = gruposDesdeRespuesta(await pedir(fetchImpl, url));
    let nuevos = 0;
    for (const grupo of pagina) {
      if (vistos.has(grupo.id)) continue;
      vistos.add(grupo.id);
      grupos.push(grupo);
      nuevos += 1;
    }
    if (pagina.length < 100 || nuevos === 0) break;
  }
  return grupos;
}

let grupoCache = "";

export function olvidarGrupo() {
  grupoCache = "";
}

export async function resolverGrupo(fetchImpl: FetchLike = fetch): Promise<string> {
  const fijo = env("WA_TORNEO_GROUP_ID");
  if (fijo) return fijo;
  if (grupoCache) return grupoCache;
  const buscado = env("WA_TORNEO_GROUP_NAME") || GRUPO_POR_DEFECTO;
  const grupo = elegirGrupo(await listarGrupos(fetchImpl), buscado);
  if (!grupo) {
    throw new Error(`No encontré un solo grupo de WhatsApp llamado ${buscado}`);
  }
  grupoCache = grupo.id;
  return grupo.id;
}

export async function enviarTexto(chatId: string, text: string, fetchImpl: FetchLike = fetch): Promise<void> {
  await pedir(fetchImpl, `${baseUrl()}/api/sendText`, {
    method: "POST",
    body: JSON.stringify({
      session: sesion(),
      chatId,
      text,
    }),
  });
}
