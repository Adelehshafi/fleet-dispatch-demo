import type { VehicleKind } from "./network.ts";

/**
 * Who takes which order, and in what sequence.
 *
 * 1. Every order is tried at every place of every courier's list.
 * 2. The order that would lose most by waiting is placed first.
 * 3. Orders are then taken out and put back until no move saves time.
 *
 * This is not a proof of the best plan (that problem has no fast exact answer),
 * but it never does worse than its own first plan, and every plan keeps to the rules.
 */

export interface PlanStop {
  kind: "pickup" | "drop" | "return";
  node: number;
  /** Hub of a pickup or return. */
  hub: string | null;
  orders: string[];
  /** Change of the load: plus at a pickup, minus at a drop. */
  units: number;
  service: number;
  /** Only for drops, in seconds. */
  promisedAt: number;
  /** How bad one second of delay is, compared with one second of driving. */
  weight: number;
}

export interface Runner {
  id: string;
  kind: VehicleKind;
  /** Where the list starts, and when (seconds). */
  node: number;
  readyAt: number;
  load: number;
  capacity: number;
  maxOrders: number;
  cold: boolean;
  /** This many stops at the front are already being served and must stay. */
  fixed: number;
  stops: PlanStop[];
}

export interface Job {
  id: string;
  hub: string;
  hubNode: number;
  node: number;
  units: number;
  cold: boolean;
  promisedAt: number;
  weight: number;
}

export type Travel = (from: number, to: number, kind: VehicleKind) => number;

export interface Score {
  cost: number;
  /** Seconds on the road. */
  drive: number;
  late: number;
  /** Seconds, one for each stop. */
  arrivals: number[];
}

export type Refusal = "cold" | "room" | "count" | "way";

export interface Choice {
  courier: string;
  /** Extra seconds on the road. */
  extra: number;
  arrival: number;
  late: boolean;
  refusal: Refusal | null;
}

export interface Plan {
  lists: Map<string, PlanStop[]>;
  placed: Map<string, string>;
  unplaced: string[];
}

export const PICKUP_SECONDS = 150;
export const DROP_SECONDS = 120;
const CUSHION = 240;

export function score(runner: Runner, stops: PlanStop[], travel: Travel): Score {
  let time = runner.readyAt;
  let node = runner.node;
  let load = runner.load;
  let [cost, drive, late] = [0, 0, 0];
  const arrivals: number[] = [];
  for (const stop of stops) {
    const seconds = travel(node, stop.node, runner.kind);
    time += seconds;
    drive += seconds;
    load += stop.units;
    if (load > runner.capacity) return { cost: Infinity, drive, late, arrivals };
    arrivals.push(time);
    if (stop.kind === "drop") {
      const over = time - stop.promisedAt;
      if (over > 0) late += 1;
      cost += Math.max(over, 0) * 6 * stop.weight + Math.max(Math.min(over + CUSHION, CUSHION), 0) * 0.8 * stop.weight + (time - runner.readyAt) * 0.03;
    }
    time += stop.service;
    node = stop.node;
  }
  return { cost: cost + drive, drive, late, arrivals };
}

const dropOf = (job: Job): PlanStop => ({
  kind: "drop", node: job.node, hub: null, orders: [job.id], units: -job.units, service: DROP_SECONDS, promisedAt: job.promisedAt, weight: job.weight,
});

const countDrops = (stops: PlanStop[]) => stops.reduce((sum, stop) => sum + (stop.kind === "drop" ? 1 : 0), 0);

function refusalOf(runner: Runner, stops: PlanStop[], job: Job): Refusal | null {
  if (job.cold && !runner.cold) return "cold";
  if (job.units > runner.capacity) return "room";
  return countDrops(stops) >= runner.maxOrders ? "count" : null;
}

/** The cheapest way to add an order to a list, or null. */
export function insert(runner: Runner, stops: PlanStop[], job: Job, travel: Travel): { stops: PlanStop[]; score: Score } | null {
  if (refusalOf(runner, stops, job)) return null;
  let best: { stops: PlanStop[]; score: Score } | null = null;
  const consider = (list: PlanStop[]) => {
    const result = score(runner, list, travel);
    if (Number.isFinite(result.cost) && (!best || result.cost < best.score.cost)) best = { stops: list, score: result };
  };
  const drop = dropOf(job);
  for (let p = runner.fixed; p <= stops.length; p += 1) {
    const here = stops[p];
    const joins = here?.kind === "pickup" && here.hub === job.hub;
    const pickup: PlanStop = joins
      ? { ...here, orders: [...here.orders, job.id], units: here.units + job.units }
      : { kind: "pickup", node: job.hubNode, hub: job.hub, orders: [job.id], units: job.units, service: PICKUP_SECONDS, promisedAt: 0, weight: 0 };
    const start = [...stops.slice(0, p), pickup];
    const rest = stops.slice(joins ? p + 1 : p);
    for (let d = 0; d <= rest.length; d += 1) consider([...start, ...rest.slice(0, d), drop, ...rest.slice(d)]);
  }
  return best;
}

