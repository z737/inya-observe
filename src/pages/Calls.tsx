import { useMemo, useState } from 'react';
import { AlertTriangle, XOctagon } from 'lucide-react';
import { useApp } from '../state';
import { metricOf } from '../data/catalog';
import { NOW, agentStats, health, summary } from '../data/engine';
import { duration, fmt } from '../lib/format';
import { Card, Delta, Dot, More, Pill, Section } from '../components/ui';
import { TopN } from '../components/tables';
import { BarList, MultiTrend, TrendChart } from '../components/charts';
import { MetricTile, MiniMetric, breachText, useMetric } from '../components/metric';
import { HealthTimeline } from '../components/health';

const FAILS = ['asrFail', 'ttsFail', 'llmFail', 'bargeFail', 'abrupt', 'blank', 'turnFail', 'langFail'];
type Tab = 'calls' | 'campaigns';

export function Calls() {
  const { env } = useApp();
  const [tab, setTab] = useState<Tab>('calls');
  const lv = { calls: health('calls', env).level, campaigns: health('campaigns', env).level };
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Calls sections">
        {([['calls', 'Calls'], ['campaigns', 'Campaigns']] as const).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}>
            {l}{(lv[v] === 'warn' || lv[v] === 'crit') && <Dot level={lv[v]} />}
          </button>
        ))}
      </div>
      {tab === 'calls' ? <CallsTab /> : <CampaignsTab />}
    </>
  );
}

// ------------------------------------------------------------------ calls
function CallsTab() {
  const { ctx, open } = useApp();
  const h = health('calls', ctx.env);
  const fails = useMemo(() => FAILS.map((mid) => ({ id: mid, label: metricOf('calls', mid).label, v: summary('calls', mid, ctx).value })).sort((a, b) => b.v - a.v), [ctx]);
  const drill = (mid: string) => open({ kind: 'component', id: 'calls', metric: mid });

  return (
    <>
      {h.breaches.length > 0 && (
        <button className={`callout ${h.level}`} onClick={() => drill(h.breaches[0].mid)}>
          {h.level === 'crit' ? <XOctagon /> : <AlertTriangle />}
          <span><b>{breachText(h.breaches[0])}</b> · {duration(NOW - h.breaches[0].since)}</span>
        </button>
      )}

      <div className="stat-group">
        <MetricTile cid="calls" mid="total" onClick={() => drill('total')} />
        <MetricTile cid="calls" mid="connRate" onClick={() => drill('connRate')} />
        <MetricTile cid="calls" mid="turnLat" onClick={() => drill('turnLat')} />
        <MetricTile cid="calls" mid="failed" onClick={() => drill('failed')} />
      </div>

      <CallFunnel />

      <HealthTimeline rows={[{ id: 'calls', label: 'Calls', cids: ['calls'] }]} />

      <div className="grid g-2">
        <Card title="Volume">
          <MultiTrend lines={[{ cid: 'calls', mid: 'total', label: 'Total' }, { cid: 'calls', mid: 'connected', label: 'Connected' }]} height={220} />
        </Card>
        <Card title="Latency">
          <MultiTrend lines={[{ cid: 'calls', mid: 'initLat', label: 'Initial response' }, { cid: 'calls', mid: 'turnLat', label: 'Avg turn' }]} height={220} />
        </Card>
      </div>

      <Card title="Failures by cause">
        <BarList rows={fails} unit="count" onPick={drill} />
      </Card>

      {!ctx.agent && <><ActiveAgents /><AgentTable /></>}

      <More label="More call metrics" hint="4">
        <div className="stat-group">
          {['active', 'completed', 'concurrent', 'duration'].map((mid) => <MiniMetric key={mid} cid="calls" mid={mid} onClick={() => drill(mid)} />)}
        </div>
      </More>
    </>
  );
}

/**
 * Where calls are lost between dial and completion.
 * Order follows a turn through the stack: speech in (ASR) → reasoning (LLM) → speech out (TTS).
 */
