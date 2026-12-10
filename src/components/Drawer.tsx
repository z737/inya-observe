import { useEffect } from 'react';
import { X, CircleDashed, AlertTriangle, XOctagon, GitCommitVertical } from 'lucide-react';
import { useApp } from '../state';
import { byId, LAYERS, changesFor } from '../data/catalog';
import { NOW, health, orgStats } from '../data/engine';
import { fmt, duration, clock } from '../lib/format';
import { Card, Delta, GlobalTag, More, Pill } from './ui';
import { BarList, TrendChart } from './charts';
import { MiniMetric, breachText, useMetric, useCompareLabel } from './metric';
import { HealthTimeline } from './health';
import { MetricsTable, ServiceBreakdown } from './tables';

export function DrawerHost() {
  const { drawer, open } = useApp();
  useEffect(() => {
    if (!drawer) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && open(null);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [drawer, open]);
  if (!drawer) return null;
  return (
    <>
      <div className="scrim" onClick={() => open(null)} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Details">
        {drawer.kind === 'component' ? <ComponentDetail id={drawer.id} metric={drawer.metric} key={drawer.id} /> : <OrgDetail id={drawer.id} key={drawer.id} />}
      </aside>
    </>
  );
}

function Close() {
  const { open } = useApp();
  return (
    <div className="x-row">
      <button className="btn btn-ghost btn-sm btn-icon" onClick={() => open(null)} aria-label="Close details" autoFocus><X aria-hidden /></button>
    </div>
  );
}

// ------------------------------------------------------------------ component
function ComponentDetail({ id, metric }: { id: string; metric?: string }) {
  const { env, open } = useApp();
  const c = byId[id];
  const h = health(id, env);
  const keyIds = c.metrics.filter((m) => m.key).map((m) => m.id);
  const allIds = [...keyIds, ...c.metrics.filter((m) => !m.key).map((m) => m.id)];
  const focus = metric ?? h.breaches[0]?.mid ?? keyIds[0];
  const setFocus = (mid: string) => open({ kind: 'component', id, metric: mid });
  const anyOrg = c.metrics.some((m) => m.org);
  // A deploy shortly before the first breach is the first thing on-call checks.
  const firstBreach = Math.min(...h.breaches.map((b) => b.since));
  const suspect = isFinite(firstBreach)
    ? changesFor([id], firstBreach - 2 * 3600000, firstBreach, NOW).deploys.sort((a, b) => b.t - a.t)[0]
    : undefined;

  return (
    <>
      <div className="drawer-head">
        <span className="eyebrow mono">{LAYERS[c.layer].name}</span>
        <h2>{c.name} <Pill level={h.level} />{!anyOrg && <GlobalTag force />}</h2>
        <Close />
      </div>
      <div className="drawer-body">
        {h.level === 'nodata' && <div className="callout nodata"><CircleDashed aria-hidden />Not reporting for 18 min. Showing last known values.</div>}
        {h.breaches.length > 0 && (
          <div className={`callout ${h.level}`}>
            {h.level === 'crit' ? <XOctagon aria-hidden /> : <AlertTriangle aria-hidden />}
            <div className="callout-list">
              {h.breaches.slice(0, 3).map((b) => (
                <button key={b.mid} className="link" onClick={() => setFocus(b.mid)}>{breachText(b)}<span className="muted"> · {duration(NOW - b.since)}</span></button>
              ))}
            </div>
          </div>
        )}
        {suspect && (
          <div className="callout info"><GitCommitVertical aria-hidden />
            <span>Deploy <b>{suspect.title}</b> at {clock(suspect.t, 60000)}, {duration(firstBreach - suspect.t)} before</span>
          </div>
        )}

        <HealthTimeline rows={[{ id, label: c.name, cids: [id] }]} />

        <FocusChart cid={id} mid={focus} />

        <div className="stat-group dense" style={{ '--n': balancedCols(allIds.length) } as React.CSSProperties}>
          {allIds.map((mid) => <MiniMetric key={mid} cid={id} mid={mid} pressed={focus === mid} onClick={() => setFocus(mid)} />)}
        </div>

        <ServiceBreakdown cid={id} />

        <More label="Metrics table">
          <MetricsTable cid={id} onPick={setFocus} />
        </More>
      </div>
    </>
  );
}

/** Columns for an even grid: at most 5 per row, rows as full as possible (10 → 5+5, 7 → 4+3). */
const balancedCols = (n: number) => Math.ceil(n / Math.ceil(n / 5));

function FocusChart({ cid, mid }: { cid: string; mid: string }) {
  const { m, s } = useMetric(cid, mid);
  const cmp = useCompareLabel();
  return (
    <Card
      title={<>{m.label}{!m.org && <GlobalTag />}</>}
      action={<div className="headline"><b>{fmt(s.value, m.unit)}</b><span title={cmp}><Delta pct={s.deltaPct} good={m.good} /></span></div>}
    >
      <TrendChart cid={cid} mid={mid} height={200} />
    </Card>
  );
}

// ------------------------------------------------------------------ organisation
function OrgDetail({ id }: { id: string }) {
  const { ctx, open } = useApp();
  const o = orgStats(id, ctx);
  const stats: [string, string, React.ReactNode?][] = [
    ['Total calls', fmt(o.total, 'count'), <Delta pct={(o.total - o.totalPrev) / o.totalPrev * 100} good="up" />],
    ['Attempted calls', fmt(o.attempted, 'count')],
    ['Connected calls', fmt(o.connected, 'count')],
    ['Failed calls', fmt(o.failed, 'count')],
    ['Active calls', fmt(o.active, 'num')],
    ['Connection rate', o.connRate.toFixed(1) + '%'],
    ['Avg call duration', fmt(o.avgDur, 'sec')],
    ['Total call duration', fmt(o.totalMin, 'count') + ' min'],
    ['Avg response latency', fmt(o.latency, 'ms')],
    ['LLM tokens', fmt(o.tokens, 'tokens')],
  ];
  const failSum = o.failures.reduce((a, f) => a + f.v, 0);
  return (
    <>
      <div className="drawer-head">
        <span className="eyebrow mono">Organisation · {o.org.vertical}</span>
        <h2>{id}</h2>
        <Close />
      </div>
      <div className="drawer-body">
        <div className="stat-grid">
          {stats.map(([l, v, d]) => (
            <div key={l}><span>{l}</span><b>{v} {d}</b></div>
          ))}
        </div>

        <Card title="Calls by campaign"><BarList rows={o.byCampaign.map((r) => ({ id: r.label, ...r }))} unit="count" /></Card>

        <Card title="Failure breakdown">
          <BarList rows={o.failures.map((f) => ({ id: f.id, label: f.label, v: f.v }))} unit="count" total={failSum}
            onPick={(mid) => open({ kind: 'component', id: 'calls', metric: mid })} />
        </Card>
      </div>
    </>
  );
}
