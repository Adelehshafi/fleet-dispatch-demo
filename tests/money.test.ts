import assert from "node:assert/strict";
import { test } from "node:test";
import { PAYA_LIMIT, emptyTally, isIban, nextPayaRound, payaFile, payaOrders, payout } from "../core/payout.ts";
import { sampleIban } from "../sim/world.ts";
import { clock, counted, inMinutes, km, minutes, money, orderNumber } from "../core/text.ts";

test("nothing gets lost between what was earned, the fee and what is paid", () => {
  for (const metres of [0, 1, 333, 12_345, 98_765]) {
    const money = payout("bike", { ...emptyTally(), delivered: 7, returned: 1, metres });
    assert.equal(money.fee + money.net, money.gross);
    assert.ok([money.gross, money.fee, money.net].every(Number.isInteger));
  }
});

test("an amount over the Paya limit is split without losing a Rial", () => {
  assert.deepEqual(payaOrders(PAYA_LIMIT), [PAYA_LIMIT]);
  const parts = payaOrders(PAYA_LIMIT * 2 + 7);
  assert.equal(parts.length, 3);
  assert.equal(parts.reduce((sum, part) => sum + part, 0), PAYA_LIMIT * 2 + 7);
});

test("the next Paya round is found, also after the last one of the day", () => {
  assert.equal(nextPayaRound(16 * 60 + 40), "18:45");
  assert.equal(nextPayaRound(18 * 60 + 45), "03:45");
  assert.equal(nextPayaRound(0), "03:45");
});

test("account numbers are checked, and one wrong digit is noticed", () => {
  // The example from the documentation of the Central Bank of Iran's format.
  assert.ok(isIban("IR062960000000100324200001"));
  const iban = sampleIban(12);
  assert.ok(isIban(iban));
  for (let i = 4; i < 26; i += 1) assert.ok(!isIban(iban.slice(0, i) + String((Number(iban[i]) + 1) % 10) + iban.slice(i + 1)));
  assert.ok(!isIban("IR00"));
});

test("the bank file has one line for each payment", () => {
  const file = payaFile([{ iban: sampleIban(1), name: 'Sara "Second"', net: PAYA_LIMIT + 5 }]);
  assert.equal(file.split("\r\n").length, 3);
  assert.match(file, /"Sara ""Second"""/);
});

test("people read plain English, with dollars at the sample rate", () => {
  assert.deepEqual([km(12_430), km(430), km(4)], ["12.4 km", "430 m", "less than 10 m"]);
  assert.deepEqual([minutes(1440), inMinutes(1440), inMinutes(20)], ["24 min", "24 minutes", "1 minute"]);
  assert.deepEqual([minutes(7200), minutes(10_740)], ["2 hr", "2 hr 59 min"]);
  assert.deepEqual([counted(1, "order"), counted(1200, "order"), counted(2, "try", "tries")], ["1 order", "1,200 orders", "2 tries"]);
  assert.equal(money(500_000), "$2.00");
  assert.equal(orderNumber("ORD-0429"), "0429");
  assert.equal(clock(Date.parse("2026-12-22T13:10:00Z")), "4:40\u00a0PM");
});
