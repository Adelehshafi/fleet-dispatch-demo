import { DatabaseSync } from "node:sqlite";
import type { Snapshot } from "../core/service.ts";
import { PositionStore } from "./positions.ts";

/** One SQLite file. Orders and work lists are written at once, positions in batches. */
export class Store {
  readonly db: DatabaseSync;
  readonly positions: PositionStore;
  private readonly seen = new Map<string, string>();

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; CREATE TABLE IF NOT EXISTS things (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, id)) STRICT");
    this.positions = new PositionStore(this.db);
  }

  /** Writes only what is different from last time, all of it or nothing. */
  save(snapshot: Snapshot): number {
    const rows = [...snapshot.orders.map((order) => ["order", order.id, order] as const), ...snapshot.couriers.map((courier) => ["courier", courier.profile.id, courier] as const)]
      .map(([kind, id, value]) => [kind, id, JSON.stringify(value)] as const)
      .filter(([kind, id, json]) => this.seen.get(kind + id) !== json);
    if (rows.length === 0) return 0;
    const put = this.db.prepare("INSERT INTO things (kind, id, json) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET json = excluded.json");
    this.db.exec("BEGIN");
    try {
      for (const [kind, id, json] of rows) put.run(kind, id, json);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    for (const [kind, id, json] of rows) this.seen.set(kind + id, json);
    return rows.length;
  }

  load(): Snapshot {
    const read = (kind: string) => this.db.prepare("SELECT json FROM things WHERE kind = ? ORDER BY id").all(kind).map((row) => JSON.parse(String(row.json)) as unknown);
    return { orders: read("order") as Snapshot["orders"], couriers: read("courier") as Snapshot["couriers"] };
  }

  close(): void {
    this.positions.flush();
    this.db.close();
  }
}
