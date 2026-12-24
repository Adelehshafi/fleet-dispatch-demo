# Delivery Dispatch and Live Fleet Tracking

FleetFlow gives each order to the best courier, plans routes on the real streets of Tehran, and shows every courier live, to both the dispatcher and the customer.

**[Open the live demo](https://adelehshafi.github.io/fleet-dispatch-demo/)** · [فارسی](README.fa.md)

![Live fleet map](docs/map.jpg)

> The couriers, customers, stores, account numbers, and traffic are made up. The live demo runs on static hosting without a server: the same dispatch code runs in your browser, and the couriers’ phones are simulated. The real WebSocket server is in the `server` folder. This demo is not connected to any map provider, bank, text message service, or real phone.

## Where to start

1. Click **Assign the best couriers**. The result is compared with the “closest courier” approach for the same orders, and **Why these couriers?** explains each choice.
2. Drag an order onto another courier. Before you drop it, you can see how many minutes it would add to their route.
3. Open an order that is in progress and choose **Customer view**. On the courier’s phone, enter a wrong code or go offline.
4. In the console, run one of six failures: a lost signal in a tunnel, a cancellation on the way, a closed expressway, a fake delivery, a GPS jump, or two managers assigning the same order.
5. **Code before and after** puts the usual code next to the code in this project, with numbers measured on the spot.

![Assignment result and courier schedule](docs/dispatch.jpg)

## Problems, solutions, and their tests

| Problem | Solution | Test |
|---|---|---|
| An order goes to the courier who is closest on the map, not by road | Driving times on real streets, including one-way rules, traffic, and the motorcycle ban in long tunnels | [streets](tests/streets.test.ts) |
| Choosing the nearest neighbor creates long routes and delays | Each order goes where it adds the least driving and delay to a courier’s schedule, and then the whole schedule is improved | [dispatch](tests/dispatch.test.ts), 200 random days |
| The map freezes in a tunnel | The courier’s position is estimated along the planned route, and a circle shows the uncertainty | [tracking](tests/tracking.test.ts) and [scenarios](tests/scenarios.test.ts) |
| An old message or a GPS jump moves the courier | Every message has a sequence number, and impossible speeds are rejected | [tracking](tests/tracking.test.ts) |
| Two managers give the same order to two couriers | Every order has a version number, so the second manager gets a 409 response | [server](tests/server.test.ts), with two simultaneous requests |
| A courier taps “Delivered” from far away or guesses the code | A customer code, a distance check, and a lock after five wrong codes | [service](tests/service.test.ts) |
| A phone sends the same delivery several times | A unique key for every request | [service](tests/service.test.ts) |
| The server restarts | Orders and schedules are saved immediately, and courier positions are saved together every 5 seconds | [server](tests/server.test.ts), with a dropped connection and a restart |
| A customer sees other people’s addresses | The courier’s position is visible only when that customer’s delivery is next | [service](tests/service.test.ts) |

The “before” code exists only in [core/legacy.ts](core/legacy.ts), and the system never uses it. The tests and the console run it to show the difference.

![Customer view on a phone](docs/phone.jpg)

## Technical decisions

- **One codebase for the server and the page.** The rules live in `core` and do not depend on a browser, a database, or WebSocket. That is why the live demo shows the same logic the server runs.
- **Routes are calculated in advance.** The map has about 67,000 intersections. The travel time from everywhere to each destination is calculated once and kept, so comparing all couriers takes only a few lookups.
- **Haversine is not enough.** The formula corrects for the curve of the earth, not for one-way streets and expressways. It is used for hub areas and the distance to the door, never for choosing a courier.
- **The database is not touched by every message.** The latest courier positions are kept in memory. With several servers, Redis would take over this role with `GEOADD` and `GEOSEARCH`; [`GEORADIUS` has been deprecated since version 6.2](https://redis.io/docs/latest/commands/georadiusbymember). This demo runs on one server and does not include Redis.
- **The phone decides when to read the GPS.** Once a minute when the courier is standing still, every 3 seconds near the destination, and half as often when the battery is low.
- **No tokens in URLs.** Addresses end up in server logs, so the WebSocket token is sent in a header. Delivery codes never appear in logs or in responses to managers.
- **Paya is not a payment gateway.** Paya is the Iranian interbank system that settles transfers in batches, several times a day. The system creates the payment file in Iranian rials, validates the IBANs, and splits amounts above the limit.
- **Two languages, one build.** The page opens in English and switches to Persian, including the reading direction, numbers, dates, and currency. Amounts are stored in rials and shown in US dollars at a sample rate in English.

![The usual code and the code in this system](docs/code.jpg)

## Run it yourself

You need Node 24.2 or later. For the simulated page:

```bash
npm install
npm run dev
```

For the real server, with 14 test phones driving through the streets:

```bash
export FLEET_SECRET=$(openssl rand -hex 32)
npm run server                      # http://127.0.0.1:8787
npm run drivers                     # in a second terminal, with the same FLEET_SECRET
npm run -s server -- token dispatcher   # a dispatcher token for your requests
```

Server messages are in English. Set `FLEET_LANG=fa` for Persian.

| Address | Purpose |
|---|---|
| `POST /v1/orders` | Create an order |
| `POST /v1/dispatch` | Assign all waiting orders automatically |
| `POST /v1/orders/{id}/assign` | Assign an order by hand, with its version number |
| `POST /v1/orders/{id}/cancel` | Cancel an order, with a return fee |
| `POST /v1/orders/{id}/deliver` | Complete a delivery with the customer’s code |
| `GET /v1/fleet` and `WSS /v1/fleet/stream` | Fleet status and live updates for the dispatcher |
| `WSS /v1/fleet/couriers/{id}/location` | Positions from a courier’s phone |
| `GET /v1/track` and `WSS /v1/track` | The customer’s page |

Tests:

```bash
npm run check           # types, linting, tests, and the page build
npm run test:browser    # the same page in Chromium, from 320 to 2560 pixels
```

## What this demo does not include

- A real courier app for Android and iOS. The phones are simulated.
- Live traffic. The evening rush is modeled from the type of each street; a real deployment would need data from a traffic provider.
- Sending text messages or money. The messages and the payment file are created but never sent.
- Several servers at once, or tests with thousands of couriers. The tests use 14 couriers and three connected phones.
- A dispatcher page connected to the server. The page uses the simulator in the browser, not the `server` folder.

## Credits

- Map: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [ODbL](https://opendatacommons.org/licenses/odbl/). See [data/README.md](data/README.md) for how it was built.
- Map rendering by [MapLibre GL JS](https://maplibre.org/). Font: [Vazirmatn](https://github.com/rastikerdar/vazirmatn), under the OFL.
- Motorcycle ban in Tehran’s city tunnels: [Khodro45](https://khodro45.com/mag/driving-car-tunnel) (in Persian). Paya limit: [Jibit](https://jibit.ir/blog/paya) (in Persian).

## License

The code is available under the [MIT License](LICENSE). Map data © OpenStreetMap contributors (ODbL) and the bundled font keep their own licenses.
