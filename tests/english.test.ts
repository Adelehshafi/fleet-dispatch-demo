import assert from "node:assert/strict";
import { test } from "node:test";
import { SCENARIOS, Theatre } from "../sim/scenarios.ts";
import { city, world } from "./city.ts";

const PERSIAN = /[\u0600-\u06ff]/;

test("no Persian is left in English: names, addresses, messages, and every scenario", () => {
  const here = world();
  const texts: (string | null)[] = [...city.shown, ...city.quarters.map((quarter) => quarter.name), ...here.service.hubs.map((hub) => hub.label)];
  here.service.listen((entry) => texts.push(entry.text, JSON.stringify(entry.body)));
  here.warmUp();
  const theatre = new Theatre(here);
  for (const { id, title, about } of SCENARIOS) {
    const run = theatre.start(id);
    for (let second = 0; second < 3600 && !run.done; second += 1) {
      here.run(1);
      theatre.advance();
    }
    texts.push(title, about, run.usual, run.ours, ...run.steps.map((step) => step.text), ...run.marks.map((mark) => mark.label));
  }
  for (const order of here.service.orders.values()) texts.push(order.shop, order.customer, order.to.label, order.review);
  texts.push(...here.service.messages.map((message) => message.text));
  assert.deepEqual(texts.filter((text) => text !== null && (PERSIAN.test(text) || text.includes("undefined"))), []);
  assert.ok(city.shown.filter((name) => name !== "").length > 4000);
});
