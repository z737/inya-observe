import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useApp } from '../state';
import { COMPONENTS, LAYERS, byId, metricOf, type Layer } from '../data/catalog';
import { health, series, summary } from '../data/engine';
import { fmt } from '../lib/format';
import { Card, Chev, Pill, Section } from '../components/ui';
import { Sparkline } from '../components/charts';
import { MiniMetric, breachText } from '../components/metric';
import { Gauge } from '../components/gauge';
import { HealthTimeline } from '../components/health';

// ------------------------------------------------------------------ Services
/** Every service answers the same three questions — how much, how often it fails, how fast (RED). */
const RED: Record<string, { vol?: string; err?: string; lat?: string }> = {
  // fallbacks are read from each service's `fallback` metric when it has one
  'call-handler': { vol: 'incoming', err: 'failed', lat: 'latency' }, 'main-repo': { vol: 'total', err: 'errors', lat: 'latency' },
  asr: { vol: 'total', err: 'failed', lat: 'p95' }, tts: { vol: 'total', err: 'failed', lat: 'p95' },
  'app-nats': { vol: 'consumed', err: 'fail' }, llm: { vol: 'total', err: 'failed', lat: 'ttft' },
  kb: { vol: 'total', err: 'failed', lat: 'latency' }, tools: { vol: 'total', err: 'failed', lat: 'latency' }, mcp: { vol: 'total', err: 'failed', lat: 'latency' },
  'initial-msg': { vol: 'initiated', err: 'failed', lat: 'latency' }, 'call-status': { vol: 'received', err: 'failed', lat: 'latency' },
  'be-redis': { err: 'timeouts', lat: 'latency' }, 'be-mongo': { err: 'failedOps', lat: 'latency' }, 'be-api': { vol: 'total', err: 'errors', lat: 'latency' },
};
const SVC_LAYERS: Layer[] = ['fastorch', 'apporch', 'backend'];

export function Services() {
  const { open } = useApp();
  const rows = COMPONENTS.filter((c) => SVC_LAYERS.includes(c.layer)).map((c) => ({ id: c.id, label: c.name, cids: [c.id], onClick: () => open({ kind: 'component', id: c.id }) }));
  return (
    <>
      <HealthTimeline rows={rows} title="Service health" />
      {SVC_LAYERS.map((layer) => {
        const comps = COMPONENTS.filter((c) => c.layer === layer);
        return (
          <Section key={layer} title={LAYERS[layer].name}>
            <Card flush>
              <div className="rows">
                <div className="row red red-head mono"><span>Service</span><span>Status</span><span>Requests</span><span>Failures</span><span>Fallbacks</span><span>Latency</span><span>Trend</span><span /></div>
                {comps.map((c) => <RedRow key={c.id} cid={c.id} />)}
              </div>
            </Card>
          </Section>
        );
      })}
    </>
  );
}

function RedRow({ cid }: { cid: string }) {
  const { ctx, open } = useApp();
  const c = byId[cid];
  const h = health(cid, ctx.env);
  const r = RED[cid];
  const dim = h.level === 'nodata';
  const d = useMemo(() => {
    const vol = r.vol ? summary(cid, r.vol, ctx).value : undefined;
    const errM = r.err ? metricOf(cid, r.err) : undefined;
    const errV = r.err ? summary(cid, r.err, ctx).value : undefined;
    const latM = r.lat ? metricOf(cid, r.lat) : undefined;
    const lat = r.lat ? summary(cid, r.lat, ctx).value : undefined;
    const trend = r.lat ? series(cid, r.lat, ctx).map((p) => p.v) : [];
    const fb = c.metrics.some((m) => m.id === 'fallback') ? summary(cid, 'fallback', ctx).value : undefined;
    return { vol, errM, errV, latM, lat, trend, fb };
  }, [cid, r, ctx, c]);
  const tone = (mid?: string) => {
    const b = mid && h.breaches.find((x) => x.mid === mid);
    return b ? { color: `var(--${b.level}-fg)` } : undefined;
  };
  const dash = <span className="num muted">—</span>;
  return (
    <button className="row red" onClick={() => open({ kind: 'component', id: cid })}>
      <span className="stack"><b>{c.name}</b>{h.breaches[0] ? <small className={h.level}>{breachText(h.breaches[0])}</small> : dim && <small>Not reporting</small>}</span>
      <span><Pill level={h.level} /></span>
      {dim || d.vol == null ? dash : <span className="num">{fmt(d.vol, 'count')}</span>}
      {dim || d.errV == null ? dash : <span className="num" style={tone(r.err)} title={d.errM!.label}>{fmt(d.errV, d.errM!.unit)}</span>}
      {dim || d.fb == null ? dash : <span className="num" style={tone('fallback')} title="Fallbacks triggered">{fmt(d.fb, 'count')}</span>}
      {dim || d.lat == null ? dash : <span className="num" style={tone(r.lat)} title={d.latM!.label}>{fmt(d.lat, d.latM!.unit)}<small>{d.latM!.label.includes('P95') ? 'p95' : d.latM!.label.includes('first token') ? 'ttft' : 'avg'}</small></span>}
      <span style={{ height: 28, paddingLeft: 8 }}>{!dim && d.trend.length > 0 && <Sparkline data={d.trend} level={h.breaches.some((b) => b.mid === r.lat) ? h.level : 'ok'} height={28} />}</span>
      <Chev />
    </button>
  );
}

// ------------------------------------------------------------------ Infrastructure
export function Infra() {
  const { env, open } = useApp();
  const comps = COMPONENTS.filter((c) => c.layer === 'infra').sort((a, b) => rank(health(b.id, env).level) - rank(health(a.id, env).level));
  const rows = COMPONENTS.filter((c) => c.layer === 'infra').map((c) => ({ id: c.id, label: c.name, cids: [c.id], onClick: () => open({ kind: 'component', id: c.id }) }));
  return (
    <>
      <HealthTimeline rows={rows} title="Infrastructure health" />
      <div className="grid">{comps.map((c) => <InfraCard key={c.id} cid={c.id} />)}</div>
    </>
  );
}
const rank = (l: string) => ({ crit: 3, warn: 2, nodata: 1, ok: 0 } as Record<string, number>)[l];

function InfraCard({ cid }: { cid: string }) {
  const { env, open } = useApp();
  const c = byId[cid];
  const h = health(cid, env);
  const keys = c.metrics.filter((m) => m.key).map((m) => m.id);
  const pctIds = c.metrics.filter((m) => m.unit === 'pct' && /utilisation/i.test(m.label)).map((m) => m.id);
  const lead = h.breaches.find((b) => !pctIds.includes(b.mid))?.mid ?? keys.find((k) => !pctIds.includes(k)) ?? keys[0];
  return (
    <Card
      flush
      title={<>{c.name} <Pill level={h.level} /></>}
      action={<button className="link" onClick={() => open({ kind: 'component', id: cid })}>All {c.metrics.length} <ChevronRight /></button>}
    >
      <div className="stat-group" style={{ '--n': pctIds.length + 1 } as React.CSSProperties}>
        {pctIds.map((mid) => <Gauge key={mid} cid={cid} mid={mid} onClick={() => open({ kind: 'component', id: cid, metric: mid })} />)}
        <MiniMetric cid={cid} mid={lead} onClick={() => open({ kind: 'component', id: cid, metric: lead })} />
      </div>
    </Card>
  );
}
