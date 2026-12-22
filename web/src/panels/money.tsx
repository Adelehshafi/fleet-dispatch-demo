import { Download, Landmark } from "lucide-react";
import { useState } from "react";
import { nextPayaRound, payaFile, payaOrders, payout } from "../../../core/payout.ts";
import { fa, faDigits, km, toman } from "../../../core/text.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { VEHICLE } from "../look.ts";

function save(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: "text/csv;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
}

const minutesOfDay = (at: number) => {
  const [hour, minute] = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" }).format(at).split(":");
  return Number(hour) * 60 + Number(minute);
};

/** What everyone did today and what they are owed. Every number is counted from the deliveries. */
export function MoneyPanel() {
  const engine = useEngine();
  const desk = useDesk();
  const [paid, setPaid] = useState<Map<string, number>>(new Map());
  const [sure, setSure] = useState(false);
  const rows = engine.couriers().map((courier) => {
    const { tally, profile } = courier;
    const money = payout(profile.kind, tally);
    return { courier, tally, profile, money, open: money.net - (paid.get(profile.id) ?? 0) };
  });
  const sum = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const [delivered, first, open] = [sum((row) => row.tally.delivered), sum((row) => row.tally.firstTry), sum((row) => row.open)];
  const door = delivered > 0 ? sum((row) => row.tally.doorSeconds) / delivered : 0;
  const round = nextPayaRound(minutesOfDay(engine.now));
  const settle = () => {
    const due = rows.filter((row) => row.open > 0);
    save("paya.csv", payaFile(due.map((row) => ({ iban: row.profile.iban, name: row.profile.name, net: row.open }))));
    setPaid(new Map(rows.map((row) => [row.profile.id, row.money.net])));
    setSure(false);
    const orders = due.reduce((total, row) => total + payaOrders(row.open).length, 0);
    desk.notice(`فایل پایا با ${fa(orders)} دستور پرداخت ساخته شد. نوبت بعدی بانک ساعت ${faDigits(round)} است.`, "good");
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 pb-3">
        <Figure label="تحویل‌شده" value={fa(delivered)} />
        <Figure label="موفق در بار اول" value={delivered > 0 ? `${faDigits(((first / delivered) * 100).toFixed(1).replace(".", "٫"))}٪` : "—"} />
        <Figure label="توقف برای هر تحویل" value={`${faDigits(`${String(Math.floor(door / 60))}:${String(Math.round(door % 60)).padStart(2, "0")}`)} دقیقه`} />
        <Figure label="پرداخت‌نشده" value={toman(open)} />
        <div className="ms-auto flex items-center gap-2">
          {sure ? (
            <><button type="button" className="button button-main" autoFocus onClick={settle}><Download size={16} aria-hidden />بله، فایل بانک ساخته شود</button><button type="button" className="button button-bare" onClick={() => { setSure(false); }}>نه</button></>
          ) : <button type="button" className="button button-quiet" disabled={open <= 0} onClick={() => { setSure(true); }}><Landmark size={16} aria-hidden />تسویه با پایا، نوبت {faDigits(round)}</button>}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-3" tabIndex={0} role="region" aria-label="کارکرد سفیرها">
        <table className="w-full min-w-[40rem] border-collapse text-[0.8125rem]">
          <thead className="sticky top-0 bg-panel text-xs text-muted">
            <tr>{["سفیر", "تحویل", "بار اول", "دیر", "مسافت", "کارکرد", "کارمزد ۱۲٪", "پرداخت‌نشده"].map((title, i) => <th key={title} scope="col" className={`py-1.5 font-medium ${i === 0 ? "text-start" : "text-end"}`}>{title}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(({ profile, tally, money, open: left }) => (
              <tr key={profile.id} className="border-t border-line/50">
                <th scope="row" className="py-1.5 text-start font-semibold">{profile.name} <span className="ms-1 text-xs font-normal text-muted">{VEHICLE[profile.kind]}</span></th>
                <td className="text-end">{fa(tally.delivered)}</td>
                <td className="text-end">{tally.delivered > 0 ? `${fa((tally.firstTry / tally.delivered) * 100)}٪` : "—"}</td>
                <td className={`text-end ${tally.late > 0 ? "text-late" : "text-muted"}`}>{fa(tally.late)}</td>
                <td className="text-end">{km(tally.metres)}</td>
                <td className="text-end">{toman(money.gross)}</td>
                <td className="text-end text-muted">{toman(money.fee)}</td>
                <td className="text-end font-semibold">{left > 0 ? toman(left) : "تسویه شد"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const Figure = ({ label, value }: { label: string; value: string }) => <p className="leading-6"><span className="block text-xs text-muted">{label}</span><span className="text-base font-bold">{value}</span></p>;
