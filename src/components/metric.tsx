import { useMemo } from 'react';
import { useApp } from '../state';
import { byId, metricOf, LAYERS } from '../data/catalog';
import { health, series, summarise, RANGES, type Level, type Breach } from '../data/engine';
import { fmt, duration } from '../lib/format';
import { Delta, GlobalTag, StatusIcon } from './ui';

export function useMetric(cid: string, mid: string) {
  const { ctx } = useApp();
  const m = metricOf(cid, mid);
  const pts = useMemo(() => series(cid, mid, ctx), [cid, mid, ctx]);
  const s = useMemo(() => summarise(m, pts), [m, pts]);
  const breach = health(cid, ctx.env).breaches.find((b) => b.mid === mid);
  const level: Level = breach?.level ?? 'ok';
  return { m, pts, s, breach, level, spark: pts.map((p) => p.v) };
}

export function useCompareLabel() {
  const { range } = useApp();
  const r = RANGES.find((x) => x.key === range);
  return r ? `vs previous ${r.label}` : 'vs previous period';
}

/**
 * One cell of a stat group (same look as the Overview status row): label → value → change.
 * Breached metrics get a status icon, a coloured value and the live reading. Click goes one level deeper.
 */
export function MetricTile({ cid, mid, label, onClick, pressed, short }: { cid: string; mid: string; label?: string; onClick?: () => void; pressed?: boolean; short?: boolean }) {
  const { m, s, level, breach } = useMetric(cid, mid);
  const cmp = useCompareLabel();
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`kpi ${level !== 'ok' ? level : ''}`} onClick={onClick} aria-pressed={onClick && pressed !== undefined ? pressed : undefined}>
      <span className="lbl" title={label ?? m.label}>{level !== 'ok' && <StatusIcon level={level} />}{label ?? (short ? m.short ?? m.label : m.label)}{!m.org && byId[cid].layer !== 'calls' && <GlobalTag />}</span>
      <b className="val">{fmt(s.value, m.unit)}</b>
      <span className="foot" title={cmp}><Delta pct={s.deltaPct} good={m.good} /></span>
      {breach && <NowLine b={breach} />}
    </Tag>
  );
}

/** Same cell with the compact label — used in drawers and secondary groups. */
export function MiniMetric(p: { cid: string; mid: string; pressed?: boolean; onClick?: () => void }) {
  return <MetricTile {...p} short />;
}

const nowValue = (b: Breach) => { const m = metricOf(b.cid, b.mid); return fmt(b.value, m.unit) + (m.kind === 'flow' ? '/min' : ''); };

/** Live value of a breached metric — the period figure above it can look fine while "now" is not. */
function NowLine({ b }: { b: Breach }) {
  const m = metricOf(b.cid, b.mid);
  return (
    <span className={`now ${b.level}`}>
      <StatusIcon level={b.level} size={12} />
      <span>Now {nowValue(b)} · limit {fmt(b.threshold, m.unit)}</span>
    </span>
  );
}

export function breachText(b: { cid: string; mid: string; value: number; threshold: number; since: number }) {
  const m = metricOf(b.cid, b.mid);
  const unit = m.kind === 'flow' ? '/min' : '';
  return `${m.label} ${fmt(b.value, m.unit)}${unit} (limit ${fmt(b.threshold, m.unit)}${unit})`;
}

export function sinceText(since: number, now: number) { return 'for ' + duration(now - since); }

export const layerName = (cid: string) => LAYERS[byId[cid].layer].name;
