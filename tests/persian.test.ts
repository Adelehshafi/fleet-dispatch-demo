import assert from "node:assert/strict";
import { test } from "node:test";

// The language is chosen once, when the files load, so it has to be set before them.
process.env.FLEET_LANG = "fa";
const { clock, digits, inMinutes, km, minutes, money, orderNumber } = await import("../core/text.ts");
const { Theatre } = await import("../sim/scenarios.ts");
const { world } = await import("./city.ts");

test("people read Persian digits and words", () => {
  assert.equal(km(12_430), "۱۲٫۴ کیلومتر");
  assert.equal(km(430), "۴۳۰ متر");
  assert.deepEqual([minutes(1440), inMinutes(1440)], ["۲۴ دقیقه", "۲۴ دقیقه"]);
  assert.equal(money(500_000), "۵۰٬۰۰۰ تومان");
  assert.equal(orderNumber("ORD-0429"), "۰۴۲۹");
  assert.equal(digits("8429"), "۸۴۲۹");
  assert.equal(clock(Date.parse("2026-12-22T13:10:00Z")), "۱۶:۴۰");
});

test("a whole scenario is told in Persian, with Persian addresses", () => {
  const here = world();
  here.warmUp();
  const theatre = new Theatre(here);
  const run = theatre.start("fraud");
  for (let second = 0; second < 3600 && !run.done; second += 1) {
    here.run(1);
    theatre.advance();
  }
  const texts = [...run.steps.map((step) => step.text), run.usual!, run.ours!, ...[...here.service.orders.values()].flatMap((order) => [order.shop, order.customer, order.to.label])];
  assert.deepEqual(texts.filter((text) => /[A-Za-z]/.test(text)), []);
});
