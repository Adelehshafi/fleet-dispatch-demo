import { distance } from "../core/city.ts";
import { LastMessageWins, straightOn } from "../core/legacy.ts";
import { fa, faDigits, clock, km, minutes, orderNumber, toman } from "../core/text.ts";
import { BODY, TEST_COURIERS } from "./names.ts";
import { sampleIban, type World } from "./world.ts";

export type ScenarioId = "tunnel" | "cancel" | "jam" | "fraud" | "jump" | "two";

export interface Step {
  at: number;
  text: string;
  tone: "info" | "good" | "warn" | "bad";
  /** The answer of the server, when there is one. */
  code: string | null;
}

export interface Mark {
  kind: "frozen" | "straight" | "truth" | "press" | "stray" | "closed";
  lng: number;
  lat: number;
  label: string;
}

export interface Run {
  id: ScenarioId;
  startedAt: number;
  steps: Step[];
  marks: Mark[];
  courier: string | null;
  order: string | null;
  /** Compared with the usual way; both sentences are measured in this run. */
  usual: string | null;
  ours: string | null;
  done: boolean;
}

export const SCENARIOS: { id: ScenarioId; title: string; about: string }[] = [
  { id: "tunnel", title: "قطعی آنتن و اینترنت سفیر در تونل", about: "وانت وارد تونل نیایش می‌شود و گوشی راننده بیش از سه دقیقه آنتن ندارد." },
  { id: "cancel", title: "کنسلی سفارش در حین حمل بسته", about: "پیک ۵۰۰ متر تا مقصد دارد و مشتری سفارش را لغو می‌کند." },
  { id: "jam", title: "ترافیک سنگین ناگهانی و هشدار دیر رسیدن", about: "بزرگراهِ سر راه بسته می‌شود و قول ۴۵ دقیقه‌ای به خطر می‌افتد." },
  { id: "fraud", title: "تخلف فاصله و تحویل جعلی", about: "سفیر دو کیلومتر مانده به مقصد دکمهٔ «تحویل شد» را می‌زند." },
  { id: "jump", title: "پرش ناگهانی GPS", about: "گوشی چند لحظه جای سفیر را چند کیلومتر آن‌طرف‌تر نشان می‌دهد." },
  { id: "two", title: "دو مدیر، یک سفارش", about: "دو نفر هم‌زمان یک سفارش را به دو سفیر مختلف می‌سپارند." },
];

type Play = Generator<() => boolean, void>;

const bike = { ...TEST_COURIERS.bike, ...BODY.bike, iban: sampleIban(31) };
const van = { ...TEST_COURIERS.van, ...BODY.van, iban: sampleIban(33) };

export class Theatre {
  run: Run | null = null;
  private play: Play | null = null;
  private wait: (() => boolean) | null = null;
  private cleanup: (() => void) | null = null;
  private readonly world: World;

  constructor(world: World) {
    this.world = world;
  }

  start(id: ScenarioId): Run {
    this.stop();
    const run: Run = { id, startedAt: this.world.now, steps: [], marks: [], courier: null, order: null, usual: null, ours: null, done: false };
    this.run = run;
    this.play = this[id](run);
    this.advance();
    return run;
  }

  /** Clears the stage: opens the streets again and sends the test courier home. */
  stop(): void {
    this.cleanup?.();
    this.cleanup = null;
    this.play = null;
    this.wait = null;
    this.run = null;
    this.world.retire(bike.id);
    this.world.retire(van.id);
  }

  /** Call after every step of the world. */
  advance(): void {
    while (this.play && (!this.wait || this.wait())) {
      const next = this.play.next();
      if (next.done) {
        this.play = null;
        this.wait = null;
        if (this.run) this.run.done = true;
      } else this.wait = next.value;
    }
  }

  private say(run: Run, text: string, tone: Step["tone"] = "info", code: string | null = null): void {
    run.steps.push({ at: this.world.now, text, tone, code });
  }

  private after(seconds: number): () => boolean {
    const until = this.world.now + seconds * 1000;
    return () => this.world.now >= until;
  }

