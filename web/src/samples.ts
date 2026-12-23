import legacy from "../../core/legacy.ts?raw";
import network from "../../core/network.ts?raw";
import polling from "../../core/polling.ts?raw";
import tracking from "../../core/tracking.ts?raw";
import positions from "../../server/positions.ts?raw";
import { distance } from "../../core/city.ts";
import { flatDistance } from "../../core/legacy.ts";
import { counted, inMinutes, km, minutes, num } from "../../core/text.ts";
import type { ScenarioId } from "../../sim/scenarios.ts";
import type { Engine } from "./engine.ts";
import { T } from "../../core/lang.ts";

/** The lines between «#region name» and «#endregion», so this tab always shows the code that really runs. */
function region(source: string, name: string): string {
  const [, body = ""] = new RegExp(`// #region ${name}\\r?\\n([\\s\\S]*?)[ \\t]*// #endregion`).exec(source) ?? [];
  const lines = body.replace(/\r/g, "").trimEnd().split("\n");
  const indent = Math.min(...lines.filter((line) => line.trim() !== "").map((line) => line.search(/\S/)));
  return lines.map((line) => line.slice(indent)).join("\n");
}

export interface Sample {
  id: string;
  title: string;
  problem: string;
  before: string;
  after: string;
  file: string;
  note?: string;
  scenario?: ScenarioId;
  measure: (engine: Engine) => { usual: string; ours: string };
}

export const SAMPLES: Sample[] = [
  {
    id: "distance", title: T("Distance and time", "فاصله و زمان"), file: "core/network.ts",
    problem: T("A straight line on the map ignores expressways and one-way streets. Even the haversine formula corrects only for the curve of the earth, not for the route.", "خط راست روی نقشه، بزرگراه و خیابان یک‌طرفه را نمی‌بیند. حتی فرمول Haversine هم فقط خمیدگی زمین را درست می‌کند، نه مسیر را."),
    before: region(legacy, "distance"), after: region(network, "tree"),
    measure: ({ service, network: streets }) => {
      const [from, to] = [service.hub("HUB-SA"), service.hub("HUB-BA")];
      const route = streets.route(from.node, to.node, "bike")!;
      return {
        usual: T(`From Saadat Abad to the Bazaar: ${km(flatDistance(from.lng, from.lat, to.lng, to.lat))}. With haversine: ${km(distance(from.lng, from.lat, to.lng, to.lat))}.`, `از سعادت‌آباد تا بازار: ${km(flatDistance(from.lng, from.lat, to.lng, to.lat))}. با Haversine ${km(distance(from.lng, from.lat, to.lng, to.lat))}.`),
        ours: T(`The same trip by road: ${km(route.metres)}, or ${inMinutes(route.seconds)} in current traffic.`, `همان مسیر روی خیابان‌ها: ${km(route.metres)}، با ترافیک الان ${minutes(route.seconds)}.`),
      };
    },
  },
  {
    id: "positions", title: T("Storing positions", "ذخیرهٔ موقعیت‌ها"), file: "server/positions.ts",
    problem: T("Writing every GPS message to MySQL and calculating the distance for every row brings the database down at a few hundred couriers.", "نوشتن هر پیام GPS در MySQL و حساب کردن فاصلهٔ همهٔ ردیف‌ها، با چند صد سفیر پایگاه داده را از کار می‌اندازد."),
    before: region(legacy, "query"), after: region(positions, "positions"),
    note: T("With several servers, Redis would hold this shared memory: GEOADD to store positions and GEOSEARCH to find the closest ones. The old GEORADIUS command has been deprecated since version 6.2.", "با چند سرور، همین حافظهٔ مشترک را Redis نگه می‌دارد: GEOADD برای ثبت و GEOSEARCH برای پیدا کردن نزدیک‌ترین‌ها. دستور قدیمی GEORADIUS از نسخهٔ ۶٫۲ کنار گذاشته شده است."),
    measure: (engine) => {
      const seconds = (engine.now - engine.startedAt) / 1000;
      const packets = [...engine.world.phones.values()].reduce((sum, phone) => sum + phone.fixes, 0);
      return { usual: T(`${counted(packets, "message")} since the start of the shift, which means ${counted(packets, "database write")}.`, `${num(packets)} پیام از شروع شیفت، یعنی ${num(packets)} بار نوشتن در پایگاه داده.`), ours: T(`The same messages with one write every 5 seconds: ${counted(Math.ceil(seconds / 5), "write")}.`, `همان پیام‌ها با یک نوشتن در هر ۵ ثانیه: ${num(Math.ceil(seconds / 5))} بار.`) };
    },
  },
  {
    id: "polling", title: T("Battery use", "مصرف باتری"), file: "core/polling.ts",
    problem: T("Reading the GPS every second drains the courier’s phone halfway through the shift, even while they wait at a door.", "خواندن GPS در هر ثانیه باتری گوشی سفیر را وسط شیفت تمام می‌کند، حتی وقتی پشت در ایستاده است."),
    before: region(legacy, "polling"), after: region(polling, "polling"),
    measure: (engine) => {
      const phones = [...engine.world.phones.values()].filter((phone) => phone.profile.id < "DRV-430");
      const each = phones.reduce((sum, phone) => sum + phone.fixes, 0) / phones.length;
      const seconds = (engine.now - engine.startedAt) / 1000;
      return { usual: T(`Since the start of the shift, every phone would have turned on its GPS ${num(seconds)} times.`, `هر گوشی از شروع شیفت ${num(seconds)} بار GPS را روشن می‌کرد.`), ours: T(`On average, each phone turned it on ${num(each)} times, ${num((1 - each / seconds) * 100)}% less often.`, `هر گوشی به‌طور میانگین ${num(each)} بار روشن کرد، ${num((1 - each / seconds) * 100)}٪ کمتر.`) };
    },
  },
  {
    id: "tracking", title: T("Courier without signal", "سفیر بدون آنتن"), file: "core/tracking.ts", scenario: "tunnel",
    problem: T("When no messages arrive, continuing in a straight line takes the courier right through buildings.", "وقتی پیامی نمی‌رسد، ادامه دادن در خط راست سفیر را از وسط خانه‌ها رد می‌کند."),
    before: region(legacy, "straight"), after: region(tracking, "estimate"),
    measure: ({ service }) => {
      const gaps = service.gaps.filter((gap) => gap.seconds > 60);
      const last = gaps.at(-1);
      return { usual: T("At tunnel bends and expressway exits, the error grows to hundreds of meters.", "در پیچ تونل و خروجی بزرگراه، خطا به صدها متر می‌رسد."), ours: last ? T(`The last outage lasted ${inMinutes(last.seconds)}, and the estimate was off by ${km(last.error)}.`, `آخرین قطعی ${minutes(last.seconds)} طول کشید و خطای حدس ${km(last.error)} بود.`) : T("Run the tunnel scenario to measure the error here.", "سناریوی تونل را اجرا کنید تا خطا همین‌جا اندازه گرفته شود.") };
    },
  },
];
