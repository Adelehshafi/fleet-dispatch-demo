// Opens the built index.html in a real Chromium and uses it like a visitor.
// CHROME_PATH may point to a browser; otherwise the installed Chrome is used. `npm run test:browser -- phone` runs only the checks with that word.
// SLOW=3 opens one page at a time and waits three times as long, for a busy or old computer.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const url = new URL("../index.html", import.meta.url).href;
const { CHROME_PATH: executablePath, SLOW } = process.env;
const patience = Number(SLOW ?? 1);
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: "chrome" }), args: ["--ignore-gpu-blocklist", "--enable-gpu"] });
const problems = [];

/** Every check gets its own `visit`, whose pages are closed afterwards: each one keeps a whole city running. */
const visitor = (open) => async function visit({ width = 1440, height = 900, search = "", ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...options });
  context.setDefaultTimeout(15_000 * patience);
  open.push(context);
  const page = await context.newPage();
  page.on("console", (message) => ["error", "warning"].includes(message.type()) && problems.push(message.text()));
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => !/^(file|data|blob):/.test(request.url()) && problems.push(`Unexpected request to ${request.url()}`));
  await page.goto(url + search);
  await page.getByRole("heading", { name: "FleetFlow" }).waitFor({ timeout: 40_000 * patience });
  await page.getByText(/^(Drawing the map of Tehran|نقشهٔ تهران کشیده می‌شود)/).waitFor({ state: "detached", timeout: 40_000 * patience });
  return page;
}

const button = (page, name) => page.getByRole("button", { name });
const tab = (page, name) => page.getByRole("tab", { name, exact: true }).click();
const waiting = (page) => page.locator("section[aria-label='Waiting for a courier'] li[data-order]");
const moving = (page) => page.locator("section[aria-label='In progress'] li[data-order]");
const sheets = ["Orders", "Couriers", "Schedule", "Payouts", "Console"];

/** Stops the clock, so the list does not change while the test reads it. */
const freeze = (page) => button(page, "Pause time").click();

/** Opens the customer's phone of the first parcel that is on the road. */
async function openPhone(page) {
  const cards = moving(page);
  for (let i = 0; i < (await cards.count()); i += 1) {
    const card = cards.nth(i);
    await card.getByRole("button").first().click();
    if (await card.getByText("Assign to…").count()) continue;
    await card.getByRole("button", { name: "Customer view" }).click();
    return page.getByRole("complementary", { name: /Phone, order/ });
  }
  throw new Error("no parcel is on the road");
}

/** Text whose contrast with what is really behind it is below WCAG AA. The map itself is left out. */
const lowContrast = () => {
  const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const luminance = () => {
    const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => value / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const paint = (color) => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
  const found = new Set();
  for (const element of document.querySelectorAll("body *")) {
    const text = [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data.trim()).join("");
    if (!text || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || element.closest(":disabled, .sr-only, .maplibregl-map, option")) continue;
    const parents = [];
    for (let node = element; node; node = node.parentElement) parents.unshift(node);
    // Glass panels lie over the map, whose lightest streets are about this blue.
    paint("#2b3f6b");
    parents.forEach((node) => paint(getComputedStyle(node).backgroundColor));
    const back = luminance();
    const style = getComputedStyle(element);
    paint(style.color);
    const front = luminance();
    const ratio = (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05);
    const large = parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) found.add(`${ratio.toFixed(2)} ${text.slice(0, 40)}`);
  }
  return [...found];
};

/** Text that is cut off at the side of the window, and pages that scroll sideways. */
const tooWide = () => {
  const extra = document.documentElement.scrollWidth - innerWidth;
  const out = [...document.querySelectorAll("section button, section p, nav button, header button")]
    .filter((element) => element.checkVisibility() && !element.closest(".maplibregl-map, .no-bar, [class*=overflow-x]"))
    .filter((element) => { const { left, right, width } = element.getBoundingClientRect(); return width > 0 && (left < -1 || right > innerWidth + 1); })
    .map((element) => element.textContent.slice(0, 30) || element.getAttribute("aria-label"));
  const bent = [...document.querySelectorAll("header.glass button, header.glass p > span")].filter((element) => element.checkVisibility() && !element.querySelector("svg:only-child") && element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0).map((element) => `${element.textContent} does not fit`);
  return extra > 0 ? [`the page is ${extra}px too wide`] : [...out, ...bent];
};