  private *tunnel(run: Run): Play {
    const { world } = this;
    const { network, service } = world;
    let entry = 0;
    const { phone, order } = world.stage({
      profile: van, hub: "HUB-TA", to: [51.3988, 35.7662], priority: "normal", slack: 900,
      startAt: (route) => {
        const index = route.edges.findIndex((edge) => network.isLongTunnel(edge));
        entry = route.metresAt[Math.max(index, 0)]!;
        return Math.max(entry - 450, 0);
      },
    });
    run.courier = phone.id;
    run.order = order.id;
    this.say(run, "وانت از انبار تجریش راه افتاده و به تونل نیایش نزدیک می‌شود.");
    yield () => world.underground(phone);
    world.connect(phone, false);
    const seconds = world.now;
    const last = { lng: phone.lng, lat: phone.lat, heading: phone.heading, speed: Math.max(phone.speed, 6) };
    run.marks = [{ kind: "frozen", lng: last.lng, lat: last.lat, label: "نقشه‌ای که یخ می‌زند" }];
    this.say(run, "آنتن قطع شد. از این لحظه هیچ پیامی از گوشی نمی‌رسد.", "warn");
    const gone = () => (world.now - seconds) / 1000;
    const watch = () => {
      const straight = straightOn(last.lng, last.lat, last.heading, last.speed, gone());
      run.marks = [
        { kind: "frozen", lng: last.lng, lat: last.lat, label: "نقشه‌ای که یخ می‌زند" },
        { kind: "straight", ...straight, label: "حدس روی خط راست" },
        { kind: "truth", lng: phone.lng, lat: phone.lat, label: "جای واقعی وانت" },
      ];
    };
    yield () => { watch(); return service.couriers.get(phone.id)!.signal === "estimated"; };
    this.say(run, "سامانه جای وانت را از روی خود تونل و سرعت قبلی‌اش حدس می‌زند. دایرهٔ دور آن، اندازهٔ تردید است.");
    let outSince = 0;
    yield () => {
      watch();
      if (outSince === 0 && !world.underground(phone)) outSince = world.now;
      return gone() >= 180 && outSince > 0 && world.now - outSince > 40_000;
    };
    const guess = service.couriers.get(phone.id)!.tracker.estimate(world.now);
    const away = (place: { lng: number; lat: number }) => distance(place.lng, place.lat, phone.lng, phone.lat);
    const [error, frozen, straight] = [away(guess), away(last), away(straightOn(last.lng, last.lat, last.heading, last.speed, gone()))];
    const silent = gone();
    const count = world.connect(phone, true);
    this.say(run, `آنتن برگشت و گوشی ${fa(count)} پیام ذخیره‌شده را فرستاد. پیام‌های قدیمی وانت را عقب نبردند.`, "good");
    run.usual = `نقشه ${minutes(silent)} یخ می‌زد و ${km(frozen)} عقب می‌ماند. حدس روی خط راست هم ${km(straight)} خطا داشت.`;
    run.ours = `نقشه بدون وقفه حرکت کرد و هنگام برگشتن آنتن، ${km(error)} خطا داشت.`;
    yield this.after(25);
    run.marks = [];
  }

  private *cancel(run: Run): Play {
    const { world } = this;
    const { phone, order } = world.stage({ profile: bike, hub: "HUB-VA", to: [51.4262, 35.7836], priority: "normal", slack: 1200, startAt: (route) => route.metres - 900 });
    run.courier = phone.id;
    run.order = order.id;
    this.say(run, `پیک با سفارش ${orderNumber(order.id)} به مقصد نزدیک می‌شود.`);
    yield () => phone.route !== null && phone.route.metres - phone.along <= 500;
    this.say(run, "مشتری سفارش را لغو کرد.", "warn");
    const left = (phone.route?.metres ?? 0) - phone.along;
    const answer = world.service.cancel(order.id, world.now);
    if (!answer.ok) return;
    const hub = world.service.hub(answer.hub);
    const way = world.service.couriers.get(phone.id)!.tracker.route!;
    this.say(run, `نزدیک‌ترین انبار از نظر زمان، ${hub.label} است. مسیر تازه ${km(way.metres)} است.`, "good", "200");
    this.say(run, `هزینهٔ برگشت ${toman(answer.fee)} حساب شد و پیام آن برای مشتری رفت.`);
    yield () => order.status === "returned" || phone.busyUntil > 0;
    this.say(run, `پیک به ${hub.label} رسید و بسته را پس داد.`, "good");
    run.usual = "پیک تا در خانه می‌رفت، در بسته می‌ماند و هزینهٔ برگشت را کسی حساب نکرده بود.";
    run.ours = `پیک ${km(left)} مانده به مقصد برگشت و هزینهٔ برگشت همان لحظه معلوم شد.`;
  }

