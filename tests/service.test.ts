import assert from "node:assert/strict";
import { test } from "node:test";
import { distance } from "../core/city.ts";
import { isIban } from "../core/payout.ts";
import type { LogEntry, Order } from "../core/types.ts";
import { WRONG_CODE_LIMIT } from "../core/service.ts";
import { world } from "./city.ts";

/** A world where nothing happens unless the test makes it happen. */
function still() {
  const here = world();
  here.maxWaiting = 0;
  const [bike, truck] = ["bike", "truck"].map((kind) => [...here.service.couriers.values()].find((courier) => courier.profile.kind === kind)!);
  const order = (change: object = {}): Order => here.add({ shop: "فروشگاه", hub: "HUB-VA", to: here.doorNear(51.42, 35.772), priority: "normal", units: 1, ...change });
  const deliver = (item: Order, change: object = {}) =>
    here.service.deliver({ order: item.id, courier: item.courier!, code: item.code, lng: item.to.lng, lat: item.to.lat, accuracy: 9, key: `${item.id}/1`, ...change }, here.now);
  const onBoard = () => {
    const item = order();
    here.service.assign(item.id, bike!.profile.id, item.version, here.now);
    here.service.arrive(bike!.profile.id, here.now);
    here.service.pickup(bike!.profile.id, here.now);
    return item;
  };
  return { here, service: here.service, bike: bike!, truck: truck!, order, deliver, onBoard };
}

test("the customer's code closes an order once, however often the phone asks", () => {
  const { service, bike, deliver, onBoard } = still();
  const item = onBoard();
  const before = bike.tally.delivered;
  assert.deepEqual([deliver(item), deliver(item), deliver(item)].map((answer) => answer.ok), [true, true, true]);
  assert.equal(bike.tally.delivered, before + 1);
  assert.equal(service.orders.get(item.id)!.status, "delivered");
  assert.equal(deliver(item, { key: "other" }).ok, false);
});

test("guessing the code ends after five tries, and then even the right code does not help", () => {
  const { deliver, onBoard } = still();
  const item = onBoard();
  const wrong = item.code === "0000" ? "1111" : "0000";
  const answers = Array.from({ length: WRONG_CODE_LIMIT }, (_, i) => deliver(item, { code: wrong, key: `try${String(i)}` }));
  assert.deepEqual(answers.map((answer) => (answer.ok ? 200 : answer.status)), [403, 403, 403, 403, 423]);
  const late = deliver(item, { key: "right" });
  assert.equal(late.ok ? 200 : late.status, 423);
  assert.equal(item.status, "on_board");
});

test("far from the door nothing is closed without the code, and with it a manager still gets to see it", () => {
  const { deliver, onBoard } = still();
  const item = onBoard();
  const far = { lng: item.to.lng + 0.02 };
  const answer = deliver(item, { ...far, code: null, key: "a" });
  assert.equal(answer.ok ? 200 : answer.status, 422);
  assert.deepEqual(deliver(item, { ...far, key: "b" }), { ok: true, flagged: true });
  assert.ok(item.review);
});

test("of two managers with the same screen, one wins and the other is told", () => {
  const { here, service, bike, truck, order } = still();
  const item = order();
  const seen = item.version;
  assert.equal(service.assign(item.id, bike.profile.id, seen, here.now).ok, true);
  const second = service.assign(item.id, truck.profile.id, seen, here.now);
  assert.equal(second.ok ? 200 : second.status, 409);
  assert.equal(item.courier, bike.profile.id);
  assert.equal(truck.stops.length, 0);
});

test("fresh orders go only to a refrigerator, and nobody carries more than fits", () => {
  const { here, service, bike, truck, order } = still();
  const fresh = order({ priority: "fresh" });
  const refused = service.assign(fresh.id, bike.profile.id, fresh.version, here.now);
  assert.equal(refused.ok ? 200 : refused.status, 422);
  assert.equal(service.assign(fresh.id, truck.profile.id, fresh.version, here.now).ok, true);
  const big = order({ units: 30 });
  assert.equal(service.assign(big.id, bike.profile.id, big.version, here.now).ok, false);
});

