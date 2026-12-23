import { Motorbike, Snowflake, Truck, Van, type LucideProps } from "lucide-react";
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { T } from "../../core/lang.ts";
import type { VehicleKind } from "../../core/network.ts";
import { TONE, type Tone } from "./look.ts";

export function VehicleIcon({ kind, ...props }: { kind: VehicleKind } & LucideProps) {
  const Icon = kind === "bike" ? Motorbike : kind === "van" ? Van : Truck;
  return <Icon aria-hidden {...props} />;
}

export const ColdIcon = (props: LucideProps) => <Snowflake aria-hidden {...props} />;

export const toned = (color: string): CSSProperties => ({ "--tone": color }) as CSSProperties;

export const Dot = ({ tone }: { tone: Tone }) => <span className="dot" style={toned(TONE[tone])} />;

export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
}

/** Tabs with arrow keys, as the ARIA practices describe them. */
export function Tabs<T extends string>({ items, value, onChange, label, prefix, className = "switch" }: { items: TabItem<T>[]; value: T; onChange: (id: T) => void; label: string; prefix: string; className?: string }) {
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: T(-1, 1), ArrowRight: T(1, -1) }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = items[(items.findIndex((item) => item.id === value) + step + items.length) % items.length]!;
    onChange(next.id);
    document.getElementById(`${prefix}-tab-${next.id}`)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={className} onKeyDown={move}>
      {items.map((item) => (
        <button key={item.id} type="button" role="tab" id={`${prefix}-tab-${item.id}`} aria-controls={`${prefix}-panel`} aria-selected={item.id === value} tabIndex={item.id === value ? 0 : -1} onClick={() => { onChange(item.id); }}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** A modal box that the browser itself keeps focus in. */
export function Modal({ title, onClose, children, className = "" }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = box.current!;
    dialog.showModal();
    return () => { dialog.close(); };
  }, []);
  return (
    <dialog
      ref={box} aria-label={title} className={`rise m-auto w-[min(36rem,calc(100vw-1.5rem))] rounded-panel border border-line bg-panel text-ink shadow-2xl ${className}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      {children}
    </dialog>
  );
}
