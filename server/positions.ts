import type { DatabaseSync, StatementSync } from "node:sqlite";
import type { Packet } from "../core/types.ts";

/** Keeps the last place of everyone for a restart, and a short track for questions from customers. */
export class PositionStore {
  private readonly waiting = new Map<string, Packet>();
  private readonly db: DatabaseSync;
  private readonly track: StatementSync;
  /** How often the database was really touched. */
  writes = 0;
  received = 0;

  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec("CREATE TABLE IF NOT EXISTS positions (courier TEXT PRIMARY KEY, seq INTEGER NOT NULL, at INTEGER NOT NULL, lng REAL NOT NULL, lat REAL NOT NULL, packet TEXT NOT NULL) STRICT");
    this.track = db.prepare(`INSERT INTO positions (courier, seq, at, lng, lat, packet) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (courier) DO UPDATE SET seq = excluded.seq, at = excluded.at, lng = excluded.lng, lat = excluded.lat, packet = excluded.packet WHERE excluded.seq > seq`);
  }

  // #region positions
  /** A message only touches memory, where the map and the planner read. */
  add(packet: Packet): void {
    this.received += 1;
    const last = this.waiting.get(packet.courier);
    if (!last || packet.seq > last.seq) this.waiting.set(packet.courier, packet);
  }

  /** Every few seconds the newest place of everyone goes to the database in one transaction. */
  flush(): void {
    if (this.waiting.size === 0) return;
    this.db.exec("BEGIN");
    for (const p of this.waiting.values()) this.track.run(p.courier, p.seq, p.at, p.lng, p.lat, JSON.stringify(p));
    this.db.exec("COMMIT");
    this.waiting.clear();
    this.writes += 1;
  }
  // #endregion

  last(): Packet[] {
    return this.db.prepare("SELECT packet FROM positions").all().map((row) => JSON.parse(String(row.packet)) as Packet);
  }
}
