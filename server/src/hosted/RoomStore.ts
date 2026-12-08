import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface RoomStore {
  read(key: string): Promise<string | null>;
  readMany(keys: readonly string[]): Promise<(string | null)[]>;
  compareAndSet(key: string, previous: string | null, next: string | null): Promise<boolean>;
}

export class SqliteRoomStore implements RoomStore {
  private readonly database: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
    this.database = new DatabaseSync(path);
    this.database.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  }

  async read(key: string): Promise<string | null> {
    const row = this.database.prepare("SELECT payload FROM rooms WHERE id = ?").get(key);
    return typeof row?.payload === "string" ? row.payload : null;
  }

  readMany(keys: readonly string[]): Promise<(string | null)[]> {
    return Promise.all(keys.map((key) => this.read(key)));
  }

  async compareAndSet(key: string, previous: string | null, next: string | null): Promise<boolean> {
    if (previous === null) {
      if (next === null) return await this.read(key) === null;
      return this.database.prepare("INSERT INTO rooms (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING").run(key, next).changes === 1;
    }
    if (next === null) return this.database.prepare("DELETE FROM rooms WHERE id = ? AND payload = ?").run(key, previous).changes === 1;
    return this.database.prepare("UPDATE rooms SET payload = ? WHERE id = ? AND payload = ?").run(next, key, previous).changes === 1;
  }

  close(): void { this.database.close(); }
}

const COMPARE_AND_SET = `
local value = redis.call('GET', KEYS[1])
if (value or '') ~= ARGV[1] then return 0 end
if ARGV[2] == '' then redis.call('DEL', KEYS[1]) else redis.call('SET', KEYS[1], ARGV[2]) end
return 1`;

export class RedisRoomStore implements RoomStore {
  constructor(private readonly endpoint: string, private readonly token: string, private readonly prefix: string) {}

  private async command<Result>(args: readonly (string | number)[]): Promise<Result> {
    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`Redis REST HTTP ${response.status}`);
    const body = await response.json() as { result: Result; error?: string };
    if (body.error) throw new Error("Il comando Redis non è riuscito.");
    return body.result;
  }

  read(key: string): Promise<string | null> {
    return this.command(["GET", `${this.prefix}:${key}`]);
  }

  readMany(keys: readonly string[]): Promise<(string | null)[]> {
    return keys.length ? this.command(["MGET", ...keys.map((key) => `${this.prefix}:${key}`)]) : Promise.resolve([]);
  }

  async compareAndSet(key: string, previous: string | null, next: string | null): Promise<boolean> {
    const result = await this.command<number>(["EVAL", COMPARE_AND_SET, 1, `${this.prefix}:${key}`, previous ?? "", next ?? ""]);
    return result === 1;
  }
}

let roomStore: RoomStore | undefined;

export function getRoomStore(): RoomStore {
  if (roomStore) return roomStore;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    const environment = process.env.VERCEL_ENV || "development";
    return roomStore = new RedisRoomStore(url, token, process.env.ASTRO_REDIS_PREFIX || `astro-guilds:${environment}`);
  }
  if (url || token || process.env.VERCEL === "1") {
    throw new Error("Configura UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN per il server di gioco.");
  }
  return roomStore = new SqliteRoomStore(process.env.ASTRO_SQLITE_PATH || ".astro-data/rooms.sqlite");
}
