import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

const file = join(process.cwd(), "data", "pizarra.sqlite");
mkdirSync(dirname(file), { recursive: true });

export const db = new DatabaseSync(file);
db.exec("PRAGMA foreign_keys = ON");
db.exec("PRAGMA journal_mode = WAL");

type Param = SQLInputValue;

export function all<T>(sql: string, ...params: Param[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}

export function get<T>(sql: string, ...params: Param[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function run(sql: string, ...params: Param[]) {
  return db.prepare(sql).run(...params);
}

export function tx(fn: () => void) {
  db.exec("BEGIN");
  try {
    fn();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sesion (
      id TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS torneo (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL,
      modality TEXT NOT NULL,
      venue TEXT NOT NULL,
      starts_on TEXT NOT NULL,
      ends_on TEXT NOT NULL,
      race_to INTEGER NOT NULL,
      prize_places INTEGER NOT NULL DEFAULT 3
    );
    CREATE TABLE IF NOT EXISTS jugador (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      nickname TEXT,
      nationality TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS serie (
      id INTEGER PRIMARY KEY,
      player_a INTEGER NOT NULL REFERENCES jugador(id),
      player_b INTEGER NOT NULL REFERENCES jugador(id),
      status TEXT NOT NULL,
      proposed_start TEXT,
      scheduled_start TEXT,
      racks_a INTEGER NOT NULL DEFAULT 0,
      racks_b INTEGER NOT NULL DEFAULT 0,
      winner_id INTEGER REFERENCES jugador(id),
      UNIQUE (player_a, player_b)
    );
    CREATE TABLE IF NOT EXISTS rack (
      id INTEGER PRIMARY KEY,
      serie_id INTEGER NOT NULL REFERENCES serie(id),
      n INTEGER NOT NULL,
      winner_id INTEGER NOT NULL REFERENCES jugador(id)
    );
    CREATE TABLE IF NOT EXISTS clave (
      rol TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS aviso_whatsapp (
      serie_id INTEGER PRIMARY KEY REFERENCES serie(id),
      huella TEXT NOT NULL,
      enviado_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS aviso_inicio_whatsapp (
      serie_id INTEGER PRIMARY KEY REFERENCES serie(id),
      enviado_at TEXT NOT NULL
    );
  `);
  const cols = db.prepare("PRAGMA table_info(sesion)").all() as Array<{ name: string }>;
  if (!cols.some((col) => col.name === "role")) {
    db.exec("ALTER TABLE sesion ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'");
  }
}
