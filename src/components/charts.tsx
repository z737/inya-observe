import { useMemo } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ComposedChart, LabelList, Line, ReferenceArea, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useApp } from '../state';
import { metricOf, changesFor } from '../data/catalog';
import { MIN, NOW, granLabel, series, type Ctx, type Level, type Point } from '../data/engine';
import { clock, fmt, tick } from '../lib/format';
import type { Unit } from '../data/catalog';

/**
 * Chart colours per theme. Series pairs were run through the dataviz validator:
 * light #0070f3/#eb367f and dark #3291ff/#f060a8 both pass CVD and contrast checks.
 */
const PALETTES = {
  light: {
    series: ['#0070f3', '#eb367f'], prev: '#a1a1a1', grid: '#ebebeb', axis: '#888888', text: '#171717', sub: '#4d4d4d',
    track: '#f5f5f5', cursor: '#a1a1a1', surface: '#ffffff', warn: '#f5a623', crit: '#ee0000', deploy: '#4d4d4d', nodata: '#a1a1a1',
  },
  dark: {
    series: ['#3291ff', '#f060a8'], prev: '#5e5e5e', grid: '#1f1f1f', axis: '#8f8f8f', text: '#ededed', sub: '#a1a1a1',
    track: '#1a1a1a', cursor: '#5e5e5e', surface: '#0a0a0a', warn: '#f5a623', crit: '#ff4d4d', deploy: '#a1a1a1', nodata: '#5e5e5e',
  },
};
type Pal = typeof PALETTES.light;
export function usePalette(): Pal { return PALETTES[useApp().theme]; }
const statusMark = (p: Pal, l: Level) => ({ ok: p.series[0], warn: p.warn, crit: p.crit, nodata: p.nodata }[l]);
const axisTick = (p: Pal) => ({ fontSize: 11, fill: p.axis, fontFamily: 'var(--mono)' });