  private *jam(run: Run): Play {
    const { world } = this;
    const { network, service } = world;
    const { phone, order } = world.stage({ profile: bike, hub: "HUB-TA", to: [51.4003, 35.7308], priority: "express", slack: 25, startAt: () => 700 });
    run.courier = phone.id;
    run.order = order.id;
    this.say(run, `قول تحویل ساعت ${clock(order.promisedAt)} است و پیش‌بینی رسیدن ${clock(order.eta!)}.`);
    yield this.after(50);
    const { route } = phone;
    if (!route) return;
    const { edges, names } = network.city;
    const name = "بزرگراه آیت الله مدرس";
    const closed = [...new Set([...route.edges].filter((edge, i) => edge >= 0 && route.metresAt[i]! > phone.along + 500 && names[edges.name[edge]!] === name))];
    const line = edges.line[closed[Math.floor(closed.length / 2)] ?? 0]!;
    this.cleanup = () => { service.closeStreets(closed, false, world.now); };
    this.say(run, "بزرگراه مدرس، سر راه این پیک، بسته شد.", "bad");
    run.marks = [{ kind: "closed", lng: line[0]!, lat: line[1]!, label: "بزرگراه مدرس بسته است" }];
    const moved = service.closeStreets(closed, true, world.now);
    this.say(run, `مسیر ${fa(moved.length)} سفیر همان لحظه عوض شد. پیش‌بینی تازهٔ این سفارش ${clock(order.eta!)} است.`, "good");
    const late = (order.eta! - order.promisedAt) / 1000;
    if (order.warned) {
      this.say(run, `قول ۴۵ دقیقه‌ای ${minutes(late)} عقب می‌افتد. مدیر هشدار گرفت.`, "warn");
      const text = service.messages.findLast((message) => message.order === order.id)?.text;
      if (text) this.say(run, `پیامک مشتری: ${text}`);
    }
    const [warnedAt, expected] = [world.now, order.eta!];
    yield () => phone.busyUntil > 0;
    this.say(run, `پیک ساعت ${clock(world.now)} رسید.`, "good");
    run.usual = `مشتری بعد از ساعت ${clock(order.promisedAt)} خودش زنگ می‌زد و پیک هم در خیابان بسته می‌ماند.`;
    run.ours = `مشتری ${minutes((order.promisedAt - warnedAt) / 1000)} قبل از وقت قول، ساعت تازه را می‌دانست. فاصلهٔ پیش‌بینی با رسیدن واقعی ${minutes(Math.abs(world.now - expected) / 1000)} بود.`;
  }

  private *fraud(run: Run): Play {
    const { world } = this;
    const { service } = world;
    const { phone, order } = world.stage({ profile: bike, hub: "HUB-VA", to: [51.3868, 35.7312], priority: "express", slack: 900, startAt: (route) => route.metres - 2900 });
    phone.manual = true;
    run.courier = phone.id;
    run.order = order.id;
    const door = () => distance(phone.lng, phone.lat, order.to.lng, order.to.lat);
    const press = (code: string | null, key: string) => service.deliver({ order: order.id, courier: phone.id, code, lng: phone.lng, lat: phone.lat, accuracy: 9, key }, world.now);
    this.say(run, "پیک در راه است.");
    yield () => door() <= 2000;
    run.marks = [{ kind: "press", lng: phone.lng, lat: phone.lat, label: "اینجا «تحویل شد» زده شد" }];
    const pressedAt = km(door());
    const first = press(null, "early");
    this.say(run, `پیک در ${pressedAt} مقصد دکمهٔ «تحویل شد» را زد.`, "warn");
    if (!first.ok) this.say(run, first.reason, "bad", String(first.status));
    this.say(run, "سفارش بسته نشد و برای مدیر علامت خورد.");
    yield this.after(45);
    const guess = press(order.code === "1234" ? "4321" : "1234", "guess");
    this.say(run, "پیک یک کد حدسی وارد کرد.", "warn");
    if (!guess.ok) this.say(run, guess.reason, "bad", String(guess.status));
    yield () => phone.busyUntil > 0 && world.now >= phone.busyUntil;
    const real = press(order.code, "door");
    this.say(run, `پیک واقعاً به در خانه رسید و مشتری کد ${faDigits(order.code)} را گفت.`);
    if (real.ok) this.say(run, "سفارش تحویل شد.", "good", "200");
    run.usual = `سفارش در ${pressedAt} مقصد «تحویل‌شده» می‌شد و مشتری بسته‌ای نداشت.`;
    run.ours = "سفارش فقط با کد مشتری بسته شد و مدیر از هر دو تلاش خبر دارد.";
  }