const fits = (widths) => async (visit) => {
  for (const width of widths) {
    const page = await visit({ width, height: width < 760 ? 780 : 860 });
    assert.deepEqual(await page.evaluate(tooWide), [], `${width}px`);
    if (width < 1120) {
      for (const name of sheets) {
        await tab(page, name);
        assert.deepEqual(await page.evaluate(tooWide), [], `${name} at ${width}px`);
      }
    } else {
      for (const name of ["Courier schedule", "Performance and payouts", "Code before and after", /^Console: /]) {
        await button(page, name).last().click();
        assert.deepEqual(await page.evaluate(tooWide), [], `${name} at ${width}px`);
      }
    }
    await page.context().close();
  }
};

const scenario = (...titles) => async (visit) => {
  const page = await visit();
  await button(page, /^Console: /).click();
  for (const title of titles) {
    await button(page, title).click();
    await page.getByText("With the usual approach").first().waitFor({ timeout: 60_000 * patience });
  }
  await tab(page, "Live WebSocket log");
  await page.getByText(/WSS \/v1\/fleet\/couriers/).first().waitFor();
};

const checks = {
  "fits on phones": fits([320, 390, 440]),
  "fits on tablets": fits([768, 1024]),
  "fits on desktops": fits([1120, 1200, 1320, 1440]),
  "fits on large screens": fits([1920, 2560]),

  async "one button hands out every waiting order, and one takes them back"(visit) {
    const page = await visit();
    await freeze(page);
    const before = await waiting(page).count();
    assert.ok(before > 0);
    await button(page, /^Assign the best couriers/).click();
    const result = page.getByRole("region", { name: "Assignment result" });
    await result.waitFor();
    assert.match(await result.innerText(), new RegExp(`${before} orders? assigned to \\d+ courier`));
    assert.equal(await waiting(page).count(), 0);
    await result.getByRole("button", { name: "Why these couriers?" }).click();
    await result.getByRole("button", { name: "Undo" }).click();
    assert.equal(await waiting(page).count(), before);
  },

  async "an order can be dragged to a courier, or given with the keyboard"(visit) {
    const page = await visit();
    await freeze(page);
    const order = waiting(page).filter({ hasNotText: "Refrigerated" }).first();
    const id = await order.getAttribute("data-order");
    const target = page.locator("section[aria-label='Couriers'] li[data-courier]").first();
    const [from, to] = [await order.boundingBox(), await target.boundingBox()];
    await page.mouse.move(from.x + 90, from.y + 30);
    await page.mouse.down();
    await page.mouse.move(from.x + 150, from.y + 60, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + 20, { steps: 8 });
    await page.mouse.up();
    await page.getByRole("status").getByText(/was given to|has no room/).waitFor();
    const second = waiting(page).filter({ hasNotText: "Refrigerated" }).and(page.locator(`:not([data-order="${id}"])`)).first();
    const other = await second.getAttribute("data-order");
    await second.getByRole("button").first().focus();
    await page.keyboard.press("Enter");
    await page.locator(`li[data-order="${other}"]`).getByRole("button", { name: "Assign to…" }).press("Enter");
    await page.locator(`li[data-order="${other}"] ul button:enabled`).first().press("Enter");
    await page.locator(`section[aria-label='In progress'] li[data-order="${other}"]`).waitFor();
  },

  async "a wrong code is refused and the right one closes the order"(visit) {
    const page = await visit();
    await freeze(page);
    const phone = await openPhone(page);
    const code = (await phone.getByLabel(/^Delivery code/).getAttribute("aria-label")).match(/\d{4}/)[0];
    await tab(page, "Courier’s phone");
    await phone.getByLabel("Customer’s code").fill(code === "1111" ? "2222" : "1111");
    await phone.getByRole("button", { name: "Confirm delivery" }).click();
    await phone.getByText(/The code is wrong/).waitFor();
    await phone.getByLabel("Customer’s code").fill(code);
    await phone.getByRole("button", { name: "Confirm delivery" }).click();
    await phone.getByText(/Delivery recorded/).waitFor();
    await tab(page, "Customer’s phone");
    await phone.getByText("Delivered", { exact: true }).first().waitFor();
    assert.deepEqual(await page.evaluate(lowContrast), []);
    await page.keyboard.press("Escape");
    await phone.waitFor({ state: "detached" });
  },

  async "a delivery without internet is kept and sent later"(visit) {
    const page = await visit();
    await freeze(page);
    const phone = await openPhone(page);
    const code = (await phone.getByLabel(/^Delivery code/).getAttribute("aria-label")).match(/\d{4}/)[0];
    await tab(page, "Courier’s phone");
    await phone.getByRole("button", { name: "Go offline" }).click();
    await phone.getByLabel("Customer’s code").fill(code);
    await phone.getByRole("button", { name: "Confirm delivery" }).click();
    await phone.getByText(/delivery was saved/).waitFor();
    await phone.getByRole("button", { name: "Go online" }).click();
    await phone.getByText(/Delivery recorded/).waitFor();
  },

  async "a new order can be placed by name and on the map"(visit) {
    const page = await visit();
    await freeze(page);
    const before = await waiting(page).count();
    await button(page, "New order").click();
    const dialog = page.getByRole("dialog", { name: "New order" });
    await dialog.getByRole("button", { name: "Place order" }).click();
    await dialog.getByText("Enter a neighborhood").waitFor();
    await dialog.getByLabel("Where should it go?").fill("yousef");
    await dialog.getByRole("button", { name: /Yousefabad/ }).first().click();
    await dialog.getByRole("button", { name: "Place order" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await waiting(page).count(), before + 1);
    await button(page, "New order").click();
    await dialog.getByRole("button", { name: "Pick on the map" }).click();
    await page.getByText("Tap the customer’s location on the map").waitFor();
    await page.mouse.click(700, 420);
    await dialog.getByRole("button", { name: "Place order" }).click();
    assert.equal(await waiting(page).count(), before + 2);
  },

  "scenario tunnel": scenario(/loses signal/),
  "scenarios cancel and jump": scenario(/canceled during/, /GPS jump/),
  "scenarios jam and two managers": scenario(/road closure/, /Two managers/),
  "scenario fraud": scenario(/Fake delivery/),

  async "the code tab shows the project's own code"(visit) {
    const page = await visit();
    await button(page, "Code before and after").click();
    assert.equal(await page.getByRole("tab", { name: "Code before and after" }).getAttribute("aria-selected"), "true");
    for (const title of ["Storing positions", "Battery use", "Courier without signal", "Distance and time"]) {
      await page.getByRole("button", { name: title, exact: true }).click();
      const texts = await page.locator("pre").allInnerTexts();
      assert.ok(texts.length === 2 && texts.every((text) => text.length > 30), title);
      assert.deepEqual(await page.evaluate(lowContrast), [], title);
    }
  },

  async "keyboard search, contrast and reduced motion"(visit) {
    const page = await visit({ reducedMotion: "reduce" });
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Search or command" }).fill("payouts");
    await page.keyboard.press("Enter");
    await page.getByRole("region", { name: "Performance and payouts" }).waitFor();
    assert.deepEqual(await page.evaluate(lowContrast), []);
    await button(page, "Courier schedule").last().click();
    assert.deepEqual(await page.evaluate(lowContrast), []);
    await button(page, "About this demo").click();
    assert.deepEqual(await page.evaluate(lowContrast), []);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    for (const name of ["Order density", "Traffic"]) {
      await button(page, name).click();
      assert.equal(await button(page, name).getAttribute("aria-pressed"), "true");
    }
  },

  async "a phone can do everything with one finger"(visit) {
    const page = await visit({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await button(page, /^Assign the best couriers/).tap();
    await page.getByRole("region", { name: "Assignment result" }).waitFor();
    await button(page, "Expand the panel").tap();
    const phone = await openPhone(page);
    await phone.getByRole("button", { name: "Close" }).tap();
    const small = await page.evaluate(() => [...document.querySelectorAll("button, a, input, select")]
      .filter((element) => element.checkVisibility() && !element.closest(".maplibregl-map"))
      .map((element) => ({ name: element.getAttribute("aria-label") ?? element.textContent.slice(0, 30), box: (element.closest("label") ?? element).getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.width < 24 | box.height < 24).map(({ name, box }) => `${name} ${Math.round(box.width)}×${Math.round(box.height)}`));
    assert.deepEqual(small.filter((name) => !name.includes("OpenStreetMap")), []);
  },
};

Object.assign(checks, {
  async "English comes first, and Persian is one click away and stays"(visit) {
    const page = await visit();
    const language = () => page.evaluate(() => [document.documentElement.lang, document.documentElement.dir]);
    assert.deepEqual(await language(), ["en", "ltr"]);
    assert.deepEqual((await page.locator("body").innerText()).match(/[\u0600-\u06ff]+/g), ["فارسی"], "only the language button is Persian");
    const [orders, couriers] = [await page.locator("section[aria-label='Orders']").boundingBox(), await page.locator("section[aria-label='Couriers']").boundingBox()];
    assert.ok(orders.x < couriers.x);
    await button(page, "فارسی").click();
    await page.getByText("نقشهٔ تهران کشیده می‌شود").waitFor({ state: "detached", timeout: 40_000 * patience });
    await button(page, /تخصیص خودکار بهینه‌ترین سفیر/).click();
    await page.getByRole("region", { name: "نتیجهٔ تخصیص" }).waitFor();
    assert.deepEqual(await language(), ["fa", "rtl"]);
    const right = await page.locator("section[aria-label='سفارش‌ها']").boundingBox();
    assert.ok(right.x > 900);
    await page.goto(url);
    await button(page, "English").waitFor({ timeout: 40_000 * patience });
  },

  async "Persian fits too"(visit) {
    for (const width of [320, 390, 768, 1120, 1440]) {
      const page = await visit({ width, height: 800, search: "?lang=fa" });
      assert.deepEqual(await page.evaluate(tooWide), [], `${width}px`);
      for (const name of width < 1120 ? ["سفارش", "سفیر", "برنامه", "تسویه", "کنسول"] : []) {
        await tab(page, name);
        assert.deepEqual(await page.evaluate(tooWide), [], `${name} at ${width}px`);
      }
      await page.context().close();
    }
  },
});

const only = process.argv[2];
const list = Object.entries(checks).filter(([name]) => !only || name.includes(only));
let failed = 0;
// Two at a time: every page draws a whole city.
await Promise.all((SLOW ? [0] : [0, 1]).map(async () => {
  for (let next = list.shift(); next; next = list.shift()) {
    const [name, check] = next;
    const open = [];
    const problem = await check(visitor(open)).then(() => null, (error) => error.message);
    await Promise.all(open.map((context) => context.close().catch(() => undefined)));
    if (problem !== null) failed += 1;
    console.log(problem === null ? "ok  " : "FAIL", name, problem ?? "");
  }
}));
if (problems.length > 0) console.log("FAIL console:", [...new Set(problems)].join("\n"));
process.exitCode = problems.length + failed > 0 ? 1 : 0;
// Some Windows machines keep the browser waiting for its graphics process.
await Promise.race([browser.close(), new Promise((done) => { setTimeout(done, 3000).unref(); })]);
process.exit();
