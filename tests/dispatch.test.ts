import assert from "node:assert/strict";
import { test } from "node:test";
import { insert, score, solve, without, type Job, type Runner, type Travel } from "../core/dispatch.ts";
import { nearestNeighbour } from "../core/legacy.ts";
import { randomFrom } from "../sim/world.ts";

/** Junctions on a sheet of squared paper: number 304 is 3 to the right, 4 up; a square takes 60 seconds. */
const travel: Travel = (a, b) => (Math.abs(Math.floor(a / 100) - Math.floor(b / 100)) + Math.abs((a % 100) - (b % 100))) * 60;
const runner = (id: string, node: number, change: Partial<Runner> = {}): Runner => ({ id, kind: "bike", node, readyAt: 0, load: 0, capacity: 6, maxOrders: 5, cold: false, fixed: 0, stops: [], ...change });
const job = (id: string, node: number, change: Partial<Job> = {}): Job => ({ id, hub: "H", hubNode: 505, node, units: 1, cold: false, promisedAt: 5400, weight: 1, ...change });

function check(runners: Runner[], jobs: Job[], result: ReturnType<typeof solve>) {
  for (const item of runners) {
    const list = result.lists.get(item.id)!;
    let load = item.load;
    const carried = new Set<string>();
    for (const stop of list) {
      load += stop.units;
      assert.ok(load <= item.capacity, "more than the vehicle can carry");
      if (stop.kind === "pickup") stop.orders.forEach((id) => carried.add(id));
      else assert.ok(carried.delete(stop.orders[0]!), "delivered before it was picked up");
    }
    assert.equal(carried.size, 0, "picked up and never delivered");
    assert.ok(list.filter((stop) => stop.kind === "drop").length <= item.maxOrders);
  }
  for (const item of jobs) {
    const id = result.placed.get(item.id);
    assert.equal(id === undefined, result.unplaced.includes(item.id));
    if (id && item.cold) assert.ok(runners.find((one) => one.id === id)!.cold, "a fresh order without refrigerator");
  }
}

test("200 random days keep every rule, and in total beat the nearest neighbour clearly", () => {
  const random = randomFrom(99);
  const node = () => Math.floor(random() * 11) * 100 + Math.floor(random() * 11);
  const total = { ours: 0, nearest: 0, ourLate: 0, nearestLate: 0 };
  for (let day = 0; day < 200; day += 1) {
    const runners = Array.from({ length: 4 }, (_, i) => runner(`R${String(i)}`, node(), i === 3 ? { cold: true, capacity: 12, maxOrders: 9 } : {}));
    const jobs = Array.from({ length: 3 + Math.floor(random() * 7) }, (_, i) => {
      const hub = random() < 0.5 ? { hub: "H", hubNode: 505 } : { hub: "G", hubNode: 208 };
      return job(`J${String(i)}`, node(), { ...hub, units: 1 + Math.floor(random() * 3), cold: random() < 0.2, promisedAt: 1500 + random() * 5000, weight: 1 + Math.floor(random() * 3) });
    });
    const result = solve(runners, jobs, travel);
    check(runners, jobs, result);
    const placed = jobs.filter((item) => result.placed.has(item.id));
    const usual = nearestNeighbour(runners, placed, (a, b) => travel(a, b, "bike"));
    for (const item of runners) {
      const [mine, theirs] = [score(item, result.lists.get(item.id)!, travel), score(item, usual.get(item.id)!, travel)];
      total.ours += mine.drive;
      total.ourLate += mine.late;
      total.nearest += theirs.drive;
      total.nearestLate += theirs.late;
    }
  }
  assert.ok(total.ours < total.nearest * 0.9, `${String(total.ours)} s against ${String(total.nearest)} s`);
  assert.ok(total.ourLate < total.nearestLate * 0.6, `${String(total.ourLate)} late against ${String(total.nearestLate)}`);
});

test("small days are close to the best possible plan", () => {
  const random = randomFrom(5);
  const node = () => Math.floor(random() * 11) * 100 + Math.floor(random() * 11);
  let [ours, best] = [0, 0];
  for (let day = 0; day < 40; day += 1) {
    const runners = [runner("A", node()), runner("B", node())];
    const jobs = [0, 1, 2, 3].map((i) => job(`J${String(i)}`, node()));
    const cost = (lists: Map<string, Runner["stops"]>) => runners.reduce((sum, item) => sum + score(item, lists.get(item.id)!, travel).cost, 0);
    ours += cost(solve(runners, jobs, travel).lists);
    // Every order of the jobs and every choice of courier, each placed at its cheapest spot.
    let least = Infinity;
    const orders = (left: Job[]): Job[][] => (left.length === 0 ? [[]] : left.flatMap((item) => orders(left.filter((other) => other !== item)).map((rest) => [item, ...rest])));
    for (const order of orders(jobs)) {
      for (let choice = 0; choice < 16; choice += 1) {
        const lists = new Map<string, Runner["stops"]>(runners.map((item) => [item.id, []]));
        order.forEach((item, i) => {
          const taker = runners[(choice >> i) & 1]!;
          lists.set(taker.id, insert(taker, lists.get(taker.id)!, item, travel)!.stops);
        });
        least = Math.min(least, cost(lists));
      }
    }
    best += least;
  }
  assert.ok(ours <= best * 1.04, `${(100 * (ours / best - 1)).toFixed(1)}% over the best plan`);
});

test("an order that fits nowhere is reported, not forgotten", () => {
  const result = solve([runner("A", 0)], [job("cold", 303, { cold: true }), job("big", 303, { units: 9 }), job("fine", 303)], travel);
  assert.deepEqual(result.unplaced.sort(), ["big", "cold"]);
  assert.equal(result.placed.get("fine"), "A");
});

test("taking an order out leaves a clean list", () => {
  const { stops } = insert(runner("A", 0), [], job("one", 303), travel)!;
  const two = insert(runner("A", 0), stops, job("two", 404), travel)!.stops;
  assert.equal(two.filter((stop) => stop.kind === "pickup").length, 1, "one visit to the hub for both");
  assert.deepEqual(without(without(two, "one", 1), "two", 1), []);
});

test("the stop where a courier stands stays the first", () => {
  const list = insert(runner("A", 909), [], job("here", 909), travel)!.stops;
  const result = solve([runner("A", 909, { stops: list, fixed: 1 })], [job("new", 506)], travel);
  assert.equal(result.lists.get("A")![0], list[0]);
});
