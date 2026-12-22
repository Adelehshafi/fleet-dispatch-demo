import { mkdirSync } from "node:fs";
import { issue } from "./auth.ts";
import { FleetApp } from "./app.ts";
import { sampleFleet } from "./city.ts";

const { FLEET_SECRET: secret, PORT = "8787", HOST = "127.0.0.1", DATABASE = "data/fleet.sqlite" } = process.env;
if (!secret) {
  console.error("Set FLEET_SECRET to a random text of at least 32 characters first.");
  process.exit(1);
}
if (process.argv[2] === "token") {
  // npm run server -- token dispatcher        npm run server -- token customer ORD-9128
  const [, , , role = "dispatcher", sub = "*"] = process.argv;
  if (role !== "dispatcher" && role !== "driver" && role !== "customer") throw new Error("The role is dispatcher, driver or customer.");
  console.log(issue({ role, sub, exp: Date.now() + 12 * 3_600_000 }, secret));
  process.exit(0);
}

mkdirSync("data", { recursive: true });
const app = new FleetApp({ ...(await sampleFleet()), secret, database: DATABASE });
const port = await app.listen(Number(PORT), HOST);
console.log(`Dispatch centre on http://${HOST}:${String(port)}, ${String(app.service.couriers.size)} couriers, ${String(app.service.orders.size)} orders`);

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void app.close().then(() => process.exit(0)); });
