import type { ReactNode } from 'react';
import { rupees, rupeesShort, verdict } from '../lib/rent';

const SPAN = 0.6; // the scale shows the estimate ±60%

export function Stamp({ kind, children }: { kind: string; children: ReactNode }) {
  return <span className={`stamp is-${kind}`}>{children}</span>;
}

/**
 * The fair-rent gauge: a scale centred on the model's estimate for this flat, a shaded
 * expected range (estimate ± the model's median error), a tick at the estimate, and a triangle at
 * the asking rent. A rent beyond the scale gets an arrow at the end instead of a triangle.
 */
export function Gauge({
  price,
  estimate,
  typicalError,
  unusual = false,
  size = 'sm',
}: {
  price: number;
  estimate: number;
  typicalError: number;
  unusual?: boolean;
  size?: 'sm' | 'lg';
}) {
  const v = verdict(price, estimate, typicalError, unusual);
  const min = estimate * (1 - SPAN);
  const max = estimate * (1 + SPAN);
  const pos = (x: number) => Math.min(100, Math.max(0, ((x - min) / (max - min)) * 100));
  const off = price < min ? ' is-off-low' : price > max ? ' is-off-high' : '';

  return (
    <div className={`gauge gauge-${size} is-${v.kind}`}>
      {size === 'sm' && <Stamp kind={v.kind}>{v.stamp}</Stamp>}
      <div
        className="gauge-scale"
        role="img"
        aria-label={`Asking ${rupees(price)}. Expected range for this flat ${rupees(v.low)} to ${rupees(v.high)}.`}
      >
        <span className={`gauge-marker${off}`} style={{ left: `${pos(price)}%` }} aria-hidden="true" />
        <div className="gauge-track">
          <span className="gauge-band" style={{ left: `${pos(v.low)}%`, width: `${pos(v.high) - pos(v.low)}%` }} />
          <span className="gauge-estimate" />
        </div>
        <div className="gauge-ends" aria-hidden="true">
          <span style={{ left: `${pos(v.low)}%` }}>{rupeesShort(v.low)}</span>
          <span style={{ left: `${pos(v.high)}%` }}>{rupeesShort(v.high)}</span>
        </div>
      </div>
      {size === 'lg' && (
        <dl className="gauge-legend">
          <div>
            <dt>Asking</dt>
            <dd>{rupees(price)}</dd>
          </div>
          <div>
            <dt>Estimate</dt>
            <dd>{rupees(Math.round(estimate / 100) * 100)}</dd>
          </div>
          <div>
            <dt>Expected range</dt>
            <dd>
              {rupees(v.low)}–{rupees(v.high)}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
