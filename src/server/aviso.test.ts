import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { sincronizarAvisoInicio, sincronizarAvisoSerie } from "./aviso.ts";
import { get, migrate, run } from "./db.ts";

const log = {
  info() {},
  warn() {},
  error() {},
};

function seedMinimo() {
  migrate();
  run("DELETE FROM aviso_inicio_whatsapp");
  run("DELETE FROM aviso_whatsapp");
  run("DELETE FROM rack");
  run("DELETE FROM serie");
  run("DELETE FROM jugador");
  if (!get("SELECT id FROM torneo WHERE id = 1")) {
    run(
      `INSERT INTO torneo (id, name, modality, venue, starts_on, ends_on, race_to, prize_places)
       VALUES (1, 'Torneo de Billar Navidad 2026', 'Bola 10', 'Motopsycho Workshop & Pub', '2026-12-04', '2026-12-20', 11, 3)`,
    );
  }
  run(
    "INSERT INTO jugador (id, name, nickname, nationality, active) VALUES (1, 'Darwuil Acosta', 'El Chamo', 'Venezolano', 1)",
  );
  run(
    "INSERT INTO jugador (id, name, nickname, nationality, active) VALUES (2, 'Carlos Castañeda', NULL, 'Dominicano', 1)",
  );
  run(
    `INSERT INTO serie (id, player_a, player_b, status, racks_a, racks_b)
     VALUES (1, 1, 2, 'en_curso', 0, 0)`,
  );
}

test("avisa el inicio de la mesa una sola vez y luego el resultado, con la URL", async () => {
  seedMinimo();
  const visto: string[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk as Buffer));
    req.on("end", () => {
      if (req.url?.startsWith("/api/default/groups")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify([{ id: "120363999@g.us", name: "Torneo Navideño" }]));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as { text?: string };
      if (body.text) visto.push(body.text);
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
    publicUrl: process.env.PUBLIC_URL,
  };
  process.env.WAHA_URL = `http://127.0.0.1:${address.port}`;
  process.env.WAHA_API_KEY = "clave-prueba";
  process.env.WAHA_SESSION = "default";
  process.env.WA_TORNEO_GROUP_ID = "120363999@g.us";
  delete process.env.PUBLIC_URL;
  try {
    await sincronizarAvisoInicio(1, log);
    await sincronizarAvisoInicio(1, log);
    assert.equal(visto.length, 1);
    assert.match(visto[0] || "", /Empieza la mesa/);
    assert.match(visto[0] || "", /Darwuil Acosta \(El Chamo\)/);
    assert.match(visto[0] || "", /https:\/\/billarone\.app/);

    run("UPDATE serie SET status = 'finalizado', racks_a = 11, racks_b = 7, winner_id = 1 WHERE id = 1");
    await sincronizarAvisoSerie(1, log);
    await sincronizarAvisoSerie(1, log);
    assert.equal(visto.length, 2);
    assert.match(visto[1] || "", /Ganó \*Darwuil Acosta \(El Chamo\)\*/);
    assert.match(visto[1] || "", /Pizarra y resultados: https:\/\/billarone\.app/);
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
    if (previo.publicUrl === undefined) delete process.env.PUBLIC_URL;
    else process.env.PUBLIC_URL = previo.publicUrl;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
