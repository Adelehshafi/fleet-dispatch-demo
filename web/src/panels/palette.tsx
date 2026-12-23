import { CirclePlay, MapPin, Package, Search } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { orderNumber } from "../../../core/text.ts";
import { SCENARIOS } from "../../../sim/scenarios.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { isOpen, stateOf } from "../look.ts";
import { Modal, VehicleIcon } from "../ui.tsx";
import { T } from "../../../core/lang.ts";

interface Item {
  id: string;
  label: string;
  hint: string;
  icon: ReactNode;
  run: () => void;
}

const plain = (text: string) => text.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).toLowerCase();

export function Palette({ onClose, commands, onScenario }: { onClose: () => void; commands: { label: string; run: () => void }[]; onScenario: (id: (typeof SCENARIOS)[number]["id"]) => void }) {
  const engine = useEngine();
  const desk = useDesk();
  const [text, setText] = useState("");
  const [index, setIndex] = useState(0);
  const query = plain(text.trim());
  const all: Item[] = [
    ...commands.map((command): Item => ({ id: command.label, label: command.label, hint: T("Command", "دستور"), icon: <CirclePlay size={16} aria-hidden />, run: command.run })),
    ...engine.couriers().map((courier): Item => ({ id: courier.profile.id, label: courier.profile.name, hint: stateOf(engine, courier).text, icon: <VehicleIcon kind={courier.profile.kind} size={16} />, run: () => { desk.show({ courier: courier.profile.id, order: null }); } })),
    ...engine.orders().filter(isOpen).map((order): Item => ({ id: order.id, label: T(`Order ${orderNumber(order.id)}, ${order.shop}`, `سفارش ${orderNumber(order.id)}، ${order.shop}`), hint: order.to.label, icon: <Package size={16} aria-hidden />, run: () => { desk.show({ order: order.id, courier: order.courier }); } })),
    ...SCENARIOS.map((scenario): Item => ({ id: scenario.id, label: scenario.title, hint: T("Scenario", "سناریو"), icon: <CirclePlay size={16} aria-hidden />, run: () => { onScenario(scenario.id); } })),
    ...(query.length > 1 ? engine.city.quarters.map((quarter): Item => ({ id: `${quarter.name}${String(quarter.lng)}`, label: quarter.name, hint: T("Neighborhood", "محله"), icon: <MapPin size={16} aria-hidden />, run: () => { desk.fleet?.focus(quarter.lng, quarter.lat, 14.5); } })) : []),
  ];
  const found = all.filter((item) => query === "" || plain(`${item.label} ${item.hint} ${item.id}`).includes(query)).slice(0, 9);
  const current = Math.min(index, found.length - 1);
  const go = (item: Item | undefined) => { if (item) { onClose(); item.run(); } };
  const key = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      setIndex((current + step + found.length) % Math.max(found.length, 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(found[current]);
    }
  };
  return (
    <Modal title={T("Search or command", "جست‌وجو یا دستور")} onClose={onClose} className="mt-[12dvh]">
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search size={18} aria-hidden className="text-muted" />
        <input autoFocus role="combobox" aria-expanded aria-controls="found" aria-activedescendant={found[current] ? `found-${String(current)}` : undefined} aria-label={T("Search or command", "جست‌وجو یا دستور")} placeholder={T("Courier, order number, neighborhood, or command", "نام سفیر، شمارهٔ سفارش، محله یا دستور")} autoComplete="off" className="min-h-14 flex-1 bg-transparent text-base outline-none placeholder:text-muted" value={text} onChange={(event) => { setText(event.target.value); setIndex(0); }} onKeyDown={key} />
      </div>
      <ul id="found" role="listbox" aria-label={T("Results", "نتیجه‌ها")} className="max-h-[50dvh] overflow-y-auto p-2">
        {found.map((item, i) => (
          <li key={item.id} id={`found-${String(i)}`} role="option" aria-selected={i === current} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3 aria-selected:bg-raised" onPointerMove={() => { setIndex(i); }} onClick={() => { go(item); }}>
            <span className="text-soft">{item.icon}</span><span className="truncate font-semibold">{item.label}</span><span className="ms-auto max-w-[45%] truncate text-xs text-muted">{item.hint}</span>
          </li>
        ))}
        {found.length === 0 && <li className="px-3 py-4 text-muted">{T("Nothing found. Try a neighborhood or an order number.", "چیزی پیدا نشد. نام محله یا شمارهٔ سفارش را امتحان کنید.")}</li>}
      </ul>
    </Modal>
  );
}
