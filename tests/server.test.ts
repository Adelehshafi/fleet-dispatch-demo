import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { WebSocket } from "ws";
import type { Order } from "../core/types.ts";
import { FleetApp } from "../server/app.ts";
import { issue, verify, type Role } from "../server/auth.ts";
import { sampleFleet } from "../server/city.ts";
import { DriverPhone } from "../server/drivers.ts";
import { START } from "./city.ts";

const secret = "only-for-the-tests-0123456789-abcdefgh";
const folder = mkdtempSync(join(tmpdir(), "fleet-"));
const { network, hubs, couriers } = await sampleFleet();
const team = couriers.filter((courier) => ["DRV-402", "DRV-421", "DRV-427"].includes(courier.id));
let now = START;
let app: FleetApp;
let url: string;

const open = async () => {
  app = new FleetApp({ network, hubs, couriers: team, secret, database: join(folder, "fleet.sqlite"), clock: () => now, every: 15 });
  url = `http://127.0.0.1:${String(await app.listen(0))}`;
};
before(open);
after(async () => {
  await app.close();
  rmSync(folder, { recursive: true });
});

const token = (role: Role, sub = "*", lasts = 3_600_000 * 5) => issue({ role, sub, exp: now + lasts }, secret);
async function call(path: string, { as = token("dispatcher"), body }: { as?: string; body?: unknown } = {}) {
  const answer = await fetch(url + path, { method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${as}` }, body: body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body) });
  return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
}
const order = (id: string, change: object = {}) => ({ id, shop: "کتاب‌فروشی", customer: "مشتری آزمایشی", hub: "HUB-VA", priority: "normal", units: 1, promised_at: now + 3 * 3_600_000, lng: 51.42, lat: 35.772, address: "خیابان آزمایش", ...change });

/** A WebSocket that remembers what it heard. */
function listen(path: string, as: string) {
  const socket = new WebSocket(url.replace("http", "ws") + path, ["bearer", as]);
  const heard: Record<string, unknown>[] = [];
  socket.on("message", (data) => heard.push(JSON.parse((data as Buffer).toString()) as Record<string, unknown>));
  const closed = new Promise<number>((done) => socket.on("close", done));
  const refused = new Promise<number | null>((done) => { socket.on("unexpected-response", (_, answer) => { done(answer.statusCode ?? 0); }); socket.on("open", () => { done(null); }); });
  socket.on("error", () => undefined);
  return { socket, heard, closed, refused };
}
async function until(what: () => boolean, name: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (what()) return;
    await pause(10);
  }
  assert.fail(`never happened: ${name}`);
}

test("a changed or expired token is not accepted", () => {
  const good = issue({ role: "driver", sub: "DRV-402", exp: 1000 }, secret);
  assert.equal(verify(good, secret, 999)?.sub, "DRV-402");
  assert.equal(verify(good, secret, 1001), null);
  const forged = `${Buffer.from(JSON.stringify({ role: "dispatcher", sub: "*", exp: 9e15 })).toString("base64url")}.${good.split(".")[1]!}`;
  for (const bad of ["", ".", "a.b", forged, `${good}x`, `${good}.x`]) assert.equal(verify(bad, secret, 0), null);
});

test("everyone gets only what belongs to them", async () => {
  assert.equal((await call("/v1/fleet", { as: "nobody" })).status, 401);
  assert.equal((await call("/v1/fleet", { as: token("driver", "DRV-402") })).status, 403);
  assert.equal((await call("/v1/dispatch", { as: token("customer", "A"), body: {} })).status, 403);
  assert.equal(await listen("/v1/fleet/stream", token("driver", "DRV-402")).refused, 403);
  assert.equal(await listen("/v1/fleet/couriers/DRV-421/location", token("driver", "DRV-402")).refused, 403);
  assert.equal(await listen("/v1/fleet/stream", "nobody").refused, 401);
});

test("wrong input is explained, not stored", async () => {
  for (const change of [{ units: 0 }, { units: "2" }, { priority: "now" }, { lng: 10 }, { hub: "NOWHERE" }, { promised_at: 5 }, { customer: "" }]) {
    const { status, body } = await call("/v1/orders", { body: order("BAD", change) });
    assert.equal(status, 422, JSON.stringify(change));
    assert.ok(body.reason);
  }
  assert.equal((await call("/v1/orders", { body: "{" })).status, 422);
  assert.equal((await call("/v1/orders", { body: `{"a":"${"x".repeat(70_000)}"}` })).status, 413);
  assert.equal((await call("/v1/nothing")).status, 404);
  assert.equal(app.service.orders.size, 0);
});

test("a phone that floods the server, and one that was replaced, are cut off", async () => {
  const path = "/v1/fleet/couriers/DRV-427/location";
  const first = listen(path, token("driver", "DRV-427"));
  await first.refused;
  const second = listen(path, token("driver", "DRV-427"));
  await second.refused;
  assert.equal(await first.closed, 4001);
  second.socket.send("not json");
  await until(() => second.heard.some((message) => message.type === "error"), "the error");
  const packet = { seq: 1, at: now, lng: 51.41, lat: 35.75, accuracy: 9, speed: 0, next: -1, battery: 80, fuel: 80 };
  for (let i = 0; i < 40; i += 1) second.socket.send(JSON.stringify({ ...packet, seq: i }));
  assert.equal(await second.closed, 4008);
});

test("orders travel from the shop to the door over real connections, through a lost one and a restart", async () => {
  const manager = listen("/v1/fleet/stream", token("dispatcher"));
  await manager.refused;
  const code = async (id: string) => String((await call("/v1/track", { as: token("customer", id) })).body.code);
  const phones = team.map((profile, i) => new DriverPhone({ url, secret, network, profile, code, clock: () => now }, hubs[i]!));
  let drive = true;
  // Eight seconds of the street in every few milliseconds of the test.
  const driving = (async () => {
    while (drive) {
      now += 8000;
      await Promise.all(phones.map((phone) => phone.step(8)));
      await pause(4);
    }
  })();

  await until(() => [...app.service.couriers.values()].every((courier) => courier.tracker.fix), "the first positions");
  const ids = ["T-1", "T-2", "T-3"];
  for (const [i, id] of ids.entries()) assert.equal((await call("/v1/orders", { body: order(id, { lng: 51.40 + i * 0.012, lat: 35.75 + i * 0.012 }) })).status, 200);
  const repeated = await call("/v1/orders", { body: order("T-1") });
  assert.deepEqual([repeated.status, "code" in repeated.body], [200, false]);
  assert.equal(app.service.orders.size, 3, "the same order twice");

  // Two managers at the same moment.
  const { version } = app.service.orders.get("T-1")!;
  const both = await Promise.all(["DRV-402", "DRV-421"].map((courier) => call("/v1/orders/T-1/assign", { body: { courier, version } })));
  assert.deepEqual(both.map((answer) => answer.status).sort(), [200, 409]);
  assert.equal((await call("/v1/dispatch", { body: {} })).status, 200);

  const status = (id: string) => app.service.orders.get(id)!.status;
  await until(() => ids.some((id) => status(id) === "on_board"), "a pickup");
  const waiting = ids.find((id) => status(id) === "on_board")!;
  const customer = listen("/v1/track", token("customer", waiting));
  await until(() => customer.heard.length > 0, "the customer's page");
  phones.forEach((phone) => { phone.drop(); });
  await until(() => status(waiting) === "delivered", "the first delivery");
  await until(() => customer.heard.at(-1)!.status === "delivered", "the news for the customer");

  drive = false;
  await driving;
  const before = structuredClone([...app.service.orders.values()]) as Order[];
  const { received, writes } = app.store.positions;
  assert.ok(received > 20 && writes < received / 3, `${String(writes)} writes for ${String(received)} positions`);
  assert.ok(!JSON.stringify(manager.heard).includes('"code":"'), "a manager saw a customer's code");
  assert.ok(manager.heard.some((message) => message.type === "event") && manager.heard.some((message) => message.type === "places"));
  phones.forEach((phone) => { phone.close(); });
  await app.close();

  await open();
  assert.deepEqual([...app.service.orders.values()].map(({ id, status: state, courier }) => ({ id, state, courier })), before.map(({ id, status: state, courier }) => ({ id, state, courier })));
  assert.ok([...app.service.couriers.values()].every((courier) => courier.tracker.fix), "the places are still known");
  const again = listen("/v1/fleet/stream", token("dispatcher"));
  await until(() => again.heard.some((message) => message.type === "fleet"), "the map after the restart");
});
