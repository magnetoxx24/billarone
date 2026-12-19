import { get, run } from "./db.ts";
import { type Jugador, type Serie } from "./ranking.ts";
import {
  enviarTexto,
  olvidarGrupo,
  resolverGrupo,
  textoAviso,
  textoInicioMesa,
  whatsappListo,
} from "./whatsapp.ts";

type TorneoAviso = {
  name: string;
  modality: string;
  venue: string;
};

type Log = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
};

function huella(serie: Serie): string {
  return `${serie.winner_id}:${serie.racks_a}:${serie.racks_b}`;
}

function jugador(id: number): Jugador | undefined {
  return get<Jugador>("SELECT * FROM jugador WHERE id = ?", id);
}

export function olvidarAviso(serieId: number) {
  run("DELETE FROM aviso_whatsapp WHERE serie_id = ?", serieId);
}

export function olvidarAvisoInicio(serieId: number) {
  run("DELETE FROM aviso_inicio_whatsapp WHERE serie_id = ?", serieId);
}

async function publicar(texto: string, log: Log, meta: Record<string, unknown>, fallo: string): Promise<boolean> {
  let ultimo: unknown;
  for (let intento = 1; intento <= 2; intento += 1) {
    try {
      const chatId = await resolverGrupo();
      await enviarTexto(chatId, texto);
      log.info({ ...meta, chatId }, "Aviso de serie enviado a WhatsApp");
      return true;
    } catch (error) {
      ultimo = error;
      olvidarGrupo();
      log.warn({ ...meta, intento, err: error }, "No se pudo enviar el aviso de la serie");
    }
  }
  log.error({ ...meta, err: ultimo }, fallo);
  return false;
}

export async function sincronizarAvisoInicio(serieId: number, log: Log): Promise<void> {
  const serie = get<Serie>("SELECT * FROM serie WHERE id = ?", serieId);
  if (!serie) {
    olvidarAvisoInicio(serieId);
    return;
  }
  if (serie.status !== "en_curso") return;
  if (!whatsappListo()) return;

  const previo = get<{ serie_id: number }>("SELECT serie_id FROM aviso_inicio_whatsapp WHERE serie_id = ?", serieId);
  if (previo) return;

  const jugadorA = jugador(serie.player_a);
  const jugadorB = jugador(serie.player_b);
  const torneo = get<TorneoAviso>("SELECT name, modality, venue FROM torneo WHERE id = 1");
  if (!jugadorA || !jugadorB || !torneo) {
    log.warn({ serieId }, "No pude armar el aviso de inicio de la mesa");
    return;
  }

  const texto = textoInicioMesa({
    torneo: torneo.name,
    modalidad: torneo.modality,
    sede: torneo.venue,
    jugadorA,
    jugadorB,
  });

  if (!(await publicar(texto, log, { serieId }, "El grupo de WhatsApp no recibió el inicio de la mesa"))) {
    return;
  }
  run(
    `INSERT INTO aviso_inicio_whatsapp (serie_id, enviado_at) VALUES (?, ?)
     ON CONFLICT(serie_id) DO UPDATE SET enviado_at = excluded.enviado_at`,
    serieId,
    new Date().toISOString(),
  );
}

export async function sincronizarAvisoSerie(serieId: number, log: Log): Promise<void> {
  const serie = get<Serie>("SELECT * FROM serie WHERE id = ?", serieId);
  if (!serie || serie.status !== "finalizado" || !serie.winner_id) {
    olvidarAviso(serieId);
    return;
  }
  if (!whatsappListo()) return;

  const marca = huella(serie);
  const previo = get<{ huella: string }>("SELECT huella FROM aviso_whatsapp WHERE serie_id = ?", serieId);
  if (previo?.huella === marca) return;

  const ganador = jugador(serie.winner_id);
  const rivalId = serie.winner_id === serie.player_a ? serie.player_b : serie.player_a;
  const rival = jugador(rivalId);
  const torneo = get<TorneoAviso>("SELECT name, modality, venue FROM torneo WHERE id = 1");
  if (!ganador || !rival || !torneo) {
    log.warn({ serieId }, "No pude armar el aviso de la serie");
    return;
  }

  const racksGanador = serie.winner_id === serie.player_a ? serie.racks_a : serie.racks_b;
  const racksRival = serie.winner_id === serie.player_a ? serie.racks_b : serie.racks_a;
  const texto = textoAviso({
    torneo: torneo.name,
    modalidad: torneo.modality,
    sede: torneo.venue,
    ganador,
    rival,
    racksGanador,
    racksRival,
    correccion: Boolean(previo),
  });

  if (!(await publicar(texto, log, { serieId }, "El grupo de WhatsApp no recibió el resultado"))) {
    return;
  }
  run(
    `INSERT INTO aviso_whatsapp (serie_id, huella, enviado_at) VALUES (?, ?, ?)
     ON CONFLICT(serie_id) DO UPDATE SET huella = excluded.huella, enviado_at = excluded.enviado_at`,
    serieId,
    marca,
    new Date().toISOString(),
  );
}
