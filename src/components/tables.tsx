import { useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { useApp } from '../state';
import { PROVIDERS, byId, type MetricDef } from '../data/catalog';
import { health, levelOf, modelStats, series, summarise, type Level } from '../data/engine';
import { clock, duration, fmt } from '../lib/format';
import { Card, Delta, Pill } from './ui';
import { useCompareLabel } from './metric';

/* Tables carried over from the original prototype's service detail: "All metrics" and "Over time". */

const per = (m: MetricDef) => (m.kind === 'flow' ? '/min' : '');
/** value comparable with the thresholds: per-minute for flows, raw for levels */
const rate = (m: MetricDef, v: number, ms: number) => (m.kind === 'flow' ? v / (ms / 60000) : v);
const lvClass = (l: Level) => (l === 'warn' || l === 'crit' ? `lv-${l}` : '');

function Note({ children }: { children: React.ReactNode }) {
  return <p className="tbl-note">{children}</p>;
}

export function MetricsTable({ cid, onPick }: { cid: string; onPick?: (mid: string) => void }) {
  const { ctx, env } = useApp();
  const cmp = useCompareLabel();
  const c = byId[cid];
  const h = health(cid, env);
  const rows = useMemo(() => c.metrics.map((m) => {
    const pts = series(cid, m.id, ctx);
    const s = summarise(m, pts);
    const span = m.kind === 'flow' ? ctx.to - ctx.from : 60000;
    const lv = m.warn == null ? 'ok' : levelOf(m, rate(m, s.value, span));
    const above = m.warn == null ? null : pts.filter((p) => levelOf(m, rate(m, p.v, ctx.step)) !== 'ok').length * ctx.step;
    const b = h.breaches.find((x) => x.mid === m.id);
    const status: Level = h.level === 'nodata' ? 'nodata' : b ? b.level : 'ok';
    return { m, s, lv, above, status };
  }), [cid, ctx, c, h]);

  return (
    <Card flush>
      <div className="tbl-wrap">
        <table className="tbl tbl-static">
          <thead>
            <tr>
              <th>Metric</th><th>This period</th><th>Previous period</th><th>Change</th>
              <th title="Thresholds [TO CONFIRM]">Warning at</th><th>Time above warning</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ m, s, lv, above, status }) => (
              <tr key={m.id} className={onPick ? "pick" : undefined} onClick={onPick && (() => onPick(m.id))}>
                <td>{m.label}</td>
                <td className={lvClass(lv)}>{fmt(s.value, m.unit)}</td>
                <td className="muted">{fmt(s.prev, m.unit)}</td>
                <td><Delta pct={s.deltaPct} good={m.good} /></td>
                <td className="muted">{m.warn == null ? '–' : fmt(m.warn, m.unit) + per(m)}</td>
                <td className={above ? 'lv-warn' : 'muted'}>{above == null ? '–' : above ? duration(above) : 'None'}</td>
                <td><Pill level={status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>Counts are totals, levels are averages over the time range · compared {cmp.replace(/^vs\.?\s*/i, 'with ')}</Note>
    </Card>
  );
}

const ROWS = 12;

export function OverTimeTable({ cid }: { cid: string }) {
  const { ctx } = useApp();
  const c = byId[cid];
  const ms = c.metrics.filter((m) => m.warn != null).sort((a, b) => Number(!!b.key) - Number(!!a.key)).slice(0, 4);
  const data = useMemo(() => {
    const all = ms.map((m) => series(cid, m.id, ctx));
    const n = all[0]?.length ?? 0;
    const size = Math.max(1, Math.ceil(n / ROWS));
    const out: { from: number; to: number; cells: { v: number; lv: Level }[] }[] = [];
    for (let i = 0; i < n; i += size) {
      const end = Math.min(n, i + size);
      const span = (end - i) * ctx.step;
      out.push({
        from: all[0][i].t, to: all[0][i].t + span,
        cells: ms.map((m, k) => {
          const vs = all[k].slice(i, end).map((p) => p.v);
          // flows: total in the slice; levels: the worst value seen in it
          const v = m.kind === 'flow' ? vs.reduce((a, x) => a + x, 0) : m.good === 'up' ? Math.min(...vs) : Math.max(...vs);
          return { v, lv: levelOf(m, rate(m, v, span)) };
        }),
      });
    }
    return out.reverse();
  }, [cid, ctx, ms]);
  if (!ms.length) return null;
  const sliceMs = data[0] ? data[0].to - data[0].from : ctx.step;
  // within a day the date is noise; beyond it, the date carries the meaning
  const label = (t: number) => clock(t, ctx.to - ctx.from <= 26 * 3600000 ? 60000 : sliceMs);

  return (
    <Card flush>
      <div className="tbl-wrap">
        <table className="tbl tbl-static">
          <thead>
            <tr><th>Time</th>{ms.map((m) => <th key={m.id}>{m.short ?? m.label} <span className="unit">({m.kind === 'flow' ? 'total' : m.good === 'up' ? 'low' : 'peak'})</span></th>)}</tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.from}>
                <td className="mono">{label(r.from)} – {label(r.to)}</td>
                {r.cells.map((x, k) => <td key={k} className={lvClass(x.lv)}>{fmt(x.v, ms[k].unit)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>Latest first · counts are totals, levels show the worst value in each slice</Note>
    </Card>
  );
}

/** "Top 10 ▾" — keeps agent lists short when the fleet runs into thousands. */
export function TopN({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <span className="select-wrap select-sm">
      <select className="btn btn-sm" aria-label="Rows to show" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {[10, 25, 50].map((n) => <option key={n} value={n}>Top {n}</option>)}
      </select>
      <ChevronDown aria-hidden />
    </span>
  );
}

function ModelRows({ cid }: { cid: string }) {
  const { ctx } = useApp();
  const data = useMemo(() => modelStats(cid, ctx), [cid, ctx]);
  if (!data) return null;
  const worst = data.rows.reduce((a, r) => (r.errRate > a.errRate ? r : a));
  return (
    <>
      <div className="tbl-wrap">
        <table className="tbl tbl-static">
          <thead>
            <tr><th>Provider</th><th className="left">Model</th><th>Requests</th><th>Failures</th><th>Error rate</th><th>Fallbacks</th><th>{data.latLabel}</th></tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.provider + r.model}>
                <td>{r.provider}</td>
                <td className="muted left">{r.model}</td>
                <td>{fmt(r.requests, 'count')}</td>
                <td>{fmt(r.failed, 'count')}</td>
                <td className={r === worst && r.errRate > 0.5 ? 'lv-warn' : ''}>{r.errRate.toFixed(2)}%</td>
                <td>{fmt(r.fallbacks, 'count')}</td>
                <td>{fmt(r.latency, 'ms')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>Sample provider mix · third-party vendors shown as placeholders</Note>
    </>
  );
}

/** ASR / TTS / LLM: requests split by provider and model. */
export function ServiceBreakdown({ cid }: { cid: string }) {
  if (!PROVIDERS[cid]) return null;
  return (
    <Card flush title="By provider and model">
      <ModelRows cid={cid} />
    </Card>
  );
}
