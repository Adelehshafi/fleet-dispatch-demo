import { Download, Landmark } from "lucide-react";
import { useState } from "react";
import { nextPayaRound, payaFile, payaOrders, payout } from "../../../core/payout.ts";
import { clock, counted, decimal, digits, km, money, num } from "../../../core/text.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { VEHICLE } from "../look.ts";
import { T } from "../../../core/lang.ts";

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
    const pay = payout(profile.kind, tally);
    return { courier, tally, profile, pay, open: pay.net - (paid.get(profile.id) ?? 0) };
  });
  const sum = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const [delivered, first, open] = [sum((row) => row.tally.delivered), sum((row) => row.tally.firstTry), sum((row) => row.open)];
  const door = delivered > 0 ? sum((row) => row.tally.doorSeconds) / delivered : 0;
  const round = nextPayaRound(minutesOfDay(engine.now));
  const roundTime = T(clock(Date.parse(`2026-01-01T${round}:00+03:30`)), digits(round));
  const settle = () => {
    const due = rows.filter((row) => row.open > 0);
    save("paya.csv", payaFile(due.map((row) => ({ iban: row.profile.iban, name: row.profile.name, net: row.open }))));
    setPaid(new Map(rows.map((row) => [row.profile.id, row.pay.net])));
    setSure(false);
    const orders = due.reduce((total, row) => total + payaOrders(row.open).length, 0);
    desk.notice(T(`The bank file is ready with ${counted(orders, "payment order")}. The next Paya transfer round is at ${roundTime}.`, `فایل پایا با ${num(orders)} دستور پرداخت ساخته شد. نوبت بعدی بانک ساعت ${digits(round)} است.`), "good");
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 pb-3">
        <Figure label={T("Delivered", "تحویل‌شده")} value={num(delivered)} />
        <Figure label={T("First-try success", "موفق در بار اول")} value={delivered > 0 ? T(`${decimal((first / delivered) * 100)}%`, `${digits(((first / delivered) * 100).toFixed(1).replace(".", "٫"))}٪`) : "—"} />
        <Figure label={T("Time per stop", "توقف برای هر تحویل")} value={T(`${String(Math.floor(door / 60))}:${String(Math.round(door % 60)).padStart(2, "0")} min`, `${digits(`${String(Math.floor(door / 60))}:${String(Math.round(door % 60)).padStart(2, "0")}`)} دقیقه`)} />
        <Figure label={T("Unpaid", "پرداخت‌نشده")} value={money(open)} />
        <div className="ms-auto flex items-center gap-2">
          {sure ? (
            <><button type="button" className="button button-main" autoFocus onClick={settle}><Download size={16} aria-hidden />{T("Yes, create the bank file", "بله، فایل بانک ساخته شود")}</button><button type="button" className="button button-bare" onClick={() => { setSure(false); }}>{T("No", "نه")}</button></>
          ) : <button type="button" className="button button-quiet" disabled={open <= 0} onClick={() => { setSure(true); }}><Landmark size={16} aria-hidden />{T("Pay out in the ", "تسویه با پایا، نوبت ")}{roundTime}{T(" bank round", "")}</button>}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-3" tabIndex={0} role="region" aria-label={T("Courier performance", "کارکرد سفیرها")}>
        <table className="w-full min-w-[40rem] border-collapse text-[0.8125rem]">
          <thead className="sticky top-0 bg-panel text-xs text-muted">
            <tr>{[T("Courier", "سفیر"), T("Deliveries", "تحویل"), T("First try", "بار اول"), T("Late", "دیر"), T("Distance", "مسافت"), T("Earned", "کارکرد"), T("12% fee", "کارمزد ۱۲٪"), T("Unpaid", "پرداخت‌نشده")].map((title, i) => <th key={title} scope="col" className={`py-1.5 font-medium ${i === 0 ? "text-start" : "text-end"}`}>{title}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(({ profile, tally, pay, open: left }) => (
              <tr key={profile.id} className="border-t border-line/50">
                <th scope="row" className="py-1.5 text-start font-semibold">{profile.name} <span className="ms-1 text-xs font-normal text-muted">{VEHICLE[profile.kind]}</span></th>
                <td className="text-end">{num(tally.delivered)}</td>
                <td className="text-end">{tally.delivered > 0 ? T(`${num((tally.firstTry / tally.delivered) * 100)}%`, `${num((tally.firstTry / tally.delivered) * 100)}٪`) : "—"}</td>
                <td className={`text-end ${tally.late > 0 ? "text-late" : "text-muted"}`}>{num(tally.late)}</td>
                <td className="text-end">{km(tally.metres)}</td>
                <td className="text-end">{money(pay.gross)}</td>
                <td className="text-end text-muted">{money(pay.fee)}</td>
                <td className="text-end font-semibold">{left > 0 ? money(left) : T("Paid", "تسویه شد")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const Figure = ({ label, value }: { label: string; value: string }) => <p className="leading-6"><span className="block text-xs text-muted">{label}</span><span className="text-base font-bold">{value}</span></p>;
