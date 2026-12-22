import assert from "node:assert/strict";
import { test } from "node:test";
import { distance } from "../core/city.ts";
import { LastMessageWins } from "../core/legacy.ts";
import { junctionAhead, metresAfter, spotOn } from "../core/network.ts";
import { nextFixIn } from "../core/polling.ts";
import { Tracker } from "../core/tracking.ts";
import type { Packet } from "../core/types.ts";
import { START, busy } from "./city.ts";

const network = busy();
const route = network.route(network.nearest(51.4098, 35.7572), network.nearest(51.4335, 35.8045), "bike")!;

/** What a phone sends that drives exactly as planned. */
function at(seconds: number, change: Partial<Packet> = {}): Packet {
  const along = metresAfter(route, seconds);
  const { lng, lat } = spotOn(route, along);
  return { courier: "DRV-402", seq: seconds, at: START + seconds * 1000, lng, lat, accuracy: 8, speed: 9, next: junctionAhead(route, along).node, battery: 80, fuel: 80, ...change };
}

function onTheWay(until: number): Tracker {
  const tracker = new Tracker();
  tracker.accept(at(0));
  tracker.follow(route, 0, START);
  for (let seconds = 10; seconds <= until; seconds += 10) assert.equal(tracker.accept(at(seconds)), "ok");
  return tracker;
}

test("without signal the guess stays on the streets and says how wrong it may be", () => {
  const tracker = onTheWay(120);
  for (const silent of [60, 180, 300]) {
    const guess = tracker.estimate(START + (120 + silent) * 1000);
    const truth = at(120 + silent);
    const error = distance(guess.lng, guess.lat, truth.lng, truth.lat);
    assert.equal(guess.signal, "estimated");
    assert.ok(error < guess.radius, `${String(silent)} s: ${error.toFixed(0)} m away, promised at most ${guess.radius.toFixed(0)} m`);
  }
  assert.equal(tracker.estimate(START + 120_000 + 9 * 60_000).signal, "lost");
});

test("old and repeated messages do not move a courier back", () => {
  const tracker = onTheWay(200);
  const before = tracker.estimate(START + 200_000);
  assert.equal(tracker.accept(at(100)), "old");
  assert.equal(tracker.accept(at(200)), "old");
  assert.deepEqual(tracker.estimate(START + 200_000), before);
  const usual = new LastMessageWins();
  usual.accept(at(200));
  usual.accept(at(100));
  assert.equal(usual.place!.lat, at(100).lat, "the usual way does go back");
});

test("one impossible jump is refused, three that agree are believed", () => {
  const tracker = onTheWay(100);
  const stray = (seq: number) => ({ courier: "DRV-402", seq, at: START + seq * 1000, lng: 51.35, lat: 35.68, accuracy: 10, speed: 0, next: -1, battery: 80, fuel: 80 });
  assert.equal(tracker.accept(stray(110)), "jump");
  assert.equal(tracker.accept(at(120)), "ok");
  assert.equal(tracker.accept(stray(130)), "jump");
  assert.equal(tracker.accept(stray(140)), "jump");
  assert.notEqual(tracker.accept(stray(150)), "jump");
});

test("a blurry position is not used", () => {
  const tracker = onTheWay(50);
  assert.equal(tracker.accept(at(60, { accuracy: 900 })), "blurry");
});

test("a parked phone sleeps, the last metres are watched closely, a weak battery is spared", () => {
  const moving = { speed: 12, metresToStop: 3000, stillFor: 0, battery: 80 };
  assert.equal(nextFixIn({ ...moving, speed: 0, stillFor: 300 }), 60);
  assert.equal(nextFixIn({ ...moving, metresToStop: 200 }), 3);
  assert.equal(nextFixIn({ ...moving, battery: 10 }), nextFixIn(moving) * 2);
  assert.ok(nextFixIn(moving) >= 5);
});
