import { createContext, use } from "react";
import type { Choice } from "../../core/dispatch.ts";
import type { Order } from "../../core/types.ts";
import type { FleetMap, Selection } from "./map/fleet-map.ts";

export interface Dragging {
  order: Order;
  /** The version the manager saw when the drag began. */
  version: number;
  choices: Map<string, Choice>;
  over: string | null;
}

export type NoticeTone = "good" | "bad" | "info";

/** What every panel may ask the page to do. */
export interface Desk {
  selection: Selection;
  dragging: Dragging | null;
  fleet: FleetMap | null;
  pick: (selection: Partial<Selection>) => void;
  /** Selects, and flies there on the map. */
  show: (selection: Partial<Selection>) => void;
  dispatch: () => void;
  undo: () => void;
  assign: (order: string, courier: string, version: number) => void;
  cancel: (order: string) => void;
  notice: (text: string, tone?: NoticeTone) => void;
  openPhone: (order: string | null, side?: "customer" | "courier") => void;
  grab: (order: Order, event: React.PointerEvent) => void;
}

export const DeskContext = createContext<Desk | null>(null);
export const useDesk = (): Desk => use(DeskContext)!;
