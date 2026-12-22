export interface Motion {
  /** Metres per second. */
  speed: number;
  metresToStop: number;
  /** Seconds since the phone last moved. */
  stillFor: number;
  battery: number;
}

// #region polling
/**
 * Seconds until the phone reads GPS again.
 * Reading GPS costs battery, so a parked phone sleeps and only the last metres are watched closely.
 */
export function nextFixIn({ speed, metresToStop, stillFor, battery }: Motion): number {
  const seconds = stillFor > 60 ? 60 : metresToStop < 400 ? 3 : speed < 3 ? 10 : Math.min(Math.max(120 / speed, 5), 15);
  return battery < 15 && metresToStop >= 400 ? seconds * 2 : seconds;
}
// #endregion