function CallFunnel() {
  const { ctx, open } = useApp();
  const stages = useMemo(() => {
    const v = (mid: string) => summary('calls', mid, ctx).value;
    const total = v('total');
    const connected = Math.min(total, v('connected'));
    const asr = connected - v('asrFail');
    const llm = asr - v('llmFail');
    const tts = llm - v('ttsFail');
    const done = Math.min(tts, v('completed'));
    return [
      { id: 'total', label: 'Total calls', v: total },
      { id: 'connected', label: 'Connected', v: connected, drop: { v: total - connected, label: 'not connected', go: { id: 'calls', metric: 'connRate' } } },
      { id: 'asr', label: 'ASR', v: asr, drop: { v: connected - asr, label: 'ASR failures', go: { id: 'asr' } } },
      { id: 'llm', label: 'LLM', v: llm, drop: { v: asr - llm, label: 'LLM failures', go: { id: 'llm' } } },
      { id: 'tts', label: 'TTS', v: tts, drop: { v: llm - tts, label: 'TTS failures', go: { id: 'tts' } } },
      { id: 'completed', label: 'Completed', v: done, drop: { v: tts - done, label: 'other drop-offs', go: { id: 'calls', metric: 'abrupt' } } },
    ];
  }, [ctx]);
  const top = stages[0].v || 1;
  // the stage losing the most calls among ASR / LLM / TTS is the one to look at
  const worst = stages.slice(2, 5).reduce((a, s) => (s.drop!.v > a.drop!.v ? s : a));

  return (
    <Card title="Call pipeline" flush>
      <div className="funnel">
        {stages.map((s) => (
          <div key={s.id} className="funnel-step">
            <span className="lbl">{s.label}</span>
            <b>{fmt(s.v, 'count')}</b>
            <span className="funnel-bar" aria-hidden><i style={{ width: `${(s.v / top) * 100}%` }} /></span>
            <span className="funnel-pct">{((s.v / top) * 100).toFixed(1)}%</span>
            {s.drop ? (
              <button className={`funnel-drop ${s === worst ? 'hot' : ''}`} onClick={() => open({ kind: 'component', ...s.drop!.go })}>
                −{fmt(s.drop.v, 'count')} {s.drop.label}
              </button>
            ) : <span className="funnel-drop none">Dialled</span>}
          </div>
        ))}
      </div>
    </Card>
  );
}

/** 2,000+ agents: show only the busiest, with the fleet size for context. */
function AgentTable() {
  const { ctx, open } = useApp();
  const [n, setN] = useState(10);
  const data = useMemo(() => agentStats(ctx), [ctx]);
  const rows = data.rows.slice(0, n);
  const share = rows.reduce((a, r) => a + r.calls, 0) / Math.max(data.rows.reduce((a, r) => a + r.calls, 0), 1);
  return (
    <Section title="Top agents" sub={`Top ${rows.length} of ${data.total.toLocaleString('en-IN')} agents · ${Math.round(share * 100)}% of calls`} action={<TopN value={n} onChange={setN} />}>
      <Card flush>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Agent</th><th className="left">Organisation</th><th>Calls</th><th>Connection rate</th><th>Failed</th><th>Avg response</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} onClick={() => open({ kind: 'org', id: r.org })}>
                  <td><span className="nm">{r.agent}</span></td>
                  <td className="muted left">{r.org}</td>
                  <td>{fmt(r.calls, 'count')}<Delta pct={(r.calls - r.prevCalls) / Math.max(r.prevCalls, 1) * 100} good="up" /></td>
                  <td className={r.connRate < 55 ? 'lv-warn' : ''}>{r.connRate.toFixed(1)}%</td>
                  <td>{fmt(r.failed, 'count')}</td>
                  <td className={r.latency > 1500 ? 'lv-warn' : ''}>{fmt(r.latency, 'ms')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </Section>
  );
}

