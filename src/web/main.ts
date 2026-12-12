import { apodo, nombre, type Jugador, type Serie } from "../server/ranking.ts";

const TZ = "America/Santo_Domingo";

type Torneo = {
  name: string;
  modality: string;
  venue: string;
  starts_on: string;
  ends_on: string;
  race_to: number;
  prize_places: number;
};

type Rack = { id: number; serie_id: number; n: number; winner_id: number };
type Fila = Jugador & { won: number; diff: number; played: number; pending: number; racksFor: number; racksAgainst: number };

type Estado = {
  torneo: Torneo;
  jugadores: Jugador[];
  series: Serie[];
  racks: Rack[];
  ranking: Fila[];
};

type Vista = "pizarra" | "ranking" | "calendario" | "pedir" | "serie" | "admin";

const app = document.querySelector("#app") as HTMLElement;
let estado: Estado | null = null;
let rol: "" | "admin" | "operador" = "";
let pedirOperador = false;

function esAdmin(): boolean {
  return rol === "admin";
}

function enMesa(): boolean {
  return rol === "admin" || rol === "operador";
}
let error = "";
let note = "";
let foco = 0;
let rival = 0;
let filtro = 0;
let snapshot = "";
let anotando = false;
let cintaPaso = 0;
let marco: { id: number; a: number; b: number } | null = null;

const figuraTiro = `<span class="tiro" aria-hidden="true"><svg class="figura" viewBox="0 0 640 300"><g fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"><rect x="18" y="22" width="604" height="256" rx="36"/><rect x="50" y="54" width="540" height="192" rx="16"/></g><g fill="currentColor"><circle cx="42" cy="46" r="16"/><circle cx="320" cy="34" r="14"/><circle cx="598" cy="46" r="16"/><circle cx="42" cy="254" r="16"/><circle cx="320" cy="266" r="14"/><circle cx="598" cy="254" r="16"/></g><g class="tiro-taco" fill="none" stroke="currentColor" stroke-width="14" stroke-linecap="round"><line x1="118" y1="118" x2="360" y2="96"/><line x1="104" y1="200" x2="372" y2="172"/></g><circle class="tiro-bola" cx="188" cy="158" r="18" fill="none" stroke="currentColor" stroke-width="12"/><path d="M408 150 530 96 530 204 Z" fill="none" stroke="currentColor" stroke-width="12" stroke-linejoin="round"/><g fill="currentColor"><circle cx="440" cy="150" r="12"/><circle cx="468" cy="134" r="12"/><circle cx="468" cy="166" r="12"/><circle cx="496" cy="118" r="12"/><circle cx="496" cy="150" r="12"/><circle cx="496" cy="182" r="12"/></g></svg></span>`;
let pantalla: { released: boolean; release: () => Promise<void> } | null = null;

const PATROCINIOS = ["ND Technologies DR", "InterneX", "Motopsycho Workshop & Pub"];

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
  );
}

function vista(): { name: Vista; id: number } {
  const hash = location.hash.replace(/^#\/?/, "");
  if (hash.startsWith("serie/")) return { name: "serie", id: Number(hash.split("/")[1]) };
  if (hash === "agendar" || hash === "pedir") return { name: "pedir", id: 0 };
  if (hash === "ranking" || hash === "calendario" || hash === "admin") {
    return { name: hash, id: 0 };
  }
  return { name: "pizarra", id: 0 };
}

function jugador(id: number): Jugador {
  return estado!.jugadores.find((item) => item.id === id) ?? {
    id,
    name: "Jugador",
    nickname: null,
    nationality: null,
    active: 1,
  };
}

function linea(p: Jugador): string {
  const nick = apodo(p);
  return nick ? `${esc(nombre(p))} (${esc(nick)})` : esc(nombre(p));
}

function cartel(p: Jugador): string {
  const nick = apodo(p);
  if (nick) return nick;
  return nombre(p).split(/\s+/)[0] || nombre(p);
}

function nombreCinta(p: Jugador): string {
  return apodo(p) || nombre(p);
}

function horaCinta(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: TZ,
  }).formatToParts(new Date(iso));
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("hour")}:${pick("minute")}${pick("dayPeriod").toLowerCase().replace(/\./g, "")}`;
}

function fechaCinta(iso: string): string {
  const parts = new Intl.DateTimeFormat("es-DO", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: TZ,
  }).formatToParts(new Date(iso));
  const pick = (type: string) => (parts.find((part) => part.type === type)?.value ?? "").replace(/\./g, "").toLowerCase();
  return `${pick("weekday")} ${pick("day")} ${pick("month")}, ${horaCinta(iso)}`;
}

function frasesCinta(actual: Serie): string[] {
  const proximas = estado!.series
    .filter((serie) => serie.status === "programado" && serie.scheduled_start && serie.id !== actual.id)
    .sort((a, b) => (a.scheduled_start ?? "").localeCompare(b.scheduled_start ?? ""));
  const lista = proximas
    .map((serie) => `${nombreCinta(jugador(serie.player_a))} Vs. ${nombreCinta(jugador(serie.player_b))} ${fechaCinta(serie.scheduled_start ?? "")}`)
    .join(", ");
  return [
    lista ? `Próximas Series: ${lista}` : "Próximas Series: al terminar esta",
    `Nuestros Patrocinadores: ${PATROCINIOS.join(", ")}`,
  ];
}

function ritmoCinta(nodo: HTMLElement) {
  const ventana = nodo.parentElement;
  if (!ventana) return;
  nodo.style.animation = "none";
  const desde = ventana.clientWidth;
  const hasta = -Math.ceil(nodo.scrollWidth);
  const segundos = Math.max(12, Math.round((desde - hasta) / 80));
  nodo.style.setProperty("--cinta-desde", `${desde}px`);
  nodo.style.setProperty("--cinta-hasta", `${hasta}px`);
  void nodo.offsetWidth;
  nodo.style.animation = `cinta-corre ${segundos}s linear 1 both`;
}

function cuando(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("es-DO", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: TZ,
  }).format(new Date(iso));
}

function dia(iso: string): string {
  return new Intl.DateTimeFormat("es-DO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: TZ,
  }).format(new Date(iso));
}

function toInput(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}T${pick("hour")}:${pick("minute")}`;
}

