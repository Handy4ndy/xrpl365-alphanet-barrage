/** Network throughput from ledger stream samples (pure). */

export type LedgerSample = { index: number; txnCount: number; closeMs: number };

/** Network-wide tx per second over the last N ledgers. */
export function networkTps(samples: LedgerSample[], lastN = 10): number | null {
  const xs = samples.slice(-lastN);
  if (xs.length < 2) return null;
  const span = (xs[xs.length - 1].closeMs - xs[0].closeMs) / 1000;
  if (!(span > 0)) return null;
  const tx = xs.slice(1).reduce((a, s) => a + s.txnCount, 0);
  return tx / span;
}

/** Tx closed in the last N samples (includes the newest). */
export function txInWindow(samples: LedgerSample[], lastN = 10): number {
  return samples.slice(-lastN).reduce((a, s) => a + s.txnCount, 0);
}

export function avgTxPerLedger(samples: LedgerSample[], lastN = 10): number | null {
  const xs = samples.slice(-lastN);
  if (!xs.length) return null;
  return xs.reduce((a, s) => a + s.txnCount, 0) / xs.length;
}

/** Mean seconds between closes over the last N samples. */
export function avgCloseSec(samples: LedgerSample[], lastN = 10): number | null {
  const xs = samples.slice(-lastN);
  if (xs.length < 2) return null;
  const span = (xs[xs.length - 1].closeMs - xs[0].closeMs) / 1000;
  const gaps = xs.length - 1;
  if (!(span > 0) || gaps < 1) return null;
  return span / gaps;
}

export function maxTxInWindow(samples: LedgerSample[], lastN = 48): number {
  const xs = samples.slice(-lastN);
  if (!xs.length) return 0;
  return Math.max(...xs.map((s) => s.txnCount));
}

export function pushSample(ring: LedgerSample[], sample: LedgerSample, max = 120): LedgerSample[] {
  const next = ring.length && ring[ring.length - 1].index === sample.index ? ring.slice(0, -1) : ring.slice();
  next.push(sample);
  return next.length > max ? next.slice(next.length - max) : next;
}
