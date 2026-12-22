import legacy from "../../core/legacy.ts?raw";
import network from "../../core/network.ts?raw";
import polling from "../../core/polling.ts?raw";
import tracking from "../../core/tracking.ts?raw";
import positions from "../../server/positions.ts?raw";
import { distance } from "../../core/city.ts";
import { flatDistance } from "../../core/legacy.ts";
import { fa, km, minutes } from "../../core/text.ts";
import type { ScenarioId } from "../../sim/scenarios.ts";
import type { Engine } from "./engine.ts";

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
    id: "distance", title: "فاصله و زمان", file: "core/network.ts",
    problem: "خط راست روی نقشه، بزرگراه و خیابان یک‌طرفه را نمی‌بیند. حتی فرمول Haversine هم فقط خمیدگی زمین را درست می‌کند، نه مسیر را.",
    before: region(legacy, "distance"), after: region(network, "tree"),
    measure: ({ service, network: streets }) => {
      const [from, to] = [service.hub("HUB-SA"), service.hub("HUB-BA")];
      const route = streets.route(from.node, to.node, "bike")!;
      return {
        usual: `از سعادت‌آباد تا بازار: ${km(flatDistance(from.lng, from.lat, to.lng, to.lat))}. با Haversine ${km(distance(from.lng, from.lat, to.lng, to.lat))}.`,
        ours: `همان مسیر روی خیابان‌ها: ${km(route.metres)}، با ترافیک الان ${minutes(route.seconds)}.`,
      };
    },
  },
  {
    id: "positions", title: "ذخیرهٔ موقعیت‌ها", file: "server/positions.ts",
    problem: "نوشتن هر پیام GPS در MySQL و حساب کردن فاصلهٔ همهٔ ردیف‌ها، با چند صد سفیر پایگاه داده را از کار می‌اندازد.",
    before: region(legacy, "query"), after: region(positions, "positions"),
    note: "با چند سرور، همین حافظهٔ مشترک را Redis نگه می‌دارد: GEOADD برای ثبت و GEOSEARCH برای پیدا کردن نزدیک‌ترین‌ها. دستور قدیمی GEORADIUS از نسخهٔ ۶٫۲ کنار گذاشته شده است.",
    measure: (engine) => {
      const seconds = (engine.now - engine.startedAt) / 1000;
      const packets = [...engine.world.phones.values()].reduce((sum, phone) => sum + phone.fixes, 0);
      return { usual: `${fa(packets)} پیام از شروع شیفت، یعنی ${fa(packets)} بار نوشتن در پایگاه داده.`, ours: `همان پیام‌ها با یک نوشتن در هر ۵ ثانیه: ${fa(Math.ceil(seconds / 5))} بار.` };
    },
  },
  {
    id: "polling", title: "مصرف باتری", file: "core/polling.ts",
    problem: "خواندن GPS در هر ثانیه باتری گوشی سفیر را وسط شیفت تمام می‌کند، حتی وقتی پشت در ایستاده است.",
    before: region(legacy, "polling"), after: region(polling, "polling"),
    measure: (engine) => {
      const phones = [...engine.world.phones.values()].filter((phone) => phone.profile.id < "DRV-430");
      const each = phones.reduce((sum, phone) => sum + phone.fixes, 0) / phones.length;
      const seconds = (engine.now - engine.startedAt) / 1000;
      return { usual: `هر گوشی از شروع شیفت ${fa(seconds)} بار GPS را روشن می‌کرد.`, ours: `هر گوشی به‌طور میانگین ${fa(each)} بار روشن کرد، ${fa((1 - each / seconds) * 100)}٪ کمتر.` };
    },
  },
  {
    id: "tracking", title: "سفیر بدون آنتن", file: "core/tracking.ts", scenario: "tunnel",
    problem: "وقتی پیامی نمی‌رسد، ادامه دادن در خط راست سفیر را از وسط خانه‌ها رد می‌کند.",
    before: region(legacy, "straight"), after: region(tracking, "estimate"),
    measure: ({ service }) => {
      const gaps = service.gaps.filter((gap) => gap.seconds > 60);
      const last = gaps.at(-1);
      return { usual: "در پیچ تونل و خروجی بزرگراه، خطا به صدها متر می‌رسد.", ours: last ? `آخرین قطعی ${minutes(last.seconds)} طول کشید و خطای حدس ${km(last.error)} بود.` : "سناریوی تونل را اجرا کنید تا خطا همین‌جا اندازه گرفته شود." };
    },
  },
];
