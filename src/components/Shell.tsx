import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  LayoutDashboard, Bell, PhoneCall, Building2, Workflow, Database, ChevronDown, Moon, Sun, LogOut,
  PanelLeft, ChevronsUpDown, Calendar, Check, Search,
} from 'lucide-react';
import { useApp, type PageId } from '../state';
import { COMPONENTS, ORGS } from '../data/catalog';
import { ALL_ORGS, NOW, RANGES, agentsOf, health, platformHealth, type RangeKey } from '../data/engine';
import { GnaniLogo } from './Logo';

export const PAGES: Record<PageId, { label: string; icon: typeof Bell; org: 'yes' | 'partial' | 'no' }> = {
  overview: { label: 'Overview', icon: LayoutDashboard, org: 'partial' },
  alerts: { label: 'Alerts', icon: Bell, org: 'no' },
  calls: { label: 'Calls', icon: PhoneCall, org: 'yes' },
  orgs: { label: 'Organisations', icon: Building2, org: 'yes' },
  services: { label: 'Services', icon: Workflow, org: 'partial' },
  infra: { label: 'Infrastructure', icon: Database, org: 'no' },
};
const ORDER = Object.keys(PAGES) as PageId[];

// ------------------------------------------------------------------ sidebar
export function Sidebar() {
  const { page, go, env, theme, setThemePref, user, signOut } = useApp();
  const ph = platformHealth(env);
  const badge = (id: PageId): ReactNode => {
    const layerSet: Partial<Record<PageId, string[]>> = { services: ['fastorch', 'apporch', 'backend'], infra: ['infra'], calls: ['calls', 'campaigns'] };
    if (id === 'alerts') {
      const n = ph.critAlerts + ph.warnAlerts;
      return n ? <span className={`count ${ph.critAlerts ? 'crit' : 'warn'}`}>{n}</span> : null;
    }
    const layers = layerSet[id];
    if (!layers) return null;
    const hs = COMPONENTS.filter((c) => layers.includes(c.layer)).map((c) => health(c.id, env).level);
    const bad = hs.filter((l) => l === 'crit' || l === 'warn').length;
    return bad ? <span className={`count ${hs.includes('crit') ? 'crit' : 'warn'}`} title={`${bad} need attention`}>{bad}</span> : null;
  };

  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('obs.side') === 'collapsed');
  useEffect(() => {
    document.documentElement.dataset.side = collapsed ? 'collapsed' : 'expanded';
    localStorage.setItem('obs.side', collapsed ? 'collapsed' : 'expanded');
  }, [collapsed]);

  return (
    <aside className="side" aria-label="Navigation">
      <div className="side-head">
        {!collapsed && <GnaniLogo height={24} />}
        <button className="icon-btn" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <PanelLeft aria-hidden />
        </button>
      </div>

      <nav className="nav" aria-label="Pages">
        {ORDER.map((id) => {
          const P = PAGES[id];
          return (
            <button key={id} className="nav-item" aria-current={page === id ? 'page' : undefined} onClick={() => go(id)} title={collapsed ? P.label : undefined}>
              <P.icon aria-hidden /><span className="nav-label">{P.label}</span>{badge(id)}
            </button>
          );
        })}
      </nav>

      <div className="side-foot">
        <div className="seg theme-seg" role="radiogroup" aria-label="Theme">
          {([['light', 'Light', Sun], ['dark', 'Dark', Moon]] as const).map(([v, l, I]) => (
            <button key={v} role="radio" aria-checked={theme === v} onClick={() => setThemePref(v)} title={l}><I aria-hidden /><span className="nav-label">{l}</span></button>
          ))}
        </div>
        {user && <UserMenu email={user} onSignOut={signOut} />}
      </div>
    </aside>
  );
}