  private *jump(run: Run): Play {
    const { world } = this;
    const { service } = world;
    const { phone, order } = world.stage({ profile: bike, hub: "HUB-SA", to: [51.4075, 35.7462], priority: "normal", slack: 1200, startAt: () => 1200 });
    run.courier = phone.id;
    run.order = order.id;
    this.say(run, "پیک در راه است و جایش درست دیده می‌شود.");
    yield this.after(40);
    const usual = new LastMessageWins();
    const stray = { lng: 51.3104, lat: 35.6892 };
    const metres = distance(stray.lng, stray.lat, phone.lng, phone.lat);
    for (let i = 0; i < 2; i += 1) {
      phone.seq += 1;
      const packet = { courier: phone.id, seq: phone.seq, at: world.now, ...stray, lng: stray.lng + i * 0.02, accuracy: 12, speed: 0, next: -1, battery: phone.battery, fuel: phone.fuel };
      usual.accept(packet);
      service.receive(packet, world.now);
      yield this.after(4);
    }
    run.marks = [{ kind: "stray", ...stray, label: "جایی که GPS اشتباه گفت" }];
    this.say(run, `گوشی جای پیک را ${km(metres)} آن‌طرف‌تر فرستاد.`, "warn");
    this.say(run, "هیچ موتوری در چند ثانیه این‌قدر دور نمی‌شود. نقطه پذیرفته نشد و مسیر سر جایش ماند.", "good");
    yield this.after(60);
    const error = distance(service.couriers.get(phone.id)!.tracker.estimate(world.now).lng, service.couriers.get(phone.id)!.tracker.estimate(world.now).lat, phone.lng, phone.lat);
    this.say(run, `پیام‌های بعدی درست بودند. فاصلهٔ نقشه با جای واقعی ${km(error)} است.`);
    run.usual = `پیک روی نقشهٔ مشتری ${km(metres)} می‌پرید و زمان رسیدن به‌هم می‌ریخت.`;
    run.ours = "نقطهٔ اشتباه کنار گذاشته شد و نقشه تکان نخورد.";
  }

  private *two(run: Run): Play {
    const { world } = this;
    const { service } = world;
    const order = world.order();
    if (!order) return;
    run.order = order.id;
    const [first, second] = service.options(order.id, world.now).filter((choice) => !choice.refusal);
    if (!first || !second) return;
    const name = (id: string) => service.couriers.get(id)!.profile.name;
    const seen = order.version;
    this.say(run, `سفارش ${orderNumber(order.id)} منتظر سفیر است. دو مدیر همین صفحه را باز دارند.`);
    yield this.after(20);
    const one = service.assign(order.id, first.courier, seen, world.now);
    run.courier = first.courier;
    this.say(run, `مدیر اول سفارش را به ${name(first.courier)} سپرد.`, "good", one.ok ? "200" : String(one.status));
    yield this.after(6);
    const two = service.assign(order.id, second.courier, seen, world.now);
    this.say(run, `چند ثانیه بعد مدیر دوم آن را به ${name(second.courier)} سپرد.`, "warn");
    if (!two.ok) this.say(run, two.reason, "bad", String(two.status));
    run.usual = "هر دو سفیر دنبال یک بسته به انبار می‌رفتند.";
    run.ours = "فقط نفر اول ثبت شد و مدیر دوم فهمید چه شده است.";
  }
}
