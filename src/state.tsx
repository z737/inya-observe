import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ALL_ORGS, NOW, HOUR, MIN, windowFor, type Ctx, type Env, type RangeKey } from './data/engine';
import { byId } from './data/catalog';

export type PageId = 'overview' | 'alerts' | 'calls' | 'orgs' | 'services' | 'infra';
export type Theme = 'light' | 'dark';
export type ThemePref = Theme | 'system';

export type Drawer =
  | { kind: 'component'; id: string; metric?: string }
  | { kind: 'org'; id: string }
  | null;

interface State {
  page: PageId; go: (p: PageId) => void;
  /** resolved theme in use */
  theme: Theme;
  themePref: ThemePref; setThemePref: (t: ThemePref) => void;
  /** signed-in email (sample login — no real authentication) */
  user: string | null; signIn: (email: string) => void; signOut: () => void;
  range: RangeKey; setRange: (r: RangeKey) => void;
  custom: { from: number; to: number }; setCustom: (c: { from: number; to: number }) => void;
  orgs: string[]; setOrgs: (o: string[]) => void;
  agent?: string; setAgent: (a?: string) => void;
  env: Env; setEnv: (e: Env) => void;
  ctx: Ctx;
  drawer: Drawer; open: (d: Drawer) => void;
}

const Ctx_ = createContext<State>(null!);
export const useApp = () => useContext(Ctx_);

// ---------------------------------------------------------------- URL ⇄ state
// Everything needed to reproduce a view lives in the hash, so a pasted link opens the same thing:
//   #/services?range=6h&orgs=Org+A,Org+D&env=staging&c=llm&m=ttft
interface View { page: PageId; range: RangeKey; custom: { from: number; to: number }; orgs: string[]; agent?: string; env: Env; drawer: Drawer }
const PAGES: PageId[] = ['overview', 'alerts', 'calls', 'orgs', 'services', 'infra'];
/** retired pages: Campaigns moved into Calls, Cross-service removed */
const MOVED: Record<string, PageId> = { campaigns: 'calls', platform: 'overview' };
const RANGE_KEYS: RangeKey[] = ['1h', '6h', '24h', '7d', '30d', 'custom'];
const ENVS: Env[] = ['production', 'staging', 'development'];

function parseUrl(): View {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const q = new URLSearchParams(query);
  const page = PAGES.includes(path as PageId) ? (path as PageId) : MOVED[path] ?? 'overview';
  const range = RANGE_KEYS.includes(q.get('range') as RangeKey) ? (q.get('range') as RangeKey) : '24h';
  const from = Number(q.get('from')) * MIN, to = Number(q.get('to')) * MIN;
  // custom ranges are limited to the last 30 days
  const custom = from && to && to > from ? { from: Math.max(from, NOW - 30 * 24 * HOUR), to: Math.min(to, NOW) } : { from: NOW - 3 * HOUR, to: NOW };
  const picked = (q.get('orgs') ?? '').split(',').filter((o) => ALL_ORGS.includes(o));
  const env = ENVS.includes(q.get('env') as Env) ? (q.get('env') as Env) : 'production';
  const c = q.get('c'), org = q.get('org');
  const drawer: Drawer = c && byId[c] ? { kind: 'component', id: c, metric: byId[c].metrics.some((m) => m.id === q.get('m')) ? q.get('m')! : undefined }
    : org && ALL_ORGS.includes(org) ? { kind: 'org', id: org } : null;
  const orgs = picked.length ? picked : ALL_ORGS;
  const ag = q.get('agent');
  // an agent only makes sense inside the single organisation that owns it
  const agent = ag && orgs.length === 1 && ag.startsWith(orgs[0] + '/') ? ag : undefined;
  return { page, range, custom, orgs, agent, env, drawer };
}

function toUrl(v: View): string {
  const q = new URLSearchParams();
  if (v.range !== '24h') q.set('range', v.range);
  if (v.range === 'custom') { q.set('from', String(Math.round(v.custom.from / MIN))); q.set('to', String(Math.round(v.custom.to / MIN))); }
  if (v.orgs.length !== ALL_ORGS.length) q.set('orgs', v.orgs.join(','));
  if (v.agent) q.set('agent', v.agent);
  if (v.env !== 'production') q.set('env', v.env);
  if (v.drawer?.kind === 'component') { q.set('c', v.drawer.id); if (v.drawer.metric) q.set('m', v.drawer.metric); }
  if (v.drawer?.kind === 'org') q.set('org', v.drawer.id);
  const s = q.toString().replace(/%2C/g, ',');
  return '#/' + v.page + (s ? '?' + s : '');
}

const stored = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };

export function AppProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>(parseUrl);
  const [themePref, setPref] = useState<ThemePref>(() => stored<ThemePref>('obs.theme', 'system'));
  const mq = useMemo(() => matchMedia('(prefers-color-scheme: dark)'), []);
  const [sysDark, setSysDark] = useState(mq.matches);
  useEffect(() => {
    const on = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [mq]);
  const theme: Theme = themePref === 'system' ? (sysDark ? 'dark' : 'light') : themePref;
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  // Only the email is kept, never the password.
  const [user, setUser] = useState<string | null>(() => stored<string | null>('obs.user', null));
  /** whether the next URL write should add a history entry (navigation) or replace it (filter tweaks) */
  const push = useRef(false);

  // Back / Forward / pasted links
  useEffect(() => {
    const on = () => setView(parseUrl());
    addEventListener('popstate', on);
    addEventListener('hashchange', on);
    return () => { removeEventListener('popstate', on); removeEventListener('hashchange', on); };
  }, []);

  // state → URL
  useEffect(() => {
    const url = toUrl(view);
    if (url === location.hash) return;
    const st = { drawer: !!view.drawer };
    if (push.current) history.pushState(st, '', url); else history.replaceState(st, '', url);
    push.current = false;
  }, [view]);

  const ctx = useMemo<Ctx>(() => ({ ...windowFor(view.range, view.custom), orgs: view.orgs, agent: view.agent, env: view.env }), [view.range, view.custom, view.orgs, view.agent, view.env]);
  const set = (patch: Partial<View>) => setView((v) => ({ ...v, ...patch }));

  const value: State = {
    page: view.page,
    go: (p) => { push.current = true; set({ page: p, drawer: null }); window.scrollTo(0, 0); },
    user,
    signIn: (email) => { localStorage.setItem('obs.user', JSON.stringify(email)); setUser(email); },
    signOut: () => { localStorage.removeItem('obs.user'); setUser(null); },
    theme, themePref,
    setThemePref: (t) => { localStorage.setItem('obs.theme', JSON.stringify(t)); setPref(t); },
    range: view.range, setRange: (range) => set({ range }),
    custom: view.custom, setCustom: (custom) => set({ custom }),
    orgs: view.orgs, setOrgs: (orgs) => set({ orgs, agent: undefined }),
    agent: view.agent, setAgent: (agent) => set({ agent }),
    env: view.env, setEnv: (env) => set({ env }),
    ctx,
    drawer: view.drawer,
    open: (d) => {
      if (!d) {
        // A drawer opened from the page added a history entry — step back so Back doesn't reopen it.
        if (history.state?.drawer) history.back(); else set({ drawer: null });
        return;
      }
      const cur = view.drawer;
      push.current = !cur; // switching drawers replaces, so Back always returns to the page
      set({ drawer: d });
    },
  };
  return <Ctx_.Provider value={value}>{children}</Ctx_.Provider>;
}
