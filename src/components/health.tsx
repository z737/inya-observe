import { useMemo } from 'react';
import { useApp } from '../state';
import { health, healthHistory, worstOf, NOW, type Level } from '../data/engine';
import { LEVEL_TEXT, Pill } from './ui';

export interface HealthRow { id: string; label: string; cids: string[]; onClick?: () => void }

const BUCKETS = 36;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Axis label sized to the window: times within two days, dates beyond (IST). */
function axisLabel(t: number, span: number) {
  const d = new Date(t + 5.5 * 3600000);
  const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  if (span <= 26 * 3600000) return hm;
  if (span <= 3 * 86400000) return `${day} ${hm}`;
  return day;
}

/**
 * Status over the selected period, one bar per row, plus the live state.
 * Each slice shows the worst status seen inside it.
 */
export function HealthTimeline({ rows, title, bare, noLabel }: { rows: HealthRow[]; title?: string; bare?: boolean; noLabel?: boolean }) {
  // a single row with no explicit title: the name moves into the title and the bar takes the full width
  const solo = rows.length === 1 && !title;
  if (solo) { title = `${rows[0].label} health`; noLabel = true; }
  title ??= 'Health';
  const { ctx } = useApp();
  const span = ctx.to - ctx.from;
  const slice = span / BUCKETS;
  const data = useMemo(() => rows.map((r) => {
    const per = r.cids.map((cid) => healthHistory(cid, ctx, BUCKETS));
    const levels = per[0].map((_, i) => worstOf(per.map((p) => p[i])));
    const live = ctx.to >= NOW - 60000;
    const now: Level = live ? worstOf(r.cids.map((cid) => health(cid, ctx.env).level)) : levels[levels.length - 1];
    // the last slice contains "now", so it can never look healthier than the live state
    if (live && now !== 'nodata') levels[levels.length - 1] = worstOf([levels[levels.length - 1], now]);
    return { ...r, levels, now };
  }), [rows, ctx]);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => axisLabel(ctx.from + f * span, span));
  const live = ctx.to >= NOW - 60000;
  const tipSpan = span > 26 * 3600000 ? 2 * 86400000 : span;

  const legend = (
    <div className="legend ht-legend" aria-label="Legend">
      <span><i className="ht-sw ok" />Healthy</span>
      <span><i className="ht-sw warn" />Degraded</span>
      <span><i className="ht-sw crit" />Critical</span>
      <span><i className="ht-sw nodata" />No data</span>
    </div>
  );

  const body = (
    <div className={`ht ${noLabel ? 'no-label' : ''}`}>
      <div className="ht-row ht-head mono">
        {!noLabel && <span />}
        <div className="ht-axis">{ticks.map((t, i) => <span key={i}>{t}</span>)}</div>
        <span>{live ? 'Now' : 'End'}</span>
      </div>
      {data.map((r) => {
        const Name = r.onClick ? 'button' : 'span';
        const bad = r.levels.filter((l) => l === 'warn' || l === 'crit').length;
        return (
          <div className="ht-row" key={r.id}>
            {!noLabel && <Name className="ht-name" onClick={r.onClick}>{r.label}</Name>}
            <div className="ht-bar" role="img" aria-label={`${r.label}: ${bad} of ${BUCKETS} periods with issues`}>
              {r.levels.map((l, i) => (
                <i key={i} className={l} title={`${axisLabel(ctx.from + i * slice, tipSpan)} – ${axisLabel(ctx.from + (i + 1) * slice, tipSpan)} · ${LEVEL_TEXT[l]}`} />
              ))}
            </div>
            <span><Pill level={r.now} /></span>
          </div>
        );
      })}
    </div>
  );
  if (bare) return <>{legend}{body}</>;
  return (
    <section className="card">
      <div className="card-head"><h3>{title}</h3>{legend}</div>
      {body}
    </section>
  );
}