function fromInput(value: string): string {
  return new Date(`${value}:00-04:00`).toISOString();
}

function icon(path: string): string {
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">${path}</svg>`;
}

const bolaOcho = `<svg class="bola" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#111"/><circle cx="12" cy="12" r="4.3" fill="#fff"/><text x="12" y="13.7" text-anchor="middle" font-size="6.4" font-family="Arial Black, Arial" fill="#111">8</text></svg>`;

const icons = {
  pizarra: icon('<circle cx="8" cy="15" r="3.4"/><path d="M10.4 12.6 20 4"/><path d="M16.5 4H20v3.5"/>'),
  ranking: icon('<path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H5.5A2.5 2.5 0 0 0 8 9M16 6h2.5A2.5 2.5 0 0 1 16 9"/><path d="M12 13v2M9 20h6M10 15h4v5"/>'),
  calendario: icon('<rect x="4" y="5" width="16" height="15"/><path d="M4 10h16M8 3v4M16 3v4"/><circle cx="12" cy="15.5" r="1.6" fill="currentColor" stroke="none"/>'),
  pedir: icon('<circle cx="12" cy="13" r="6"/><path d="M12 10v3l2 1.5"/><circle cx="18.5" cy="6.5" r="2.2" fill="currentColor" stroke="none"/>'),
};

function nav(actual: Vista): string {
  const item = (id: Vista, label: string) => {
    const href = id === "pizarra" ? "#/" : id === "pedir" ? "#/agendar" : `#/${id}`;
    return `<a href="${href}" ${actual === id ? 'aria-current="page"' : ""}>${icons[id]}<span>${label}</span></a>`;
  };
  const extra = esAdmin() ? `${item("calendario", "Calendario")}${item("pedir", "Agendar")}` : "";
  return `<nav class="nav">${item("pizarra", "Pizarra")}${item("ranking", "Ranking")}${extra}</nav>`;
}

function chrome(body: string, actual: Vista): string {
  const torneo = estado!.torneo;
  return `
    <header class="top">
      <a href="#/" aria-label="M24 Billar"><img src="/simbolo.svg" alt="" width="44" height="44"></a>
      <div class="entradas">
        <a class="oplink" id="ir-operador" href="#/admin">Operador</a>
        <a class="adminlink" href="#/admin">Admin</a>
      </div>
      <div class="banner">
        <p class="title">${esc(torneo.name)}</p>
        <p class="sub">Modalidad ${esc(torneo.modality)}</p>
        <p class="sub">Se juega serie a ${torneo.race_to} ${torneo.race_to === 1 ? "rack" : "racks"}</p>
      </div>
    </header>
    <div class="rule"></div>
    <main>
      ${error ? `<p class="alert" role="alert">${esc(error)}</p>` : ""}
      ${note ? `<p class="note" role="status">${esc(note)}</p>` : ""}
      ${body}
    </main>
    ${nav(actual)}
  `;
}

function filaSerie(serie: Serie): string {
  const hora = serie.scheduled_start || serie.proposed_start;
  const huboRacks = serie.racks_a + serie.racks_b > 0;
  const cerrada = serie.status === "finalizado" && Boolean(serie.winner_id);
  const jugadorFila = (id: number, racks: number) => {
    const gano = cerrada && serie.winner_id === id;
    const clase = gano ? "vence" : cerrada && huboRacks ? "cede" : "";
    const puntos = huboRacks ? `<b>${racks}</b>` : "";
    const sello = gano ? "<em>Ganó</em>" : "";
    return `<p class="${clase}"><span>${linea(jugador(id))}</span>${puntos}${sello}</p>`;
  };
  return `<a class="row hora" href="#/serie/${serie.id}">
    <span class="pos">${hora ? esc(new Intl.DateTimeFormat("es-DO", { hour: "numeric", minute: "2-digit", timeZone: TZ }).format(new Date(hora))) : ""}</span>
    <span class="stack">${jugadorFila(serie.player_a, serie.racks_a)}${jugadorFila(serie.player_b, serie.racks_b)}</span>
  </a>`;
}