/** Agents on a live call right now, most concurrent calls first. */
function ActiveAgents() {
  const { ctx, open } = useApp();
  const [n, setN] = useState(10);
  const data = useMemo(() => agentStats(ctx), [ctx]);
  const live = useMemo(() => data.rows.filter((r) => r.active > 0).sort((a, b) => b.active - a.active), [data]);
  const liveCalls = live.reduce((a, r) => a + r.active, 0);
  return (
    <Section title="Active agents" sub={`${live.length.toLocaleString('en-IN')} of ${data.total.toLocaleString('en-IN')} agents on ${fmt(liveCalls, 'count')} live calls`} action={<TopN value={n} onChange={setN} />}>
      <Card flush>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Agent</th><th className="left">Organisation</th><th>Live calls</th><th>Share of live</th><th>Avg response</th><th className="left">Status</th></tr>
            </thead>
            <tbody>
              {live.slice(0, n).map((r) => {
                const lv = r.latency > 1500 ? 'warn' : 'ok';
                return (
                  <tr key={r.id} onClick={() => open({ kind: 'org', id: r.org })}>
                    <td><span className="nm">{r.agent}</span></td>
                    <td className="muted left">{r.org}</td>
                    <td>{r.active}</td>
                    <td className="muted">{((r.active / Math.max(liveCalls, 1)) * 100).toFixed(1)}%</td>
                    <td className={lv === 'warn' ? 'lv-warn' : ''}>{fmt(r.latency, 'ms')}</td>
                    <td className="left"><Pill level={lv} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </Section>
  );
}

// ------------------------------------------------------------------ campaigns (was its own page)
/** One number in a strip. `label` overrides the catalogue label; `note` is a linked failure count under it. */
function Step({ mid, label, note, noteMid }: { mid: string; label?: string; note?: string; noteMid?: string }) {
  const { m, s, level } = useMetric('campaigns', mid);
  const n = useMetric('campaigns', noteMid ?? mid);
  const { open } = useApp();
  return (
    <button className="step" onClick={() => open({ kind: 'component', id: 'campaigns', metric: mid })}>
      <span className="lbl">{label ?? m.label}</span>
      <b className={level !== 'ok' ? level : undefined}>{fmt(s.value, m.unit)}</b>
      <Delta pct={s.deltaPct} good={m.good} />
      {noteMid && (
        <span className={`note ${n.level}`} onClick={(e) => { e.stopPropagation(); open({ kind: 'component', id: 'campaigns', metric: noteMid }); }}>
          {n.level !== 'ok' && <Dot level={n.level} />}{fmt(n.s.value, n.m.unit)} {note}
        </span>
      )}
    </button>
  );
}

function CampaignsTab() {
  return (
    <>
      <Section title="Pipeline">
        <div className="stat-group">
          <Step mid="scheduled" label="Scheduled" noteMid="delayed" note="delayed" />
          <Step mid="started" label="Started" noteMid="startFail" note="failed" />
          <Step mid="triggered" label="Calls triggered" />
          <Step mid="dispatched" label="Dispatched" noteMid="dispFail" note="failed" />
        </div>
      </Section>

      <HealthTimeline rows={[{ id: 'campaigns', label: 'Campaign', cids: ['campaigns'] }]} />

      <div className="grid g-2">
        <Card title="Dispatch failures"><TrendChart cid="campaigns" mid="dispFail" height={200} /></Card>
        <Card title="Dispatch latency"><TrendChart cid="campaigns" mid="dispLatency" height={200} /></Card>
      </div>

      <div className="grid g-2">
        <Section title="Campaigns">
          <div className="stat-group">
            <Step mid="active" label="Active" /><Step mid="paused" label="Paused" /><Step mid="completed" label="Completed" /><Step mid="failedCamp" label="Failed" />
          </div>
        </Section>
        <Section title="Retries">
          <div className="stat-group">
            <Step mid="retrySched" label="Scheduled" /><Step mid="retryExec" label="Executed" /><Step mid="retryFail" label="Failed" /><Step mid="overdue" label="Overdue" />
          </div>
        </Section>
      </div>
    </>
  );
}
