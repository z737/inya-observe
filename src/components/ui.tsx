import type { ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, XOctagon, CircleDashed, ChevronRight, Globe, ArrowUp, ArrowDown, Clock, Radio } from 'lucide-react';
import type { Level } from '../data/engine';
import type { Good } from '../data/catalog';
import { useApp } from '../state';
import { isAllOrgs, RANGES } from '../data/engine';

export const LEVEL_TEXT: Record<Level, string> = { ok: 'Healthy', warn: 'Degraded', crit: 'Critical', nodata: 'No data' };
const LEVEL_ICON = { ok: CheckCircle2, warn: AlertTriangle, crit: XOctagon, nodata: CircleDashed };

export function StatusIcon({ level, size = 14 }: { level: Level; size?: number }) {
  const I = LEVEL_ICON[level];
  return <I width={size} height={size} aria-hidden />;
}

export function Pill({ level, children }: { level: Level; children?: ReactNode }) {
  return <span className={`pill ${level}`}><StatusIcon level={level} />{children ?? LEVEL_TEXT[level]}</span>;
}

export function Dot({ level }: { level: Level }) {
  return <span className={`dot ${level}`} role="img" aria-label={LEVEL_TEXT[level]} />;
}

/** ▲/▼ change vs previous period, coloured by whether the direction is good. */
export function Delta({ pct, good }: { pct: number; good: Good }) {
  if (!isFinite(pct) || Math.abs(pct) < 0.5) return <span className="delta flat">No change</span>;
  const up = pct > 0;
  const tone = good === 'none' ? 'flat' : (up === (good === 'up') ? 'good' : 'bad');
  const I = up ? ArrowUp : ArrowDown;
  const v = Math.abs(pct) >= 200 ? (1 + pct / 100).toFixed(1) + '×' : Math.abs(pct).toFixed(1) + '%';
  return <span className={`delta ${tone}`}><I aria-hidden />{v}</span>;
}

export function Card({ title, sub, action, children, className = '', flush }: { title?: ReactNode; sub?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`card ${flush ? 'flush' : ''} ${className}`}>
      {(title || action) && (
        <div className="card-head">
          <div>{title && <h3>{title}</h3>}{sub && <p>{sub}</p>}</div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Section({ title, sub, action, children }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{action}</div>
      {children}
    </section>
  );
}

/** Progressive disclosure: hidden until asked for. */
export function More({ label, hint, children, open, bare }: { label: string; hint?: string; children: ReactNode; open?: boolean; bare?: boolean }) {
  return (
    <details className={`disc ${bare ? 'bare' : ''}`} open={open}>
      <summary><ChevronRight aria-hidden />{label}{hint && <span className="badge">{hint}</span>}</summary>
      <div className="disc-body">{children}</div>
    </details>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Marks a metric that ignores the organisation filter — shown only when the filter is narrowed. */
export function GlobalTag({ force }: { force?: boolean }) {
  const { orgs } = useApp();
  if (!force && isAllOrgs(orgs)) return null;
  return <span className="tag" title="Shared — not filtered by organisation"><Globe aria-hidden />All orgs</span>;
}

export function Chev() { return <ChevronRight className="chev" aria-hidden />; }

/** Says which clock a block of numbers follows: live status, or the selected time range. */
export function Scope({ live }: { live?: boolean }) {
  const { range } = useApp();
  if (live) return <span className="scope live"><Radio aria-hidden />Live</span>;
  const r = RANGES.find((x) => x.key === range);
  return <span className="scope"><Clock aria-hidden />{r ? r.label : 'Custom'}</span>;
}
