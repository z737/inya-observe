import { ChevronRight, CircleDashed, Bell } from 'lucide-react';
import { useApp } from '../state';
import { COMPONENTS, LAYERS, type Layer } from '../data/catalog';
import { NOW, platformHealth, type Level } from '../data/engine';
import { duration } from '../lib/format';
import { Card, Chev, Pill, Section, StatusIcon } from '../components/ui';
import { breachText } from '../components/metric';
import { HealthTimeline } from '../components/health';

const ALL = COMPONENTS.map((c) => c.id);

const MAP_COLS: { name: string; layers: Layer[] }[] = [
  { name: 'Infrastructure', layers: ['infra'] }, { name: 'Fast Orch', layers: ['fastorch'] }, { name: 'App Orch', layers: ['apporch'] },
  { name: 'Backend', layers: ['backend'] }, { name: 'Product', layers: ['calls', 'campaigns'] },
];

export function Overview() {
  const { env, open, go } = useApp();
  const ph = platformHealth(env);
  const attention = ph.rows.filter((r) => r.h.level !== 'ok').sort((a, b) => rank(b.h.level) - rank(a.h.level));

  const stats: { label: string; v: number; level: Level; alert?: boolean }[] = [
    { label: 'Healthy', v: ph.healthy, level: 'ok' },
    { label: 'Degraded', v: ph.degraded, level: 'warn' },
    { label: 'Critical', v: ph.critical, level: 'crit' },
    { label: 'No data', v: ph.noData, level: 'nodata' },
    { label: 'Critical alerts', v: ph.critAlerts, level: 'crit', alert: true },
    { label: 'Warning alerts', v: ph.warnAlerts, level: 'warn', alert: true },
  ];

  return (
    <>
      <div className="stat-row">
        {stats.map((s) => {
          const inner = (
            <>
              <span className="lbl">{s.alert ? <Bell aria-hidden /> : s.level === 'nodata' ? <CircleDashed aria-hidden /> : <StatusIcon level={s.level} />}{s.label}{s.alert && <ChevronRight className="go" aria-hidden />}</span>
              <b>{s.v}</b>
            </>
          );
          return s.alert
            ? <button key={s.label} className={`stat ${s.v ? s.level : ''}`} onClick={() => go('alerts')}>{inner}</button>
            : <div key={s.label} className={`stat ${s.v ? s.level : ''}`}>{inner}</div>;
        })}
      </div>

      <HealthTimeline rows={[{ id: 'platform', label: 'Platform', cids: ALL }]} />

      {attention.length > 0 && (
        <Section title="Needs attention" action={<button className="link" onClick={() => go('alerts')}>All alerts <ChevronRight /></button>}>
          <Card flush>
            <div className="rows">
              {attention.map(({ c, h }) => (
                <button key={c.id} className="row attn" onClick={() => open({ kind: 'component', id: c.id })}>
                  <span><Pill level={h.level} /></span>
                  <span className="stack"><b>{c.name}</b><small>{LAYERS[c.layer].name}</small></span>
                  <span className="cell-text">{h.breaches[0] ? breachText(h.breaches[0]) : 'Not reporting'}{h.breaches.length > 1 && <span className="muted"> +{h.breaches.length - 1}</span>}</span>
                  <span className="mono muted r">{h.breaches[0] ? duration(NOW - Math.min(...h.breaches.map((b) => b.since))) : '18 min'}</span>
                  <Chev />
                </button>
              ))}
            </div>
          </Card>
        </Section>
      )}

      <Section title="Services">
        <Card>
          <div className="map">
            {MAP_COLS.map((col) => (
              <div className="map-col" key={col.name}>
                <h4 className="mono">{col.name}</h4>
                {COMPONENTS.filter((c) => col.layers.includes(c.layer)).map((c) => {
                  const h = ph.rows.find((r) => r.c.id === c.id)!.h;
                  const lv = h.level;
                  const since = h.breaches.length ? duration(NOW - Math.min(...h.breaches.map((b) => b.since))) : '';
                  return (
                    <button key={c.id} className={`chip ${lv}`} onClick={() => open({ kind: 'component', id: c.id })}>
                      <span className={`ico ${lv}`}><StatusIcon level={lv} /></span>
                      <span className="nm" title={c.name}>{c.name}</span>
                      <span className="sr-only">{lv === 'ok' ? '' : lv === 'nodata' ? ' — no data' : lv === 'crit' ? ' — critical for' : ' — degraded for'}</span>
                      {since && <span className="since" title={`Since ${since} ago`}>{since}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </Card>
      </Section>
    </>
  );
}

const rank = (l: Level) => ({ crit: 3, warn: 2, nodata: 1, ok: 0 }[l]);