function claveDia(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function veces(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

function balance(id: number): string {
  const won = estado!.ranking.find((fila) => fila.id === id)?.won ?? 0;
  const lost = estado!.series.filter(
    (serie) =>
      serie.status === "finalizado" &&
      (serie.player_a === id || serie.player_b === id) &&
      serie.winner_id !== id,
  ).length;
  return `${veces(won, "ganada", "ganadas")}, ${veces(lost, "perdida", "perdidas")}`;
}

const VISTA_GANADOR = "billar-celebrada";
let fiestaId = 0;

function ganadorVisto(id: number): boolean {
  try {
    return sessionStorage.getItem(VISTA_GANADOR) === String(id);
  } catch {
    return false;
  }
}

function marcarGanadorVisto(id: number) {
  try {
    sessionStorage.setItem(VISTA_GANADOR, String(id));
  } catch {
    /* la pantalla sigue aunque el navegador bloquee el almacenamiento */
  }
}

function serieEnTablero(): { serie: Serie; viva: boolean } | null {
  const live = estado!.series.find((serie) => serie.status === "en_curso");
  if (live) return { serie: live, viva: true };
  const hoy = claveDia(new Date().toISOString());
  const ultimo = new Map<number, number>();
  for (const rack of estado!.racks) {
    ultimo.set(rack.serie_id, Math.max(ultimo.get(rack.serie_id) ?? 0, rack.id));
  }
  const cerradas = estado!.series.filter((serie) => {
    if (serie.status !== "finalizado" || !serie.winner_id) return false;
    if (serie.racks_a + serie.racks_b === 0) return false;
    return !serie.scheduled_start || claveDia(serie.scheduled_start) === hoy;
  });
  cerradas.sort((a, b) => (ultimo.get(b.id) ?? 0) - (ultimo.get(a.id) ?? 0));
  const ultima = cerradas[0];
  if (!ultima || ganadorVisto(ultima.id)) return null;
  return { serie: ultima, viva: false };
}

function prepararFiesta() {
  const puesta = serieEnTablero();
  if (!puesta || puesta.viva || fiestaId === puesta.serie.id) return;
  const id = puesta.serie.id;
  fiestaId = id;
  window.setTimeout(() => {
    if (fiestaId !== id) return;
    marcarGanadorVisto(id);
    fiestaId = 0;
    dibujar();
  }, 7000);
}

function fuegos(): string {
  const colores = ["#fff", "#ff4d1c", "#ff2f86", "#ffe566", "#3a4f9c", "#7dae3a"];
  const piezas = Array.from({ length: 28 }, (_, i) => {
    const ang = (Math.PI * 2 * i) / 28;
    const dist = 110 + (i % 6) * 32;
    const x = Math.round(Math.cos(ang) * dist);
    const y = Math.round(Math.sin(ang) * dist);
    const color = colores[i % colores.length];
    const delay = ((i % 5) * 0.04).toFixed(2);
    const ancho = 10 + (i % 3) * 4;
    const alto = i % 2 === 0 ? ancho : Math.round(ancho * 0.55);
    return `<i style="--x:${x}px;--y:${y}px;--c:${color};--d:${delay}s;width:${ancho}px;height:${alto}px"></i>`;
  }).join("");
  return `<span class="fuegos" aria-hidden="true">${piezas}</span>`;
}

function tablero(serie: Serie, viva: boolean, corto = false): string {
  const a = jugador(serie.player_a);
  const b = jugador(serie.player_b);
  const mitad = (lado: "azul" | "verde", persona: Jugador, racks: number, gano: boolean) => {
    const cuerpo = `<span class="nombre">${esc(cartel(persona))}</span><span class="puntos">${racks}</span>`;
    const tacto = viva && enMesa()
      ? `<button class="tacto" type="button" data-anotar="${serie.id}" data-winner="${persona.id}" aria-label="Rack para ${esc(nombre(persona))}">${cuerpo}</button>`
      : `<div class="tacto">${cuerpo}</div>`;
    return `<div class="mitad ${lado}${gano ? " gano" : ""}">${tacto}${figuraTiro}</div>`;
  };
  const jugados = estado!.racks
    .filter((rack) => rack.serie_id === serie.id)
    .sort((x, y) => x.n - y.n);
  const casillas = jugados
    .map((rack) => {
      const deA = rack.winner_id === a.id;
      return `<li class="${deA ? "azul" : "verde"}" aria-label="Rack ${rack.n}, ${esc(nombre(jugador(rack.winner_id)))}">${rack.n}</li>`;
    })
    .join("");
  const deshacer = enMesa() && jugados.length > 0
    ? `<button class="circulo" type="button" data-corregir="${serie.id}" aria-label="Deshacer el último rack"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg></button>`
    : "";
  const corona = !viva && serie.winner_id
    ? `<p class="corona">${fuegos()}<span class="corona-texto">Ganó ${esc(cartel(jugador(serie.winner_id)))}</span></p>`
    : "";
  const franja = casillas || corona
    ? `<div class="franja">${corona}<ol class="casillas" aria-label="Racks jugados, en orden">${casillas}</ol>${deshacer}</div>`
    : "";
  const sacar = viva && enMesa() && jugados.length === 0
    ? `<p class="bajo-split"><button class="texty" type="button" data-sacar="${serie.id}">Sacar de la mesa</button></p>`
    : "";
  const frases = corto ? [] : frasesCinta(serie);
  const cinta = frases.length
    ? `<p class="cinta" aria-hidden="true"><span class="cinta-marca">${bolaOcho}<span>Billar</span></span><span class="cinta-ventana"><span class="cinta-pista" id="cinta-texto">${esc(frases[cintaPaso % frases.length] ?? "")}</span></span></p>`
    : "";
  return `<section class="split${viva ? "" : " cerrado"}${corto ? " corto" : ""}${franja ? " con-franja" : ""}${cinta ? " con-cinta" : ""}" aria-live="polite">${mitad("azul", a, serie.racks_a, !viva && serie.winner_id === a.id)}${franja}${mitad("verde", b, serie.racks_b, !viva && serie.winner_id === b.id)}${cinta}</section>${sacar}`;
}

function pizarra(): string {
  const puesta = serieEnTablero();
  const live = puesta?.viva ? puesta.serie : undefined;
  const ancla = live?.scheduled_start ? claveDia(live.scheduled_start) : claveDia(new Date().toISOString());
  const tituloDia = live?.scheduled_start ? dia(live.scheduled_start) : dia(new Date().toISOString());
  const delDia = (serie: Serie) => Boolean(serie.scheduled_start && claveDia(serie.scheduled_start) === ancla);
  const programadas = estado!.series
    .filter((serie) => serie.status === "programado" && delDia(serie))
    .sort((a, b) => (a.scheduled_start ?? "").localeCompare(b.scheduled_start ?? ""));
  const resultados = estado!.series
    .filter((serie) => serie.status === "finalizado" && delDia(serie) && serie.id !== puesta?.serie.id)
    .sort((a, b) => (a.scheduled_start ?? "").localeCompare(b.scheduled_start ?? ""));
  let cabeza = "";
  if (puesta) {
    cabeza = tablero(puesta.serie, puesta.viva);
  } else if (programadas[0]) {
    const next = programadas[0];
    cabeza = `<a class="hero" href="#/serie/${next.id}">
      <p class="kicker">Siguiente en la mesa</p>
      <p class="quiet">${esc(cuando(next.scheduled_start))}</p>
      <p>${linea(jugador(next.player_a))}</p>
      <p>${linea(jugador(next.player_b))}</p>
    </a>`;
  } else {
    cabeza = `<section class="hero">
      <p class="quiet">La mesa está libre</p>
    </section>`;
  }
  const cola = puesta ? programadas : programadas.slice(1);
  const sigue = cola.length
    ? `<h2>Próximas series</h2><p class="meta" style="margin-top:0;padding:0 16px">${esc(tituloDia)}</p>${cola.map(filaSerie).join("")}`
    : puesta
      ? ""
      : `<h2>Próximas series</h2><p class="meta" style="padding:0 16px">No hay otra serie con hora este día.</p>`;
  const hechos = resultados.length ? `<h2>Resultados</h2>${resultados.map(filaSerie).join("")}` : "";
  return chrome(`${cabeza}${sigue}${hechos}`, "pizarra");
}

function rankingVista(): string {
  const hubo = estado!.series.some((serie) => serie.status === "finalizado");
  const rows = estado!.ranking
    .map((fila, index) => `<a class="row${hubo && index < estado!.torneo.prize_places ? " podio" : ""}" href="#/calendario" data-jugador="${fila.id}">
      <span class="pos">${index + 1}</span>
      <span class="stack"><p>${linea(fila)}</p><p class="fine">${balance(fila.id)}</p></span>
      <span class="scorepair">${fila.won}</span>
    </a>`)
    .join("");
  return chrome(`<section class="hero"><p class="kicker">Series ganadas</p><p class="quiet">${esc(estado!.torneo.modality)}</p><p class="meta">Si empatan, manda la diferencia de racks y después el cruce entre ellos.</p></section><h2>Tabla</h2><div class="list">${rows}</div>`, "ranking");
}

function calendario(): string {
  const options = [`<option value="0">Todos</option>`]
    .concat(estado!.jugadores.filter((item) => item.active).map((item) =>
      `<option value="${item.id}" ${filtro === item.id ? "selected" : ""}>${esc(nombre(item))}</option>`,
    ))
    .join("");
  let list = estado!.series.filter((serie) => serie.status !== "no_presentado");
  if (filtro) list = list.filter((serie) => serie.player_a === filtro || serie.player_b === filtro);
  const conHora = list
    .filter((serie) => serie.scheduled_start || serie.status === "en_curso")
    .sort((a, b) => (a.scheduled_start ?? "").localeCompare(b.scheduled_start ?? ""));
  const sin = list.filter((serie) => !serie.scheduled_start && serie.status !== "en_curso" && serie.status !== "finalizado");
  const groups = new Map<string, Serie[]>();
  for (const serie of conHora) {
    const key = serie.scheduled_start ? dia(serie.scheduled_start) : "En la mesa";
    groups.set(key, [...(groups.get(key) ?? []), serie]);
  }
  let body = "";
  for (const [key, series] of groups) {
    body += `<h2>${esc(key)}</h2>${series.map(filaSerie).join("")}`;
  }
  if (sin.length && filtro) body += `<h2>Sin horario</h2>${sin.map(filaSerie).join("")}`;
  const cerradas = list.filter((serie) => serie.status === "finalizado" && !serie.scheduled_start);
  if (cerradas.length) body += `<h2>Resultados</h2>${cerradas.map(filaSerie).join("")}`;
  if (!filtro && sin.length) {
    body += `<p class="meta" style="padding:12px 16px">${sin.length} series sin horario. Elige un jugador para ver las suyas, o agéndalas en Agendar.</p>`;
  }
  if (!body) body = `<section class="hero"><p class="quiet">Nada en este filtro</p></section>`;
  return chrome(`<div class="block"><label>Ver las series de<select id="filtro">${options}</select></label></div>${body}`, "calendario");
}

function pedir(): string {
  const activos = estado!.jugadores.filter((item) => item.active);
  const botones = foco
    ? `<button type="button" class="ghost" data-reset="1">Cambiar. Ahora está ${esc(nombre(jugador(foco)))}</button>`
    : activos
        .map((item) => `<button type="button" class="ghost" data-foco="${item.id}">${esc(nombre(item))}</button>`)
        .join("");
  let detalle = "";
  if (foco) {
    const propias = estado!.series.filter(
      (serie) =>
        (serie.player_a === foco || serie.player_b === foco) &&
        (serie.status === "pendiente" || serie.status === "solicitado"),
    );
    if (!propias.length) {
      detalle = `<p class="meta" style="padding:0 16px">No te quedan series por agendar.</p>`;
    } else {
      const rivales = propias
        .map((serie) => {
          const otro = jugador(serie.player_a === foco ? serie.player_b : serie.player_a);
          return `<button type="button" class="${rival === serie.id ? "btn" : "ghost"}" data-rival="${serie.id}">${esc(nombre(otro))}</button>`;
        })
        .join("");
      const serie = propias.find((item) => item.id === rival);
      const valor = serie?.proposed_start ? toInput(serie.proposed_start) : `${estado!.torneo.starts_on}T18:00`;
      const form = serie
        ? `<form class="block" data-pedir="${serie.id}">
            <label>Día y hora<input type="datetime-local" name="start" value="${esc(valor)}" required></label>
            <button class="ok" type="submit">${serie.status === "solicitado" ? "Cambiar la hora" : "Agendar esta hora"}</button>
            ${serie.proposed_start ? `<p class="fine">Pedida para ${esc(cuando(serie.proposed_start))}. Falta que el admin la confirme.</p>` : ""}
          </form>`
        : `<p class="meta" style="padding:0 16px">Elige con quién quieres jugar.</p>`;
      detalle = `<h2>Con quién</h2><div class="block">${rivales}</div>${form}`;
    }
  }
  return chrome(
    `<section class="hero"><p class="kicker">Una sola mesa</p><p class="quiet">Agenda la hora</p><p class="meta">Elige tu nombre. La serie queda firme cuando el admin la aprueba.</p></section><div class="block">${botones}</div>${detalle}`,
    "pedir",
  );
}

function serieVista(id: number): string {
  const serie = estado!.series.find((item) => item.id === id);
  if (!serie) return chrome(`<section class="hero"><p class="quiet">Esa serie no está</p></section>`, "pizarra");
  const racks = estado!.racks.filter((rack) => rack.serie_id === id);
  const items = racks
    .map((rack) => `<li><span>Rack ${rack.n}</span><span>${esc(nombre(jugador(rack.winner_id)))}</span></li>`)
    .join("");
  const estadoTxt =
    serie.status === "en_curso"
      ? "En la mesa"
      : serie.status === "programado"
        ? `Programada, ${cuando(serie.scheduled_start)}`
        : serie.status === "solicitado"
          ? `Hora pedida, ${cuando(serie.proposed_start)}`
          : serie.status === "finalizado"
            ? `Cerrada, ganó ${nombre(jugador(serie.winner_id ?? 0))}`
            : serie.status === "no_presentado"
              ? "No se presentó"
              : "Sin horario";
  return chrome(
    `<section class="hero"><p class="kicker">${esc(estadoTxt)}</p><p class="quiet">${esc(nombre(jugador(serie.player_a)))} ${serie.racks_a}</p><p class="quiet">${esc(nombre(jugador(serie.player_b)))} ${serie.racks_b}</p><p class="meta">A ${estado!.torneo.race_to} racks</p></section>${items ? `<h2>Racks</h2><ol class="racklist">${items}</ol>` : ""}<div class="block"><a class="ghost" href="#/">Volver a la pizarra</a></div>`,
    "pizarra",
  );
}

function adminVista(): string {
  if (!enMesa()) {
    return chrome(
      `<section class="hero"><p class="quiet">Entrar</p><p class="meta">El administrador arma el horario, los jugadores y el torneo. El operador abre la serie y anota los racks.</p></section>
      <form class="block" id="login">
        <p class="kicker">Administrador</p>
        <label>Clave<input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn" type="submit">Entrar</button>
      </form>
      <form class="block" id="login-operador">
        <p class="kicker">Operador</p>
        <label>Clave<input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn" type="submit">Activar operador</button>
      </form>`,
      "admin",
    );
  }
  const torneo = estado!.torneo;
  const live = estado!.series.find((serie) => serie.status === "en_curso");
  const puesta = serieEnTablero();
  const scorer = puesta ? tablero(puesta.serie, puesta.viva, true) : "";
  const pedidos = estado!.series.filter((serie) => serie.status === "solicitado");
  const pedidosHtml = pedidos.length
    ? pedidos
        .map((serie) => `<div class="block">
          <p>${esc(nombre(jugador(serie.player_a)))} y ${esc(nombre(jugador(serie.player_b)))}</p>
          <p class="fine">${esc(cuando(serie.proposed_start))}</p>
          <div class="pair">
            <button class="ok" type="button" data-aprobar="${serie.id}">Aprobar</button>
            <button class="ghost" type="button" data-rechazar="${serie.id}">Devolver</button>
          </div>
        </div>`)
        .join("")
    : `<p class="meta" style="padding:0 16px">Nadie ha pedido hora.</p>`;
  const programadas = estado!.series.filter((serie) => serie.status === "programado");
  const progHtml = programadas
    .map((serie) => `<article class="cita">
        <div>
          <p class="cita-hora">${esc(cuando(serie.scheduled_start))}</p>
          <p class="cita-a">${esc(nombre(jugador(serie.player_a)))}</p>
          <p class="cita-b">${esc(nombre(jugador(serie.player_b)))}</p>
        </div>
        <button class="btn" type="button" data-abrir="${serie.id}">Abrir</button>
      </article>`)
    .join("");
  const abrirOpciones = estado!.series
    .filter((serie) => serie.status === "pendiente" || serie.status === "solicitado" || serie.status === "programado")
    .map((serie) => `<option value="${serie.id}">${esc(nombre(jugador(serie.player_a)))} – ${esc(nombre(jugador(serie.player_b)))}</option>`)
    .join("");
  const resultados = [...estado!.series].sort((a, b) =>
    nombre(jugador(a.player_a)).localeCompare(nombre(jugador(b.player_a)), "es"),
  );
  const primera = resultados[0];
  const opciones = resultados
    .map((serie) => {
      const ganador = serie.winner_id ? ` · ganó ${nombre(jugador(serie.winner_id))}` : "";
      return `<option value="${serie.id}" data-a="${serie.player_a}" data-b="${serie.player_b}" data-anombre="${esc(nombre(jugador(serie.player_a)))}" data-bnombre="${esc(nombre(jugador(serie.player_b)))}">${esc(nombre(jugador(serie.player_a)))} – ${esc(nombre(jugador(serie.player_b)))}${esc(ganador)}</option>`;
    })
    .join("");
  const resultado = primera
    ? `<h2>Victoria o derrota</h2><div class="block">
        <label>Serie<select id="resultado">${opciones}</select></label>
        <div class="pair">
          <button class="btn" type="button" id="gana-a" data-resultado="a">Ganó ${esc(nombre(jugador(primera.player_a)))}</button>
          <button class="btn" type="button" id="gana-b" data-resultado="b">Ganó ${esc(nombre(jugador(primera.player_b)))}</button>
        </div>
        <button class="texty" type="button" id="quita-resultado">Quitar el resultado</button>
      </div>`
    : "";
  const jugadores = estado!.jugadores
    .map((item) => `<tr>
      <td><input form="jugador-${item.id}" name="name" value="${esc(item.name)}" aria-label="Nombre de ${esc(nombre(item))}" autocomplete="off"></td>
      <td><input form="jugador-${item.id}" name="nickname" value="${esc(item.nickname ?? "")}" aria-label="Apodo de ${esc(nombre(item))}" autocomplete="off"></td>
      <td><button class="ghost" form="jugador-${item.id}" type="submit">Guardar</button></td>
    </tr>`)
    .join("");
  const formsJugador = estado!.jugadores
    .map((item) => `<form id="jugador-${item.id}" data-jugador-edit="${item.id}" hidden></form>`)
    .join("");
  const etiqueta = (serie: Serie) => {
    const marca =
      serie.status === "en_curso"
        ? "en la mesa"
        : serie.status === "programado"
          ? cuando(serie.scheduled_start)
          : serie.status === "solicitado"
            ? `pedida ${cuando(serie.proposed_start)}`
            : serie.status === "finalizado"
              ? "cerrada"
              : serie.status === "no_presentado"
                ? "no presentada"
                : "sin hora";
    return `${nombre(jugador(serie.player_a))} – ${nombre(jugador(serie.player_b))} · ${marca}`;
  };
  const gestionarLista = [...estado!.series].sort((a, b) => etiqueta(a).localeCompare(etiqueta(b), "es"));
  const gestionarInicial = live ?? estado!.series.find((serie) => serie.status === "programado") ?? gestionarLista[0];
  const gestionarHora = gestionarInicial?.scheduled_start || gestionarInicial?.proposed_start || "";
  const gestionarOpciones = gestionarLista
    .map((serie) => {
      const hora = serie.scheduled_start || serie.proposed_start || "";
      return `<option value="${serie.id}" data-hora="${hora ? esc(toInput(hora)) : ""}" ${serie.id === gestionarInicial?.id ? "selected" : ""}>${esc(etiqueta(serie))}</option>`;
    })
    .join("");
  const mesa = `<p class="rol">${esAdmin() ? "Administrador" : "Operador"}</p>
    ${scorer}
    <h2>Series programadas</h2>${progHtml || `<p class="meta" style="padding:0 16px">Todavía no hay horario firme.</p>`}
    <form class="block" id="abrir"><label>Abrir en la mesa<select name="serie">${abrirOpciones}</select></label><button class="btn" type="submit">Abrir</button></form>`;
  if (!esAdmin()) {
    return chrome(
      `${mesa}<div class="block"><button class="texty" type="button" id="salir">Salir</button></div>`,
      "admin",
    );
  }
  return chrome(
    `${mesa}
    <h2>Horas pedidas</h2>${pedidosHtml}
    <h2>Programar, mover o cancelar</h2>
    <form class="block" id="gestionar">
      <label>Serie<select name="serie" id="gestionar-serie">${gestionarOpciones}</select></label>
      <label>Día y hora<input type="datetime-local" name="start" id="gestionar-hora" value="${gestionarHora ? esc(toInput(gestionarHora)) : ""}" required></label>
      <div class="acciones">
        <button class="btn" type="submit">Programar o mover</button>
        <button class="ghost" type="button" id="cancelar-serie">Cancelar la hora</button>
        <button class="ghost" type="button" id="sacar-serie">Sacar de la mesa</button>
        <button class="texty" type="button" id="eliminar-serie">Eliminar la serie</button>
      </div>
    </form>
    <h2>Torneo</h2>
    <form class="block" id="torneo">
      <label>Nombre<input name="name" value="${esc(torneo.name)}" required></label>
      <label>Modalidad<input name="modality" list="mods" value="${esc(torneo.modality)}" required></label>
      <datalist id="mods"><option value="Bola 10"><option value="Bola 8 internacional"><option value="Bola 9"></datalist>
      <label>Sede<input name="venue" value="${esc(torneo.venue)}" required></label>
      <div class="pair"><label>Desde<input type="date" name="startsOn" value="${esc(torneo.starts_on)}" required></label><label>Hasta<input type="date" name="endsOn" value="${esc(torneo.ends_on)}" required></label></div>
      <label>Carrera a<input name="raceTo" inputmode="numeric" value="${torneo.race_to}" required></label>
      <button class="btn" type="submit">Guardar torneo</button>
    </form>
    ${resultado}
    <h2>Jugadores</h2>
    <div class="tabla-wrap">
      <table class="tabla">
        <thead><tr><th>Nombre</th><th>Apodo</th><th></th></tr></thead>
        <tbody>
          ${jugadores}
          <tr>
            <td><input form="nuevo" name="name" placeholder="Nombre" aria-label="Nombre del jugador nuevo" autocomplete="off"></td>
            <td><input form="nuevo" name="nickname" placeholder="Apodo" aria-label="Apodo del jugador nuevo" autocomplete="off"></td>
            <td><button class="ok" form="nuevo" type="submit">Agregar</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <form id="nuevo" hidden></form>
    ${formsJugador}
    <div class="block"><button class="ghost" type="button" id="rol">Completar el rol</button><button class="texty" type="button" id="salir">Salir</button></div>`,
    "admin",
  );
}

function dibujar() {
  if (!estado) {
    app.innerHTML = `<p class="boot">Cargando la pizarra</p>`;
    return;
  }
  const route = vista();
  document.title = `${estado.torneo.name} · Pizarra`;
  const privado = route.name === "calendario" || route.name === "pedir";
  const body = privado && !esAdmin()
    ? adminVista()
    : route.name === "ranking"
      ? rankingVista()
      : route.name === "calendario"
        ? calendario()
        : route.name === "pedir"
          ? pedir()
          : route.name === "serie"
            ? serieVista(route.id)
            : route.name === "admin"
              ? adminVista()
              : pizarra();
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.id : "";
  app.innerHTML = body;
  const pista = document.getElementById("cinta-texto");
  if (pista) ritmoCinta(pista);
  const enJuego = route.name === "pizarra" && body.includes('class="split');
  app.classList.toggle("en-juego", enJuego);
  void mantenerPantalla(enJuego);
  celebrarTiro();
  if (route.name === "pizarra" || route.name === "admin") prepararFiesta();
  if (pedirOperador) {
    pedirOperador = false;
    document.querySelector<HTMLInputElement>("#login-operador input")?.focus();
  } else if (focused) {
    document.getElementById(focused)?.focus();
  }
}

async function cargar(silencio = false) {
  const response = await fetch("/api/estado");
  if (!response.ok) throw new Error("No se pudo abrir la pizarra");
  const data = (await response.json()) as Estado;
  const next = JSON.stringify(data);
  const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLSelectElement;
  estado = data;
  if (silencio && (next === snapshot || typing)) {
    snapshot = next;
    return;
  }
  snapshot = next;
  if (!silencio) error = "";
  dibujar();
}

async function post(url: string, body?: unknown) {
  error = "";
  note = "";
  const response = await fetch(url, {
    method: "POST",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; created?: number };
  if (!response.ok) {
    error = data.error || "No se pudo guardar";
    dibujar();
    return null;
  }
  return data;
}

async function sendPatch(url: string, body: unknown) {
  error = "";
  note = "";
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    error = data.error || "No se pudo guardar";
    dibujar();
    return;
  }
  await cargar();
}

app.addEventListener("click", (event) => {
  const irOperador = (event.target as HTMLElement).closest("#ir-operador");
  if (irOperador) {
    pedirOperador = true;
    if (vista().name === "admin") {
      event.preventDefault();
      dibujar();
    }
    return;
  }
  const jugadorLink = (event.target as HTMLElement).closest("[data-jugador]");
  if (jugadorLink instanceof HTMLElement && jugadorLink.dataset.jugador) {
    filtro = Number(jugadorLink.dataset.jugador);
  }
  const target = (event.target as HTMLElement).closest("button");
  if (!target || target.classList.contains("pip")) return;
  if (target.id === "quita-resultado" || target.dataset.resultado) {
    const select = document.getElementById("resultado") as HTMLSelectElement | null;
    const option = select?.selectedOptions[0];
    if (!select || !option) return;
    const winnerId = target.id === "quita-resultado"
      ? 0
      : Number(target.dataset.resultado === "a" ? option.dataset.a : option.dataset.b);
    void post(`/api/admin/series/${select.value}/resultado`, { winnerId }).then(async (data) => {
      if (!data) return;
      note = winnerId ? "Resultado guardado" : "Resultado quitado";
      await cargar();
    });
    return;
  }
  const anotar = target.dataset.anotar;
  const corregir = target.dataset.corregir;
  if (anotar || corregir) {
    if (anotando) return;
    anotando = true;
    const path = anotar ? `/api/series/${anotar}/rack` : `/api/series/${corregir}/deshacer`;
    const body = anotar ? { winnerId: Number(target.dataset.winner) } : undefined;
    void post(path, body).then(async (data) => {
      if (data) await cargar();
    }).finally(() => {
      anotando = false;
    });
    return;
  }
  const rack = target.dataset.rack;
  const deshacer = target.dataset.deshacer;
  const cerrar = target.dataset.cerrar;
  const aprobar = target.dataset.aprobar;
  const rechazar = target.dataset.rechazar;
  const abrir = target.dataset.abrir;
  if (target.dataset.reset) {
    foco = 0;
    rival = 0;
    dibujar();
    return;
  }
  const focoId = target.dataset.foco;
  if (focoId) {
    foco = Number(focoId);
    rival = 0;
    dibujar();
    return;
  }
  const rivalId = target.dataset.rival;
  if (rivalId) {
    rival = Number(rivalId);
    dibujar();
    return;
  }
  if (target.id === "rol") {
    void post("/api/admin/rol").then(async (data) => {
      if (!data) return;
      note = data.created ? `Se agregaron ${data.created} series` : "El rol ya estaba completo";
      await cargar();
    });
    return;
  }
  if (target.id === "salir") {
    void post("/api/admin/salir").then(async () => {
      rol = "";
      await cargar();
    });
    return;
  }
  if (target.id === "cancelar-serie" || target.id === "sacar-serie" || target.id === "eliminar-serie") {
    const select = document.getElementById("gestionar-serie") as HTMLSelectElement | null;
    if (!select?.value) return;
    if (target.id === "eliminar-serie" && !window.confirm("¿Eliminar esta serie del rol?")) return;
    const accion = target.id === "cancelar-serie" ? "cancelar" : target.id === "sacar-serie" ? "sacar" : "eliminar";
    void post(`/api/admin/series/${select.value}/${accion}`).then(async (data) => {
      if (!data) return;
      note = accion === "eliminar" ? "Serie eliminada" : accion === "sacar" ? "Serie fuera de la mesa" : "Hora cancelada";
      await cargar();
    });
    return;
  }
  const sacar = target.dataset.sacar;
  const id = rack || deshacer || cerrar || aprobar || rechazar || abrir || sacar;
  if (!id) return;
  const path = rack
    ? `/api/admin/series/${rack}/rack`
    : deshacer
      ? `/api/admin/series/${deshacer}/deshacer`
      : cerrar
        ? `/api/admin/series/${cerrar}/cerrar`
        : aprobar
          ? `/api/admin/series/${aprobar}/programar`
          : rechazar
            ? `/api/admin/series/${rechazar}/rechazar`
            : sacar
              ? `/api/admin/series/${sacar}/sacar`
              : `/api/admin/series/${abrir}/abrir`;
  const body = rack ? { winnerId: Number(target.dataset.winner) } : undefined;
  void post(path, body).then(async (data) => {
    if (data) await cargar();
  });
});

app.addEventListener("change", (event) => {
  const select = event.target as HTMLSelectElement;
  if (select.id === "gestionar-serie") {
    const hora = document.getElementById("gestionar-hora") as HTMLInputElement | null;
    if (hora) hora.value = select.selectedOptions[0]?.dataset.hora ?? "";
    return;
  }
  if (select.id === "resultado") {
    const option = select.selectedOptions[0];
    const ganaA = document.getElementById("gana-a");
    const ganaB = document.getElementById("gana-b");
    if (option && ganaA && ganaB) {
      ganaA.textContent = `Ganó ${option.dataset.anombre ?? ""}`;
      ganaB.textContent = `Ganó ${option.dataset.bnombre ?? ""}`;
    }
    return;
  }
  if (select.id !== "filtro") return;
  filtro = Number(select.value);
  dibujar();
});

app.addEventListener("submit", (event) => {
  const form = event.target as HTMLFormElement;
  event.preventDefault();
  const data = new FormData(form);
  if (form.id === "login" || form.id === "login-operador") {
    const pedido = form.id === "login-operador" ? "operador" : "admin";
    void post("/api/admin/entrar", { password: String(data.get("password") ?? ""), rol: pedido }).then(async (ok) => {
      if (!ok) return;
      rol = pedido;
      note = pedido === "operador" ? "Operador activo. Abre la serie y anota los racks." : "Administrador activo.";
      await cargar();
    });
    return;
  }
  if (form.id === "torneo") {
    void sendPatch("/api/admin/torneo", {
      name: data.get("name"),
      modality: data.get("modality"),
      venue: data.get("venue"),
      startsOn: data.get("startsOn"),
      endsOn: data.get("endsOn"),
      raceTo: Number(data.get("raceTo")),
    });
    return;
  }
  if (form.id === "nuevo") {
    void post("/api/admin/jugadores", {
      name: data.get("name"),
      nickname: data.get("nickname"),
    }).then(async (ok) => {
      if (!ok) return;
      note = "Jugador agregado. Completa el rol para crear sus series.";
      await cargar();
    });
    return;
  }
  if (form.id === "gestionar") {
    void post(`/api/admin/series/${data.get("serie")}/programar`, {
      start: fromInput(String(data.get("start") ?? "")),
    }).then(async (ok) => {
      if (!ok) return;
      note = "Hora guardada";
      await cargar();
    });
    return;
  }
  if (form.id === "abrir") {
    void post(`/api/admin/series/${data.get("serie")}/abrir`).then(async (ok) => {
      if (ok) await cargar();
    });
    return;
  }
  const pedirId = form.dataset.pedir;
  if (pedirId) {
    void post(`/api/series/${pedirId}/pedir`, {
      playerId: foco,
      start: fromInput(String(data.get("start") ?? "")),
    }).then(async (ok) => {
      if (!ok) return;
      note = "Hora agendada. El admin la confirma si la mesa está libre.";
      await cargar();
    });
    return;
  }
  const editId = form.dataset.jugadorEdit;
  if (editId) {
    void sendPatch(`/api/admin/jugadores/${editId}`, {
      name: data.get("name"),
      nickname: data.get("nickname"),
    });
  }
});

function celebrarTiro() {
  const puesta = estado ? serieEnTablero() : null;
  if (!puesta) {
    marco = null;
    return;
  }
  const actual = { id: puesta.serie.id, a: puesta.serie.racks_a, b: puesta.serie.racks_b };
  const antes = marco;
  marco = actual;
  if (!antes || antes.id !== actual.id) return;
  const lado = actual.a > antes.a ? "azul" : actual.b > antes.b ? "verde" : "";
  if (!lado) return;
  const mitad = app.querySelector(`.split .mitad.${lado}`);
  if (!(mitad instanceof HTMLElement)) return;
  mitad.classList.remove("anota");
  void mitad.offsetWidth;
  mitad.classList.add("anota");
}

async function mantenerPantalla(activa: boolean) {
  const nav = navigator as Navigator & {
    wakeLock?: { request: (tipo: "screen") => Promise<{ released: boolean; release: () => Promise<void> }> };
  };
  if (!nav.wakeLock) return;
  if (!activa) {
    const actual = pantalla;
    pantalla = null;
    if (actual && !actual.released) await actual.release().catch(() => undefined);
    return;
  }
  if (pantalla && !pantalla.released) return;
  try {
    pantalla = await nav.wakeLock.request("screen");
  } catch {
    pantalla = null;
  }
}

function postura() {
  const tipo = screen.orientation?.type ?? "";
  document.documentElement.classList.toggle("acostado", tipo.startsWith("landscape") || window.innerWidth > window.innerHeight);
}

postura();
window.addEventListener("resize", postura);
window.addEventListener("orientationchange", postura);

window.addEventListener("hashchange", () => {
  error = "";
  note = "";
  dibujar();
});

void fetch("/api/admin/yo")
  .then(async (response) => {
    if (!response.ok) return;
    const data = (await response.json()) as { rol?: string };
    rol = data.rol === "operador" ? "operador" : "admin";
  })
  .finally(() => {
    void cargar().catch(() => {
      app.innerHTML = `<p class="boot">No se pudo abrir la pizarra. Revisa que el servidor esté corriendo.</p>`;
    });
  });

setInterval(() => {
  if (document.visibilityState !== "visible" || !estado) return;
  void cargar(true).catch(() => undefined);
}, 3000);

app.addEventListener("animationend", (event) => {
  const nodo = event.target;
  if (!(nodo instanceof HTMLElement) || nodo.id !== "cinta-texto") return;
  if (event.animationName !== "cinta-corre" || event.elapsedTime < 1) return;
  const puesta = estado ? serieEnTablero() : null;
  if (!puesta) return;
  const frases = frasesCinta(puesta.serie);
  cintaPaso = (cintaPaso + 1) % frases.length;
  nodo.textContent = frases[cintaPaso] ?? "";
  ritmoCinta(nodo);
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && app.classList.contains("en-juego")) {
    pantalla = null;
    void mantenerPantalla(true);
  }
});

app.addEventListener("pointerdown", () => {
  if (app.classList.contains("en-juego")) void mantenerPantalla(true);
});