/** The cheapest place for one stop that needs no pickup, such as a return to a hub. */
export function insertStop(runner: Runner, stops: PlanStop[], stop: PlanStop, travel: Travel): PlanStop[] {
  let best = [...stops, stop];
  let cost = Infinity;
  for (let i = runner.fixed; i <= stops.length; i += 1) {
    const list = [...stops.slice(0, i), stop, ...stops.slice(i)];
    const result = score(runner, list, travel).cost;
    if (result < cost) [best, cost] = [list, result];
  }
  return best;
}

/** A list without an order; a pickup that has nothing left to fetch goes too. */
export function without(stops: PlanStop[], order: string, units: number): PlanStop[] {
  return stops.flatMap((stop) => {
    if (!stop.orders.includes(order)) return [stop];
    const orders = stop.orders.filter((id) => id !== order);
    return stop.kind === "pickup" && orders.length > 0 ? [{ ...stop, orders, units: stop.units - units }] : [];
  });
}

export function solve(runners: Runner[], jobs: Job[], travel: Travel): Plan {
  const lists = new Map(runners.map((runner) => [runner.id, runner.stops]));
  const costs = new Map(runners.map((runner) => [runner.id, score(runner, runner.stops, travel).cost]));
  const placed = new Map<string, string>();
  const base = (id: string) => (Number.isFinite(costs.get(id)!) ? costs.get(id)! : 0);

  const options = (job: Job) =>
    runners
      .flatMap((runner) => {
        const result = insert(runner, lists.get(runner.id)!, job, travel);
        return result ? [{ runner, ...result, extra: result.score.cost - base(runner.id) }] : [];
      })
      .sort((a, b) => a.extra - b.extra);

  const put = (job: Job, option: ReturnType<typeof options>[number]) => {
    lists.set(option.runner.id, option.stops);
    costs.set(option.runner.id, option.score.cost);
    placed.set(job.id, option.runner.id);
  };

  const left = new Set(jobs);
  while (left.size > 0) {
    let next: { job: Job; option: ReturnType<typeof options>[number]; regret: number } | null = null;
    for (const job of left) {
      const [first, second] = options(job);
      if (!first) {
        left.delete(job);
        continue;
      }
      const regret = (second?.extra ?? first.extra + 100_000) - first.extra - first.extra * 0.01;
      if (!next || regret > next.regret) next = { job, option: first, regret };
    }
    if (!next) break;
    put(next.job, next.option);
    left.delete(next.job);
  }

  for (let round = 0; round < 6; round += 1) {
    let better = false;
    for (const job of jobs) {
      const id = placed.get(job.id);
      if (!id) continue;
      const runner = runners.find((item) => item.id === id)!;
      const [stops, cost] = [lists.get(id)!, costs.get(id)!];
      const rest = without(stops, job.id, job.units);
      const restCost = score(runner, rest, travel).cost;
      lists.set(id, rest);
      costs.set(id, restCost);
      const [first] = options(job);
      if (first && first.extra < cost - restCost - 1) {
        put(job, first);
        better = true;
      } else {
        lists.set(id, stops);
        costs.set(id, cost);
      }
    }
    if (!better) break;
  }
  return { lists, placed, unplaced: jobs.filter((job) => !placed.has(job.id)).map((job) => job.id) };
}

/** What each courier would have meant for one order: the answer to “why this one?”. */
export function compare(runners: Runner[], lists: Map<string, PlanStop[]>, job: Job, travel: Travel): Choice[] {
  return runners
    .map((runner): Choice => {
      const stops = without(lists.get(runner.id)!, job.id, job.units);
      const refusal = refusalOf(runner, stops, job);
      const result = refusal ? null : insert(runner, stops, job, travel);
      if (!result) return { courier: runner.id, extra: Infinity, arrival: Infinity, late: false, refusal: refusal ?? "way" };
      const index = result.stops.findIndex((stop) => stop.kind === "drop" && stop.orders[0] === job.id);
      const arrival = result.score.arrivals[index]!;
      return { courier: runner.id, extra: Math.max(result.score.drive - score(runner, stops, travel).drive, 0), arrival, late: arrival > job.promisedAt, refusal: null };
    })
    .sort((a, b) => Number(a.refusal !== null) - Number(b.refusal !== null) || Number(a.late) - Number(b.late) || a.extra - b.extra);
}
