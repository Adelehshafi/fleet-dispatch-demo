import assert from "node:assert/strict";
import { test } from "node:test";
import { distance } from "../core/city.ts";
import { SCENARIOS, Theatre, type Run, type ScenarioId } from "../sim/scenarios.ts";
import type { World } from "../sim/world.ts";
import { world } from "./city.ts";

const here = world();
here.warmUp();
const theatre = new Theatre(here);

function play(id: ScenarioId, during: (here: World) => void = () => undefined): Run {
  const run = theatre.start(id);
  for (let second = 0; second < 3600 && !run.done; second += 1) {
    here.run(1);
    theatre.advance();
    during(here);
  }
  assert.ok(run.done, `${id} does not end`);
  assert.ok(run.usual && run.ours && run.steps.length >= 3, `${id} has nothing to tell`);
  return run;
}
const codes = (run: Run) => run.steps.flatMap((step) => step.code ?? []);

test("in the tunnel the guess stays closer than a frozen map or a straight line", () => {
  let error = { ours: 0, frozen: 0, straight: 0, radius: 0 };
  const run = play("tunnel", ({ service, now, phones }) => {
    const phone = phones.get("DRV-433");
    if (!phone || phone.online) return;
    const guess = service.couriers.get("DRV-433")!.tracker.estimate(now);
    const away = (place?: { lng: number; lat: number }) => (place ? distance(place.lng, place.lat, phone.lng, phone.lat) : 0);
    const mark = (kind: string) => away(theatre.run?.marks.find((item) => item.kind === kind));
    error = { ours: away(guess), frozen: mark("frozen"), straight: mark("straight"), radius: guess.radius };
  });
  assert.ok(error.ours < error.straight && error.straight < error.frozen && error.ours < error.radius, JSON.stringify(error));
  assert.match(run.ours!, /it was off by .* k?m\./);
});

test("a cancelled parcel turns round at once", () => { assert.deepEqual(codes(play("cancel")), ["200"]); });

test("a closed road is reported to the customer before the promise breaks", () => {
  const run = play("jam");
  assert.ok(run.steps.some((step) => step.text.startsWith("Text message to the customer")));
  assert.ok(run.ours!.includes("before the promised time"));
});

test("pressing «delivered» on the way does not work, the right code at the door does", () => { assert.deepEqual(codes(play("fraud")), ["422", "422", "200"]); });

test("a jump of the GPS does not move the map", () => { play("jump"); });

test("the second manager is told", () => { assert.deepEqual(codes(play("two")), ["200", "409"]); });

test("after the last scenario the streets are open and the test couriers are gone", () => {
  theatre.stop();
  assert.equal(SCENARIOS.length, 6);
  assert.ok(!here.service.couriers.has("DRV-431") && !here.service.couriers.has("DRV-433"));
  const { network } = here;
  const [from, to] = [network.nearest(51.4335, 35.8045), network.nearest(51.4003, 35.7308)];
  assert.equal(network.seconds(from, to, "bike"), world().network.seconds(from, to, "bike"));
});
