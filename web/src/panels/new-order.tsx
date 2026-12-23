import { MapPin } from "lucide-react";
import { useState } from "react";
import type { Place, Priority } from "../../../core/types.ts";
import { counted, num } from "../../../core/text.ts";
import { SHOPS } from "../../../sim/names.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { PRIORITY } from "../look.ts";
import { Modal } from "../ui.tsx";
import { T } from "../../../core/lang.ts";

export interface Draft {
  priority: Priority;
  hub: string;
  units: number;
  to: Place | null;
}

const PROMISE: Record<Priority, string> = { express: T("Under 45 minutes", "کمتر از ۴۵ دقیقه"), fresh: T("Within 2 hours, refrigerated truck only", "تا ۲ ساعت، فقط خودروی یخچال‌دار"), normal: T("Within 3 hours", "تا ۳ ساعت") };

export function NewOrder({ draft, onChange, onClose, onPick }: { draft: Draft; onChange: (draft: Draft) => void; onClose: () => void; onPick: () => void }) {
  const engine = useEngine();
  const desk = useDesk();
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const found = text.trim().length < 2 ? [] : engine.city.quarters.filter((quarter) => quarter.name.toLowerCase().includes(text.trim().toLowerCase())).slice(0, 5);
  const save = () => {
    if (!draft.to) {
      setMissing(true);
      return;
    }
    const shop = SHOPS.find((item) => item.priority === draft.priority)!;
    const order = engine.world.add({ shop: shop.name, hub: draft.hub, to: draft.to, priority: draft.priority, units: draft.units });
    desk.notice(T("The order was placed and is waiting for a courier.", "سفارش ثبت شد و منتظر سفیر است."), "good");
    desk.show({ order: order.id, courier: null });
    onClose();
  };
  return (
    <Modal title={T("New order", "سفارش تازه")} onClose={onClose}>
      <form className="space-y-4 p-5" onSubmit={(event) => { event.preventDefault(); save(); }}>
        <h2 className="text-lg font-bold">{T("New order", "سفارش تازه")}</h2>
        <fieldset>
          <legend className="mb-1.5 text-[0.8125rem] font-semibold text-soft">{T("How urgent is it?", "چه‌قدر عجله دارد؟")}</legend>
          <div className="grid gap-1.5">
            {(["express", "normal", "fresh"] as const).map((priority) => (
              <label key={priority} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-line bg-raised/50 px-3 has-checked:border-ink has-checked:bg-raised">
                <input type="radio" name="priority" className="size-4 accent-ink" checked={draft.priority === priority} onChange={() => { onChange({ ...draft, priority }); }} />
                <span className="font-semibold" style={{ color: PRIORITY[priority].color }}>{priority === "express" ? T("Express delivery", "تحویل فوری") : priority === "fresh" ? T("Perishable", "فاسدشدنی") : T("Standard delivery", "ارسال عادی")}</span><span className="ms-auto text-xs text-soft">{PROMISE[priority]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[0.8125rem] font-semibold text-soft">{T("From which hub?", "از کدام انبار؟")}
            <select className="field mt-1 text-ink [&>option]:bg-panel" value={draft.hub} onChange={(event) => { onChange({ ...draft, hub: event.target.value }); }}>{engine.service.hubs.map((hub) => <option key={hub.id} value={hub.id}>{hub.label}</option>)}</select>
          </label>
          <label className="text-[0.8125rem] font-semibold text-soft">{T(`Size: ${counted(draft.units, "unit")}`, `اندازه: ${num(draft.units)} واحد`)}
            <input type="range" min={1} max={9} value={draft.units} className="mt-3 block w-full accent-ink" onChange={(event) => { onChange({ ...draft, units: Number(event.target.value) }); }} />
          </label>
        </div>
        <div>
          <label htmlFor="to" className="text-[0.8125rem] font-semibold text-soft">{T("Where should it go?", "به کجا برود؟")}</label>
          {draft.to ? (
            <p className="mt-1 flex items-center gap-2 rounded-control border border-line bg-raised/50 px-3 py-2"><MapPin size={16} aria-hidden className="flex-none text-soft" />{draft.to.label}<button type="button" className="ms-auto text-xs text-soft underline underline-offset-4" onClick={() => { onChange({ ...draft, to: null }); }}>{T("Change", "تغییر")}</button></p>
          ) : (
            <>
              <div className="mt-1 flex gap-2">
                <input id="to" className="field" autoComplete="off" placeholder={T("Neighborhood, such as Yousefabad", "نام محله، مثلاً یوسف‌آباد")} value={text} aria-invalid={missing} aria-describedby="to-help" onChange={(event) => { setText(event.target.value); setMissing(false); }} />
                <button type="button" className="button button-quiet flex-none" onClick={onPick}><MapPin size={16} aria-hidden />{T("Pick on the map", "از روی نقشه")}</button>
              </div>
              <p id="to-help" className={`mt-1 text-xs ${missing ? "text-urgent" : "text-muted"}`}>{missing ? T("Enter a neighborhood or pick the location on the map.", "محله را بنویسید یا جای آن را روی نقشه بزنید.") : ""}</p>
              {found.length > 0 && <ul className="mt-1 space-y-1">{found.map((quarter) => <li key={`${quarter.name}${String(quarter.lng)}`}><button type="button" className="min-h-10 w-full rounded-control bg-raised/60 px-3 text-start hover:bg-raised" onClick={() => { onChange({ ...draft, to: engine.world.doorNear(quarter.lng, quarter.lat) }); }}>{quarter.name}</button></li>)}</ul>}
            </>
          )}
        </div>
        <div className="flex gap-2"><button type="submit" className="button button-main">{T("Place order", "ثبت سفارش")}</button><button type="button" className="button button-bare" onClick={onClose}>{T("Cancel", "انصراف")}</button></div>
      </form>
    </Modal>
  );
}
