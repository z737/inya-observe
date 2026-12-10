import { useState } from 'react';
import { ChevronRight, CheckCircle2 } from 'lucide-react';
import { useApp } from '../state';
import { byId, metricOf, LAYERS } from '../data/catalog';
import { NOW, platformHealth, type Breach } from '../data/engine';
import { duration, fmt } from '../lib/format';
import { Card, Chev, Pill, Section, Segmented, StatusIcon } from '../components/ui';
import { HealthTimeline } from '../components/health';

export function Alerts() {
  const { env, open } = useApp();
  const ph = platformHealth(env);
  const [sev, setSev] = useState<'all' | 'crit' | 'warn'>('all');
  const list = ph.breaches.filter((b) => sev === 'all' || b.level === sev);
  const byComp = new Map<string, Breach[]>();
  list.forEach((b) => byComp.set(b.cid, [...(byComp.get(b.cid) ?? []), b]));
  const groups = [...byComp].sort((x, y) => (y[1].some((b) => b.level === 'crit') ? 1 : 0) - (x[1].some((b) => b.level === 'crit') ? 1 : 0));
  const silent = ph.rows.filter((r) => r.h.level === 'nodata');

  const affected = [...new Set([...ph.breaches.map((b) => b.cid), ...silent.map((r) => r.c.id)])]
    .map((cid) => ({ id: cid, label: byId[cid].name, cids: [cid], onClick: () => open({ kind: 'component', id: cid }) }));
  return (
    <>
      {affected.length > 0 && <HealthTimeline rows={affected} title="Affected components" />}
      <Section
        title="Active alerts"
        action={<Segmented label="Severity" value={sev} onChange={setSev} options={[
          { value: 'all', label: `All ${ph.critAlerts + ph.warnAlerts}` }, { value: 'crit', label: `Critical ${ph.critAlerts}` }, { value: 'warn', label: `Warning ${ph.warnAlerts}` },
        ]} />}
      >
        <Card flush>
          {groups.length === 0 ? <div className="empty"><CheckCircle2 />No alerts.</div> : (
            <div className="rows">
              {groups.map(([cid, bs], gi) => {
                const c = byId[cid];
                const worst = bs.some((b) => b.level === 'crit') ? 'crit' : 'warn';
                const start = Math.min(...bs.map((b) => b.since));
                return (
                  <details key={cid} className="group" open={gi === 0}>
                    <summary className="row alert-row">
                      <span><Pill level={worst} /></span>
                      <span className="stack"><b>{c.name}</b><small>{LAYERS[c.layer].name}</small></span>
                      <span className="cell-text">{bs.length} signal{bs.length > 1 ? 's' : ''}</span>
                      <span className="mono muted r">{duration(NOW - start)}</span>
                      <Chev />
                    </summary>
                    <div className="kids">
                      {bs.map((b) => {
                        const m = metricOf(b.cid, b.mid);
                        const per = m.kind === 'flow' ? '/min' : '';
                        return (
                          <button key={b.mid} className="row kid" onClick={() => open({ kind: 'component', id: b.cid, metric: b.mid })}>
                            <span className={`name ico ${b.level}`}><StatusIcon level={b.level} /><span>{m.label}</span></span>
                            <span className="mono">{fmt(b.value, m.unit)}{per} <span className="muted">/ {fmt(b.threshold, m.unit)}{per}</span></span>
                            <span className="mono muted r">{duration(NOW - b.since)}</span>
                            <ChevronRight className="chev" />
                          </button>
                        );
                      })}
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </Card>
      </Section>

      {silent.length > 0 && (
        <Section title="No data">
          <Card flush>
            <div className="rows">
              {silent.map(({ c }) => (
                <button key={c.id} className="row alert-row" onClick={() => open({ kind: 'component', id: c.id })}>
                  <span><Pill level="nodata" /></span>
                  <span className="stack"><b>{c.name}</b><small>{LAYERS[c.layer].name}</small></span>
                  <span className="cell-text muted">Not reporting</span>
                  <span className="mono muted r">18 min</span>
                  <Chev />
                </button>
              ))}
            </div>
          </Card>
        </Section>
      )}
    </>
  );
}
