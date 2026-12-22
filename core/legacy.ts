/**
 * The usual way of doing the same things, written for this sample.
 * Nothing in the product uses this file. The tests and the console run it to show the difference.
 */
import type { Job, Runner, PlanStop } from "./dispatch.ts";
import { DROP_SECONDS, PICKUP_SECONDS } from "./dispatch.ts";
import type { Packet } from "./types.ts";

// #region distance
/** Treats a degree of longitude like a degree of latitude, and the city like an open field. */
export function flatDistance(lng1: number, lat1: number, lng2: number, lat2: number): number {
  return Math.sqrt((lng2 - lng1) ** 2 + (lat2 - lat1) ** 2) * 111_000;
}
// #endregion

// #region position
/** The last message to arrive wins, however old or impossible it is. */
export class LastMessageWins {
  place: { lng: number; lat: number } | null = null;

  accept(packet: Packet): void {
    this.place = { lng: packet.lng, lat: packet.lat };
  }
}
// #endregion

// #region query
/** Writes every message and then asks for the closest courier by computing the distance of all of them. */
export const everyMessage = [
  "INSERT INTO courier_locations (courier_id, lat, lng, created_at) VALUES (?, ?, ?, NOW())",
  `SELECT courier_id,
     (6371 * ACOS(COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(lng) - RADIANS(?)) + SIN(RADIANS(?)) * SIN(RADIANS(lat)))) AS km
   FROM courier_locations ORDER BY km LIMIT 1`,
];
// #endregion

// #region straight
/** Keeps going in the last direction, through houses and parks. */
export function straightOn(lng: number, lat: number, heading: number, speed: number, seconds: number): { lng: number; lat: number } {
  const metres = speed * seconds;
  const angle = (heading * Math.PI) / 180;
  return {
    lng: lng + (Math.sin(angle) * metres) / (111_320 * Math.cos((lat * Math.PI) / 180)),
    lat: lat + (Math.cos(angle) * metres) / 110_950,
  };
}
// #endregion

// #region polling
export const nextFixIn = () => 1;
// #endregion

// #region nearest
/** Gives every order to the closest courier, who then always drives to whatever is closest next. */
export function nearestNeighbour(runners: Runner[], jobs: Job[], metres: (from: number, to: number) => number): Map<string, PlanStop[]> {
  const lists = new Map(runners.map((runner) => [runner.id, runner.stops]));
  const given = new Map<string, Job[]>();
  for (const job of jobs) {
    const [closest] = runners
      .filter((runner) => {
        const drops = [...runner.stops.filter((stop) => stop.kind === "drop").map((stop) => -stop.units), ...(given.get(runner.id) ?? []).map((item) => item.units)];
        return (!job.cold || runner.cold) && drops.length < runner.maxOrders && drops.reduce((sum, units) => sum + units, 0) + job.units <= runner.capacity;
      })
      .sort((a, b) => metres(a.node, job.hubNode) - metres(b.node, job.hubNode));
    if (closest) given.set(closest.id, [...(given.get(closest.id) ?? []), job]);
  }
  for (const [id, mine] of given) {
    const list = [...lists.get(id)!];
    for (const hub of new Set(mine.map((job) => job.hub))) {
      const here = mine.filter((job) => job.hub === hub);
      list.push({ kind: "pickup", node: here[0]!.hubNode, hub, orders: here.map((job) => job.id), units: here.reduce((sum, job) => sum + job.units, 0), service: PICKUP_SECONDS, promisedAt: 0, weight: 0 });
    }
    const left = [...mine];
    while (left.length > 0) {
      const from = list.at(-1)!.node;
      const [next] = left.sort((a, b) => metres(from, a.node) - metres(from, b.node)).splice(0, 1);
      list.push({ kind: "drop", node: next!.node, hub: null, orders: [next!.id], units: -next!.units, service: DROP_SECONDS, promisedAt: next!.promisedAt, weight: next!.weight });
    }
    lists.set(id, list);
  }
  return lists;
}
// #endregion