function UserMenu({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  const [local, domain = ''] = email.split('@');
  const name = local.split(/[._-]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  return (
    <div className="pop-wrap user-wrap" ref={ref}>
      <button className="user-row" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} title={email}>
        <span className="avatar" aria-hidden>{name[0]}</span>
        <span className="user-text nav-label"><b>{name}</b><small>{domain}</small></span>
        <ChevronsUpDown className="nav-label" aria-hidden />
      </button>
      {open && (
        <div className="pop user-pop" role="menu">
          <p className="note">{email}</p>
          <button className="opt" role="menuitem" onClick={onSignOut}><LogOut aria-hidden />Sign out</button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ filters
function useOutside(ref: React.RefObject<HTMLElement | null>, on: () => void) {
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) on(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [ref, on]);
}

function OrgFilter({ applies }: { applies: 'yes' | 'partial' | 'no' }) {
  const { orgs, setOrgs } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => { setOpen(false); setQ(''); });
  const all = orgs.length === ALL_ORGS.length;
  const term = q.trim().toLowerCase();
  const hits = ORGS.filter((o) => !term || o.id.toLowerCase().includes(term) || o.vertical.toLowerCase().includes(term));
  const label = all ? 'All organisations' : orgs.length === 1 ? orgs[0] : `${orgs.length} organisations`;
  const toggle = (id: string) => {
    // From "all", picking one org means "just this one" — the common intent.
    const next = all ? [id] : orgs.includes(id) ? orgs.filter((o) => o !== id) : [...orgs, id];
    setOrgs(next.length ? ALL_ORGS.filter((o) => next.includes(o)) : orgs);
  };
  if (applies === 'no') {
    return <button className="btn" disabled title="Shared — not filtered by organisation">All organisations</button>;
  }
  return (
    <div className="pop-wrap" ref={ref}>
      <button className="btn" aria-expanded={open} aria-haspopup="true" onClick={() => { setOpen(!open); setQ(''); }}>
        {label}<ChevronDown aria-hidden />
      </button>
      {open && (
        <div className="pop" role="dialog" aria-label="Organisations">
          <label className="pop-search"><Search aria-hidden /><input autoFocus placeholder="Search organisations" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {!term && <><label className="opt"><input type="checkbox" checked={all} onChange={() => setOrgs(ALL_ORGS)} />All organisations</label><hr /></>}
          {!hits.length && <p className="note">No matching organisations</p>}
          {hits.map((o) => (
            <label className="opt" key={o.id}>
              <input type="checkbox" checked={orgs.includes(o.id)} onChange={() => toggle(o.id)} />{o.id}<small>{o.vertical}</small>
            </label>
          ))}
          <hr />
          {applies === 'partial' && <p className="note">Volumes only. Latency and status stay platform-wide.</p>}
        </div>
      )}
    </div>
  );
}

/** Shown once a single organisation is picked: narrows every org-scoped number to one of its agents. */
function AgentFilter() {
  const { orgs, agent, setAgent } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  const list = useMemo(() => (orgs.length === 1 ? agentsOf(orgs[0]) : []), [orgs]);
  if (orgs.length !== 1) return null;
  const hits = q ? list.filter((a) => a.name.toLowerCase().includes(q.toLowerCase())) : list;
  const shown = hits.slice(0, 50);
  const cur = list.find((a) => a.id === agent);
  const pick = (id?: string) => { setAgent(id); setOpen(false); setQ(''); };
  return (
    <div className="pop-wrap" ref={ref}>
      <button className="btn agent-btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <span className="nm">{cur ? cur.name : 'All agents'}</span><ChevronDown aria-hidden />
      </button>
      {open && (
        <div className="pop agent-pop" role="dialog" aria-label="Agents">
          <label className="pop-search"><Search aria-hidden /><input autoFocus placeholder={`Search ${list.length.toLocaleString('en-IN')} agents`} value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {!q && (
            <button className="opt" aria-pressed={!agent} onClick={() => pick(undefined)}>All agents{!agent && <Check aria-hidden />}</button>
          )}
          <div className="pop-list">
            {shown.map((a) => (
              <button key={a.id} className="opt" aria-pressed={a.id === agent} onClick={() => pick(a.id)}>
                <span className="nm">{a.name}</span>{a.id === agent && <Check aria-hidden />}
              </button>
            ))}
            {!hits.length && <p className="note">No matching agents</p>}
          </div>
          {hits.length > shown.length && <p className="note">Busiest {shown.length} of {hits.length.toLocaleString('en-IN')} · type to search</p>}
        </div>
      )}
    </div>
  );
}

const toLocal = (t: number) => new Date(t + 5.5 * 3600000).toISOString().slice(0, 16);
const fromLocal = (s: string) => Date.parse(s + ':00Z') - 5.5 * 3600000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "9 Dec 12:30 – 15:30", or both dates when the range spans days (IST). */
function rangeLabel(from: number, to: number) {
  const a = new Date(from + 5.5 * 3600000), b = new Date(to + 5.5 * 3600000);
  const d = (x: Date) => `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
  const t = (x: Date) => `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')}`;
  return d(a) === d(b) ? `${d(a)} ${t(a)} – ${t(b)}` : `${d(a)} ${t(a)} – ${d(b)} ${t(b)}`;
}

/** custom ranges can reach back 30 days at most */
const EARLIEST = NOW - 30 * 86400000;

const LONG: Record<string, string> = { '1h': 'Last 1 hour', '6h': 'Last 6 hours', '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' };

function TimeFilter() {
  const { range, setRange, custom, setCustom } = useApp();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(custom);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  const label = range === 'custom' ? rangeLabel(custom.from, custom.to) : LONG[range];
  const valid = draft.to > draft.from;
  return (
    <div className="pop-wrap" ref={ref}>
      <button className="btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => { setDraft(custom); setOpen(!open); }}>
        <Calendar aria-hidden />{label}
      </button>
      {open && (
        <div className="pop range-pop" role="dialog" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.key} className="opt" aria-pressed={range === r.key} onClick={() => { setRange(r.key as RangeKey); setOpen(false); }}>
              {LONG[r.key]}{range === r.key && <Check aria-hidden />}
            </button>
          ))}
          <hr />
          <div className="range-custom">
            <label>From (IST)<input className="date-in" type="datetime-local" value={toLocal(draft.from)} min={toLocal(EARLIEST)} max={toLocal(NOW)} onChange={(e) => setDraft({ ...draft, from: Math.max(EARLIEST, fromLocal(e.target.value)) })} /></label>
            <label>To (IST)<input className="date-in" type="datetime-local" value={toLocal(draft.to)} min={toLocal(EARLIEST)} max={toLocal(NOW)} onChange={(e) => setDraft({ ...draft, to: Math.min(NOW, Math.max(EARLIEST, fromLocal(e.target.value))) })} /></label>
            <p className="range-hint">Up to the last 30 days</p>
            <button className="btn btn-primary" disabled={!valid} onClick={() => { setCustom(draft); setRange('custom'); setOpen(false); }}>Apply custom range</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const { page } = useApp();
  const P = PAGES[page];
  return (
    <header className="topbar">
      <h1>{P.label}</h1>
      <span className="fresh" title="Sample data uses a fixed demo clock"><span className="pulse" />{new Date(NOW).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST</span>
      <div className="filters">
        <OrgFilter applies={P.org} />
        {P.org !== 'no' && <AgentFilter />}
        <TimeFilter />
      </div>
    </header>
  );
}

export function OrgScopeNote() {
  const { page, orgs } = useApp();
  if (orgs.length === ALL_ORGS.length || PAGES[page].org !== 'partial') return null;
  return (
    <p className="scope-note">Volumes: {orgs.join(', ')}. Shared metrics are tagged “All orgs”.</p>
  );
}
