import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import {
  elegirGrupo,
  enviarTexto,
  gruposDesdeRespuesta,
  resolverGrupo,
  textoAviso,
  textoInicioMesa,
} from "./whatsapp.ts";

const darwuil = {
  id: 1,
  name: "Darwuil Acosta",
  nickname: "El Chamo",
  nationality: "Venezolano",
  active: 1,
};
const carlos = {
  id: 2,
  name: "Carlos Castañeda",
  nickname: null,
  nationality: "Dominicano",
  active: 1,
};

test("arma el aviso con ganador, marcador, sede y la pizarra", () => {
  const previo = process.env.PUBLIC_URL;
  delete process.env.PUBLIC_URL;
  try {
    const texto = textoAviso({
      torneo: "Torneo de Billar Navidad 2026",
      modalidad: "Bola 10",
      sede: "Motopsycho Workshop & Pub",
      ganador: darwuil,
      rival: carlos,
      racksGanador: 11,
      racksRival: 7,
      correccion: false,
    });
    assert.equal(
      texto,
      [
        "*Torneo de Billar Navidad 2026*",
        "Ganó *Darwuil Acosta (El Chamo)*",
        "11 — 7 contra Carlos Castañeda",
        "Bola 10 · Motopsycho Workshop & Pub",
        "Pizarra y resultados: https://billarone.app",
      ].join("\n"),
    );
  } finally {
    if (previo === undefined) delete process.env.PUBLIC_URL;
    else process.env.PUBLIC_URL = previo;
  }
});

test("arma el aviso de inicio de mesa con los dos jugadores y la pizarra", () => {
  const previo = process.env.PUBLIC_URL;
  process.env.PUBLIC_URL = "https://billarone.app/";
  try {
    const texto = textoInicioMesa({
      torneo: "Torneo de Billar Navidad 2026",
      modalidad: "Bola 10",
      sede: "Motopsycho Workshop & Pub",
      jugadorA: darwuil,
      jugadorB: carlos,
    });
    assert.equal(
      texto,
      [
        "*Torneo de Billar Navidad 2026*",
        "Empieza la mesa",
        "*Darwuil Acosta (El Chamo)* vs *Carlos Castañeda*",
        "Bola 10 · Motopsycho Workshop & Pub",
        "Pizarra y resultados: https://billarone.app",
      ].join("\n"),
    );
  } finally {
    if (previo === undefined) delete process.env.PUBLIC_URL;
    else process.env.PUBLIC_URL = previo;
  }
});

test("encuentra el grupo aunque el nombre venga sin tilde", () => {
  const grupos = gruposDesdeRespuesta([
    { id: "120363000000000001@g.us", name: "Instalaciones y Soporte" },
    { id: { _serialized: "120363000000000002@g.us" }, subject: "Torneo Navideno" },
  ]);
  assert.deepEqual(elegirGrupo(grupos, "Torneo Navideño"), {
    id: "120363000000000002@g.us",
    nombre: "Torneo Navideno",
  });
});

test("envía el texto al grupo por WAHA", async () => {
  const visto: Array<{ url: string; key: string; body: string }> = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk as Buffer));
    req.on("end", () => {
      visto.push({
        url: req.url || "",
        key: String(req.headers["x-api-key"] || ""),
        body: Buffer.concat(chunks).toString("utf8"),
      });
      if (req.url?.startsWith("/api/default/groups")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify([{ id: "120363999@g.us", name: "Torneo Navideño" }]));
        return;
      }
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("sin puerto");
  const previo = {
    url: process.env.WAHA_URL,
    key: process.env.WAHA_API_KEY,
    session: process.env.WAHA_SESSION,
    group: process.env.WA_TORNEO_GROUP_ID,
    name: process.env.WA_TORNEO_GROUP_NAME,
  };
  process.env.WAHA_URL = `http://127.0.0.1:${address.port}`;
  process.env.WAHA_API_KEY = "clave-prueba";
  process.env.WAHA_SESSION = "default";
  delete process.env.WA_TORNEO_GROUP_ID;
  process.env.WA_TORNEO_GROUP_NAME = "Torneo Navideño";
  try {
    const chatId = await resolverGrupo();
    assert.equal(chatId, "120363999@g.us");
    await enviarTexto(chatId, "Ganó El Chamo");
    assert.equal(visto[0]?.key, "clave-prueba");
    assert.match(visto[0]?.url || "", /^\/api\/default\/groups\?/);
    assert.equal(visto[1]?.url, "/api/sendText");
    assert.deepEqual(JSON.parse(visto[1]?.body || "{}"), {
      session: "default",
      chatId: "120363999@g.us",
      text: "Ganó El Chamo",
    });
  } finally {
    if (previo.url === undefined) delete process.env.WAHA_URL;
    else process.env.WAHA_URL = previo.url;
    if (previo.key === undefined) delete process.env.WAHA_API_KEY;
    else process.env.WAHA_API_KEY = previo.key;
    if (previo.session === undefined) delete process.env.WAHA_SESSION;
    else process.env.WAHA_SESSION = previo.session;
    if (previo.group === undefined) delete process.env.WA_TORNEO_GROUP_ID;
    else process.env.WA_TORNEO_GROUP_ID = previo.group;
    if (previo.name === undefined) delete process.env.WA_TORNEO_GROUP_NAME;
    else process.env.WA_TORNEO_GROUP_NAME = previo.name;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