// ---------------------------------------------------------------- sparkline
export function Sparkline({ data, level = 'ok', height = 36 }: { data: number[]; level?: Level; height?: number }) {
  const p = usePalette();
  const d = useMemo(() => data.map((v, i) => ({ i, v })), [data]);
  const c = statusMark(p, level);
  return (
    <div className="spark" style={{ height }} aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={d} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <YAxis hide domain={['dataMin', 'dataMax']} />
          <Area type="monotone" dataKey="v" stroke={c} strokeWidth={1.5} fill={c} fillOpacity={0.08} isAnimationActive={false} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------- tooltip
type TTRow = { name: string; color: string; value: string };
function TT({ title, rows }: { title: string; rows: TTRow[] }) {
  return (
    <div className="tt">
      <div className="h">{title}</div>
      {rows.map((r) => (
        <div className="r" key={r.name + r.value}>
          <span><i style={{ background: r.color }} />{r.name}</span><b>{r.value}</b>
        </div>
      ))}
    </div>
  );
}

/** Round axis: 4–5 clean ticks from 0. */
function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(+v.toPrecision(6));
  return out;
}

// ---------------------------------------------------------------- incidents & deploys
/** Incidents (shaded) and deploys (vertical lines) for the components a chart shows. Production only. */
function useMarkers(cids: string[], ctx: Ctx, first: number, last: number) {
  return useMemo(() => {
    if (ctx.env !== 'production') return { incidents: [], deploys: [] };
    const ch = changesFor(cids, ctx.from, ctx.to, NOW);
    return {
      // at least one interval wide, so a 40-min incident stays visible on a 30-day chart
      incidents: ch.incidents.map((i) => {
        const x1 = Math.max(Math.floor(i.from / ctx.step) * ctx.step, first);
        return { ...i, x1, x2: Math.min(Math.max(i.to, x1 + ctx.step), last + ctx.step) };
      }).filter((i) => i.x2 > i.x1),
      deploys: ch.deploys,
    };
  }, [cids.join(), ctx, first, last]); // eslint-disable-line react-hooks/exhaustive-deps
}
type Markers = ReturnType<typeof useMarkers>;

function markerEls(p: Pal, mk: Markers, last: number) {
  return [
    ...mk.incidents.map((i) => <ReferenceArea key={'i' + i.title} x1={i.x1} x2={Math.min(i.x2, last)} fill={p.crit} fillOpacity={0.08} stroke="none" ifOverflow="hidden" />),
    ...mk.deploys.map((d) => (
      <ReferenceLine key={'d' + d.title} x={d.t} stroke={d.ok ? p.deploy : p.crit} strokeWidth={1.5} strokeDasharray="2 3" ifOverflow="hidden" />
    )),
  ];
}
function markerRows(p: Pal, mk: Markers, t: number, step: number): TTRow[] {
  return [
    ...mk.incidents.filter((i) => i.from < t + step && i.to > t).map((i) => ({ name: 'Incident', color: p.crit, value: i.title })),
    ...mk.deploys.filter((d) => d.t >= t && d.t < t + step).map((d) => ({ name: d.ok ? 'Deploy' : 'Deploy failed', color: d.ok ? p.deploy : p.crit, value: d.title })),
  ];
}
function MarkerLegend({ p, mk }: { p: Pal; mk: Markers }) {
  return (
    <>
      {mk.incidents.length > 0 && <span><i style={{ background: p.crit, opacity: 0.25 }} />Incident</span>}
      {mk.deploys.length > 0 && <span><i className="dash v" style={{ borderColor: p.deploy }} />Deploy</span>}
    </>
  );
}

// ---------------------------------------------------------------- single-metric trend (this period vs previous)
export function TrendChart({ cid, mid, height = 220, compare = true, orgs }: { cid: string; mid: string; height?: number; compare?: boolean; orgs?: string[] }) {
  const app = useApp();
  const p = usePalette();
  const ctx = useMemo(() => (orgs ? { ...app.ctx, orgs } : app.ctx), [app.ctx, orgs]);
  const m = metricOf(cid, mid);
  const data = useMemo(() => series(cid, mid, ctx), [cid, mid, ctx]);
  const per = m.kind === 'flow' ? ctx.step / MIN : 1;
  const warn = m.warn != null ? m.warn * per : undefined;
  const crit = m.crit != null ? m.crit * per : undefined;
  const max = Math.max(...data.map((d) => Math.max(d.v, compare ? d.prev : 0)));
  const min = Math.min(...data.map((d) => Math.min(d.v, compare ? d.prev : Infinity)));
  const near = (x?: number) => x != null && (m.good === 'up' ? x >= min * 0.9 : x <= max * 1.8);
  const showWarn = near(warn), showCrit = near(crit);
  const ticks = niceTicks(Math.max(max, showWarn ? warn! : 0, showCrit ? crit! : 0) * 1.04);
  const top = ticks[ticks.length - 1];
  const availability = m.unit === 'pct' && m.good === 'up' && m.base > 90;
  const domain: [number, number] = availability ? [Math.floor(Math.min(min, showCrit ? crit! : 100) * 10 - 1) / 10, 100] : [0, top];
  const first = data[0]?.t ?? ctx.from, last = data[data.length - 1]?.t ?? ctx.to;
  const mk = useMarkers([cid], ctx, first, last);
  const s0 = p.series[0];

  return (
    <div className="chart">
      <div className="legend">
        <span><i className="line" style={{ background: s0 }} />Now</span>
        {compare && <span><i className="line" style={{ background: p.prev }} />Previous</span>}
        {showWarn && <span><i className="dash" style={{ borderColor: p.warn }} />Warn {fmt(warn!, m.unit)}</span>}
        {showCrit && <span><i className="dash" style={{ borderColor: p.crit }} />Critical {fmt(crit!, m.unit)}</span>}
        <MarkerLegend p={p} mk={mk} />
        <span className="muted mono" style={{ marginLeft: 'auto' }}>{granLabel(ctx.step)}</span>
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={p.grid} />
            <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(t) => clock(t, ctx.step)} tick={axisTick(p)} tickLine={false} axisLine={{ stroke: p.grid }} minTickGap={48} />
            <YAxis domain={domain} ticks={availability ? undefined : ticks} tickFormatter={(v) => tick(v, m.unit)} tick={axisTick(p)} tickLine={false} axisLine={false} width={52} allowDataOverflow={availability} />
            <Tooltip
              cursor={{ stroke: p.cursor, strokeWidth: 1 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const pt = payload[0].payload as Point;
                const rows: TTRow[] = [{ name: 'Now', color: s0, value: fmt(pt.v, m.unit) }];
                if (compare) rows.push({ name: 'Previous', color: p.prev, value: fmt(pt.prev, m.unit) });
                rows.push(...markerRows(p, mk, pt.t, ctx.step));
                return <TT title={clock(pt.t, Math.min(ctx.step, 3600000))} rows={rows} />;
              }}
            />
            {markerEls(p, mk, last)}
            {showCrit && <ReferenceLine y={crit} stroke={p.crit} strokeDasharray="4 4" strokeWidth={1} ifOverflow="extendDomain" />}
            {showWarn && <ReferenceLine y={warn} stroke={p.warn} strokeDasharray="4 4" strokeWidth={1} ifOverflow="extendDomain" />}
            {compare && <Line type="monotone" dataKey="prev" stroke={p.prev} strokeWidth={1.5} dot={false} activeDot={{ r: 4, stroke: p.surface, strokeWidth: 2 }} isAnimationActive={false} />}
            <Area type="monotone" dataKey="v" stroke={s0} strokeWidth={2} fill={s0} fillOpacity={0.08} dot={false} activeDot={{ r: 4, stroke: p.surface, strokeWidth: 2 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- two metrics, same unit
export function MultiTrend({ lines, height = 220 }: { lines: { cid: string; mid: string; label?: string }[]; height?: number }) {
  const { ctx } = useApp();
  const p = usePalette();
  const unit: Unit = metricOf(lines[0].cid, lines[0].mid).unit;
  const data = useMemo(() => {
    const s = lines.map((l) => series(l.cid, l.mid, ctx));
    return s[0].map((pt, i) => {
      const row: Record<string, number> = { t: pt.t };
      s.forEach((sj, j) => { row[`s${j}`] = sj[i].v; });
      return row;
    });
  }, [lines, ctx]);
  const names = lines.map((l) => l.label ?? metricOf(l.cid, l.mid).label);
  const first = data[0]?.t ?? ctx.from, last = data[data.length - 1]?.t ?? ctx.to;
  const mk = useMarkers([...new Set(lines.map((l) => l.cid))], ctx, first, last);

  return (
    <div className="chart">
      <div className="legend">
        {names.map((n, i) => <span key={n}><i className="line" style={{ background: p.series[i] }} />{n}</span>)}
        <MarkerLegend p={p} mk={mk} />
        <span className="muted mono" style={{ marginLeft: 'auto' }}>{granLabel(ctx.step)}</span>
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={p.grid} />
            <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(t) => clock(t, ctx.step)} tick={axisTick(p)} tickLine={false} axisLine={{ stroke: p.grid }} minTickGap={48} />
            <YAxis tickFormatter={(v) => tick(v, unit)} tick={axisTick(p)} tickLine={false} axisLine={false} width={52} />
            <Tooltip
              cursor={{ stroke: p.cursor, strokeWidth: 1 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const r = payload[0].payload as Record<string, number>;
                return <TT title={clock(r.t, Math.min(ctx.step, 3600000))} rows={[...names.map((n, i) => ({ name: n, color: p.series[i], value: fmt(r[`s${i}`], unit) })), ...markerRows(p, mk, r.t, ctx.step)]} />;
              }}
            />
            {markerEls(p, mk, last)}
            {names.map((n, i) => <Line key={n} type="monotone" dataKey={`s${i}`} stroke={p.series[i]} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: p.surface, strokeWidth: 2 }} isAnimationActive={false} />)}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- horizontal bars (ranked breakdowns)
export interface BarRow { id: string; label: string; v: number; level?: Level }
export function BarList({ rows, unit, onPick, total }: { rows: BarRow[]; unit: Unit; onPick?: (id: string) => void; total?: number }) {
  const p = usePalette();
  const h = rows.length * 32 + 4;
  const sum = total ?? rows.reduce((a, r) => a + r.v, 0);
  return (
    <div style={{ height: h }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 104, bottom: 0, left: 0 }} barCategoryGap={9}>
          <XAxis type="number" hide domain={[0, 'dataMax']} />
          <YAxis type="category" dataKey="label" width={190} tickLine={false} axisLine={false}
            tick={({ x, y, payload }) => (
              <text x={Number(x) - 8} y={Number(y)} dy={4} textAnchor="end" fontSize={13} fill={p.sub}>{String(payload.value)}</text>
            )} />
          <Tooltip
            cursor={{ fill: p.track, opacity: 0.6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const r = payload[0].payload as BarRow;
              return <TT title={r.label} rows={[{ name: 'Count', color: p.series[0], value: fmt(r.v, unit) }, { name: 'Share', color: 'transparent', value: (r.v / sum * 100).toFixed(1) + '%' }]} />;
            }}
          />
          <Bar
            dataKey="v" fill={p.series[0]} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false}
            onClick={onPick ? (d) => onPick((d as unknown as { payload: BarRow }).payload.id) : undefined}
            style={onPick ? { cursor: 'pointer' } : undefined}
            background={{ fill: p.track, radius: 4 }}
          >
            <LabelList dataKey="v" content={(lp) => {
              const { x, y, width, height, value } = lp as { x: number; y: number; width: number; height: number; value: number };
              return <text x={x + width + 8} y={y + height / 2} dy={4} fontSize={12} fill={p.sub} fontFamily="var(--mono)">{fmt(Number(value), unit)} · {(Number(value) / sum * 100).toFixed(0)}%</text>;
            }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