test("cancelling is free at the hub and costs the way back on the road", () => {
  const { here, service, bike, order, onBoard } = still();
  const early = order();
  service.assign(early.id, bike.profile.id, early.version, here.now);
  assert.deepEqual(service.cancel(early.id, here.now), { ok: true, fee: 0, hub: null });
  assert.equal(bike.stops.length, 0);
  const late = onBoard();
  const answer = service.cancel(late.id, here.now);
  assert.ok(answer.ok && answer.fee >= 300_000 && answer.hub);
  assert.equal(late.status, "returning");
  assert.equal(bike.stops[0]!.kind, "return");
  assert.equal(service.cancel(late.id, here.now).ok, false);
});

test("an automatic plan can be taken back", () => {
  const { here, service, order } = still();
  const items = [order(), order(), order()];
  service.dispatch(here.now);
  assert.ok(items.every((item) => item.status === "assigned"));
  assert.equal(service.undo(here.now), 3);
  assert.ok(items.every((item) => item.status === "waiting" && item.courier === null));
  assert.ok([...service.couriers.values()].every((courier) => courier.stops.length === 0));
});

test("a customer sees the courier only when theirs is the next stop", () => {
  const { here, service, bike, order } = still();
  const items = [order(), order({ to: here.doorNear(51.44, 35.79) })];
  for (const item of items) service.assign(item.id, bike.profile.id, item.version, here.now);
  service.arrive(bike.profile.id, here.now);
  service.pickup(bike.profile.id, here.now);
  const [next, later] = items.map((item) => service.customerView(item.id, here.now)).sort((a, b) => a.stopsBefore! - b.stopsBefore!);
  assert.ok(next!.place && next!.route);
  assert.deepEqual([later!.place, later!.route, later!.stopsBefore], [null, null, 1]);
});

test("the customer's code never gets into the log", () => {
  const { service, onBoard } = still();
  const entries: LogEntry[] = [];
  service.listen((entry) => entries.push(entry));
  const { code } = onBoard();
  const persian = [...code].map((digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]).join("");
  const text = JSON.stringify(entries);
  assert.ok(text.includes("کد تحویل"));
  assert.ok(!text.includes(persian) && !text.includes(`"${code}"`));
});

test("an hour of work: every order is somewhere, promises hold, and guesses are close", () => {
  const here = world();
  here.warmUp();
  const { service } = here;
  const errors: number[] = [];
  for (let minute = 0; minute < 60; minute += 1) {
    here.run(60);
    service.guard(here.now);
    if (minute % 4 === 0) service.dispatch(here.now);
    for (const phone of here.phones.values()) {
      const guess = service.couriers.get(phone.id)!.tracker.estimate(here.now);
      errors.push(distance(guess.lng, guess.lat, phone.lng, phone.lat));
    }
  }
  const orders = [...service.orders.values()];
  const stops = [...service.couriers.values()].flatMap((courier) => courier.stops.filter((stop) => stop.kind === "drop").flatMap((stop) => stop.orders));
  assert.equal(new Set(stops).size, stops.length, "an order in two lists");
  const open = orders.filter((order) => order.status === "assigned" || order.status === "on_board").map((order) => order.id);
  assert.deepEqual(open.sort(), stops.sort());
  const closed = orders.filter((order) => order.status === "delivered");
  const late = closed.filter((order) => order.closedAt! > order.promisedAt + 60_000);
  assert.ok(closed.length >= 25 && late.length <= closed.length * 0.1, `${String(late.length)} of ${String(closed.length)} late`);
  errors.sort((a, b) => a - b);
  assert.ok(errors[Math.floor(errors.length * 0.95)]! < 60, `95% of the guesses within ${errors[Math.floor(errors.length * 0.95)]!.toFixed(0)} m`);
  assert.ok([...service.couriers.values()].every((courier) => isIban(courier.profile.iban)));
});
