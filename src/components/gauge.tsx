import { useMetric } from './metric';
import { fmt } from '../lib/format';
import { Delta, LEVEL_TEXT } from './ui';
import type { Level } from '../data/engine';

const SEGS = 24;

/**
 * Half-donut meter for bounded utilisation metrics (0–100%).
 * Segments fill up to the value; colour follows the metric's status, with the warning level marked on the arc.
 */
export function Gauge({ cid, mid, onClick }: { cid: string; mid: string; onClick?: () => void }) {
  const { m, s, level } = useMetric(cid, mid);
  const pct = Math.max(0, Math.min(100, s.value));
  const filled = Math.round((pct / 100) * SEGS);
  const warnSeg = m.warn != null ? Math.round((m.warn / 100) * SEGS) : -1;
  const lv: Level = level;
  const W = 200, H = 112, cx = W / 2, cy = 100, r1 = 66, r2 = 92;

  const segs = Array.from({ length: SEGS }, (_, i) => {
    // spread segments across 180°, small gap between each
    const gap = 0.022;
    const a0 = Math.PI - (i / SEGS) * Math.PI - gap, a1 = Math.PI - ((i + 1) / SEGS) * Math.PI + gap;
    const p = (r: number, a: number) => `${cx + r * Math.cos(a)} ${cy - r * Math.sin(a)}`;
    return <path key={i} d={`M ${p(r1, a0)} L ${p(r2, a0)} A ${r2} ${r2} 0 0 1 ${p(r2, a1)} L ${p(r1, a1)} A ${r1} ${r1} 0 0 0 ${p(r1, a0)} Z`}
      className={i < filled ? `on ${lv}` : i >= warnSeg && warnSeg >= 0 ? 'off past' : 'off'} />;
  });

  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="gauge" onClick={onClick} aria-label={`${m.label} ${fmt(s.value, m.unit)}, ${LEVEL_TEXT[lv]}`}>
      <span className="lbl">{m.short ?? m.label}</span>
      <span className="gauge-dial">
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden>{segs}</svg>
        <span className="gauge-val"><b className={lv}>{fmt(s.value, m.unit)}</b></span>
      </span>
      <span className="gauge-foot"><Delta pct={s.deltaPct} good={m.good} />{m.warn != null && <span className="muted">warn {m.warn}%</span>}</span>
    </Tag>
  );
}
