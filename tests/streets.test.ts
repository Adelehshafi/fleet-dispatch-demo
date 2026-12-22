import assert from "node:assert/strict";
import { test } from "node:test";
import { distance } from "../core/city.ts";
import { metresAfter, secondsTo, spotOn } from "../core/network.ts";
import { flatDistance } from "../core/legacy.ts";
import { busy, city, quiet } from "./city.ts";

type Place = readonly [lng: number, lat: number];
const [VANAK, TAJRISH, BAZAAR]: readonly [Place, Place, Place] = [[51.4098, 35.7572], [51.4335, 35.8045], [51.4215, 35.6765]];
const TRIPS: readonly (readonly [Place, Place])[] = [[VANAK, TAJRISH], [TAJRISH, BAZAAR], [BAZAAR, VANAK]];

test("a way is unbroken, goes with the traffic and avoids what a motorcycle may not use", () => {
  const network = busy();
  const { edges } = city;
  for (const [from, to] of TRIPS) {
    const route = network.route(network.nearest(...from), network.nearest(...to), "bike")!;
    for (let i = 1; i < route.metresAt.length; i += 1) {
      const metres = distance(route.line[i * 2 - 2]!, route.line[i * 2 - 1]!, route.line[i * 2]!, route.line[i * 2 + 1]!);
      assert.ok(metres < 1500 && route.metresAt[i]! >= route.metresAt[i - 1]!, "a gap in the way");
    }
    const seen: number[] = [];
    route.edges.forEach((edge, i) => { if (edge >= 0 && edge !== seen.at(-1)) seen.push(edge); if (i > 0 && edge >= 0) assert.ok(!network.isLongTunnel(edge), "a motorcycle in a long tunnel"); });
    // Where a one-way street is used, the way must go from its start to its end.
    for (const edge of seen.filter((item) => edges.oneway[item] === 1)) {
      const at = route.edges.indexOf(edge);
      const last = route.edges.lastIndexOf(edge);
      const start = edges.line[edge]!;
      const nearStart = (i: number) => distance(route.line[i * 2]!, route.line[i * 2 + 1]!, start[0]!, start[1]!);
      assert.ok(nearStart(at) <= nearStart(last) + 1, "against a one-way street");
    }
  }
});

test("the way on the streets is longer than the straight line, and the flat formula is wrong by hundreds of metres", () => {
  const network = quiet();
  const straight = distance(...VANAK, ...BAZAAR);
  const route = network.route(network.nearest(...VANAK), network.nearest(...BAZAAR), "van")!;
  assert.ok(route.metres > straight * 1.1);
  assert.ok(Math.abs(flatDistance(51.35, 35.75, 51.45, 35.75) - distance(51.35, 35.75, 51.45, 35.75)) > 1500);
});

test("traffic and closed streets change the way at once", () => {
  const [calm, rush] = [quiet(), busy()];
  const [from, to] = [calm.nearest(...TAJRISH), calm.nearest(...BAZAAR)];
  assert.ok(rush.seconds(from, to, "van") > calm.seconds(from, to, "van") * 1.2);
  const route = calm.route(from, to, "van")!;
  const closed = [...new Set(route.edges)].filter((edge) => edge >= 0 && city.edges.road[edge] === 0);
  const before = calm.seconds(from, to, "van");
  calm.setClosed(closed, true);
  const other = calm.route(from, to, "van")!;
  assert.ok(other.seconds > before && !other.edges.some((edge) => closed.includes(edge)));
  calm.setClosed(closed, false);
  assert.equal(calm.seconds(from, to, "van"), before);
});

test("places on a way and seconds on it can be converted both ways", () => {
  const network = busy();
  const route = network.route(network.nearest(...VANAK), network.nearest(...TAJRISH), "bike")!;
  for (const along of [0, 250, 1800, route.metres]) assert.ok(Math.abs(metresAfter(route, secondsTo(route, along)) - along) < 0.5);
  const end = spotOn(route, route.metres);
  assert.ok(distance(end.lng, end.lat, city.lng[route.to]!, city.lat[route.to]!) < 1);
});
