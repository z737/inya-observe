/**
 * Deterministic sample-data engine. Same inputs → same numbers, so the prototype is stable across reloads.
 * Replace `bucketValue` with real queries (Prometheus / ClickHouse / etc.) when wiring to production.
 */
import { COMPONENTS, INCIDENTS, ORGS, byId, metricOf, type ComponentDef, type MetricDef, PROVIDERS } from './catalog';

export const MIN = 60000, HOUR = 3600000, DAY = 86400000;
/** Fixed demo clock: 9 Dec 2026, 15:30 IST. */
export const NOW = Date.UTC(2026, 11, 9, 10, 0);

export type RangeKey = '1h' | '6h' | '24h' | '7d' | '30d' | 'custom';
export type Env = 'production' | 'staging' | 'development';
/** `agent` narrows a single selected organisation to one of its agents. */
export interface Ctx { from: number; to: number; step: number; orgs: string[]; env: Env; agent?: string }
export type Level = 'ok' | 'warn' | 'crit' | 'nodata';

export const RANGES: { key: RangeKey; label: string; ms: number; step: number; gran: string }[] = [
  { key: '1h', label: '1h', ms: HOUR, step: MIN, gran: 'per minute' },
  { key: '6h', label: '6h', ms: 6 * HOUR, step: 5 * MIN, gran: 'per 5 min' },
  { key: '24h', label: '24h', ms: DAY, step: 15 * MIN, gran: 'per 15 min' },
  { key: '7d', label: '7d', ms: 7 * DAY, step: 2 * HOUR, gran: 'per 2 h' },
  { key: '30d', label: '30d', ms: 30 * DAY, step: 12 * HOUR, gran: 'per 12 h' },
];
const STEPS = [MIN, 5 * MIN, 15 * MIN, HOUR, 2 * HOUR, 6 * HOUR, 12 * HOUR, DAY];

export function windowFor(key: RangeKey, custom?: { from: number; to: number }) {
  if (key === 'custom' && custom && custom.to > custom.from) {
    const span = custom.to - custom.from;
    const step = STEPS.find((s) => span / s <= 120) ?? DAY;
    return { from: custom.from, to: custom.to, step };
  }
  const r = RANGES.find((x) => x.key === key) ?? RANGES[2];
  return { from: NOW - r.ms, to: NOW, step: r.step };
}

export function granLabel(step: number) {
  if (step < HOUR) return `per ${step / MIN} min`.replace('per 1 min', 'per minute');
  if (step < DAY) return `per ${step / HOUR} h`;
  return 'per day';
}

// ---------- noise + traffic shape
function hash(a: number, b: number, c: number) {
  let x = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
const sh = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h, 31) + s.charCodeAt(i) | 0; return h; };
/** Calls per hour of day (IST), peak = 1. */
const PROFILE = [2, 1, 1, 1, 1, 2, 4, 8, 20, 62, 88, 96, 92, 80, 84, 94, 90, 82, 70, 52, 30, 12, 6, 3].map((x) => x / 96);
function traffic(t: number) {
  const ist = new Date(t + 5.5 * HOUR);
  const h = ist.getUTCHours(), m = ist.getUTCMinutes(), dow = ist.getUTCDay();
  const a = PROFILE[h], b = PROFILE[(h + 1) % 24];
  return (a + (b - a) * m / 60) * (dow === 0 ? 0.35 : dow === 6 ? 0.7 : 1);
}
const MEAN_TRAFFIC = 0.55;

const ENV_SCALE: Record<Env, number> = { production: 1, staging: 0.04, development: 0.01 };
export const ALL_ORGS = ORGS.map((o) => o.id);
export const orgShare = (orgs: string[]) => ORGS.filter((o) => orgs.includes(o.id)).reduce((a, o) => a + o.share, 0);
/** Share of platform traffic in scope: one agent (only when its org is the single org selected), else the orgs. */
export const scopeShare = (ctx: Pick<Ctx, 'orgs' | 'agent'>) => {
  const a = ctx.agent && ctx.orgs.length === 1 ? agentById(ctx.agent) : undefined;
  return a && a.org === ctx.orgs[0] ? a.w : orgShare(ctx.orgs);
};
export const isAllOrgs = (orgs: string[]) => orgs.length === ORGS.length;

function incidentAt(cid: string, mid: string, t0: number, t1: number, env: Env) {
  let mult = 1, add = 0;
  if (env !== 'production') return { mult, add };
  for (const inc of INCIDENTS) {
    const a = NOW + inc.from, b = NOW + inc.to;
    const ov = Math.max(0, Math.min(b, t1) - Math.max(a, t0)) / (t1 - t0);
    if (!ov) continue;
    for (const e of inc.effects) if (e.c === cid && e.m === mid) {
      if (e.mult) mult *= 1 + (e.mult - 1) * ov;
      if (e.add) add += e.add * ov;
    }
  }
  return { mult, add };
}

/** Value of one bucket [t, t+step). Flows are totals for the bucket; levels are averages. */
export function bucketValue(c: ComponentDef, m: MetricDef, t: number, step: number, ctx: Pick<Ctx, 'orgs' | 'env' | 'agent'>) {
  const mid = t + step / 2;
  const ld = m.load ?? (m.kind === 'flow' ? 1 : 0.3);
  const shape = 1 - ld + ld * (traffic(mid) / MEAN_TRAFFIC);
  const vol = m.vol ?? 0.08;
  const n = 1 + vol * 2 * (hash(Math.floor(t / MIN), sh(c.id + (m.pair ?? m.id)), step / MIN) - 0.5);
  const { mult, add } = incidentAt(c.id, m.id, t, t + step, ctx.env);
  const scaled = m.org && (m.kind === 'flow' || m.unit === 'num') ? scopeShare(ctx) : 1;
  const envS = m.kind === 'flow' || (m.unit === 'num' && ld > 0.5) ? ENV_SCALE[ctx.env] : 1;
  let v: number;
  if (m.unit === 'pct' && m.good === 'up' && m.base > 90) {
    // availability-style metrics: noise eats into the remaining headroom instead of scaling the value
    const head = (100 - m.base) * (1 + (n - 1) * 30) * mult;
    v = 100 - Math.max(0, head);
  } else {
    v = m.base * shape * n * mult;
  }
  v = v * scaled * envS + add;
  if (m.kind === 'flow') v *= step / MIN;
  if (m.unit === 'pct') v = Math.min(100, Math.max(0, v));
  return Math.max(0, v);
}

export interface Point { t: number; v: number; prev: number }
export function series(cid: string, mid: string, ctx: Ctx): Point[] {
  const c = byId[cid], m = metricOf(cid, mid);
  const span = ctx.to - ctx.from;
  const start = Math.floor(ctx.from / ctx.step) * ctx.step;
  const out: Point[] = [];
  for (let t = start; t < ctx.to; t += ctx.step) {
    out.push({ t, v: bucketValue(c, m, t, ctx.step, ctx), prev: bucketValue(c, m, t - span, ctx.step, ctx) });
  }
  return out;
}

export interface Summary { value: number; prev: number; deltaPct: number }
export function summarise(m: MetricDef, pts: Point[]): Summary {
  const agg = (k: 'v' | 'prev') => {
    if (m.latest) return pts.length ? pts[pts.length - 1][k] : 0;
    const s = pts.reduce((a, p) => a + p[k], 0);
    return m.kind === 'flow' ? s : s / (pts.length || 1);
  };
  const value = agg('v'), prev = agg('prev');
  return { value, prev, deltaPct: prev ? (value - prev) / Math.abs(prev) * 100 : 0 };
}
export const summary = (cid: string, mid: string, ctx: Ctx) => summarise(metricOf(cid, mid), series(cid, mid, ctx));

// ---------- health (always "right now": last 5 minutes, platform-wide — independent of filters)
export function levelOf(m: MetricDef, v: number): Level {
  if (m.warn == null || m.crit == null) return 'ok';
  if (m.good === 'up') return v <= m.crit ? 'crit' : v <= m.warn ? 'warn' : 'ok';
  return v >= m.crit ? 'crit' : v >= m.warn ? 'warn' : 'ok';
}
/** comparable value: per-minute for flows, raw for levels */
function nowValue(c: ComponentDef, m: MetricDef, env: Env, at = NOW) {
  const v = bucketValue(c, m, at - 5 * MIN, 5 * MIN, { orgs: ALL_ORGS, env });
  return m.kind === 'flow' ? v / 5 : v;
}

export interface Breach { cid: string; mid: string; level: 'warn' | 'crit'; value: number; threshold: number; since: number }
export interface Health { level: Level; breaches: Breach[] }

const healthCache = new Map<string, Health>();
export function health(cid: string, env: Env): Health {
  const k = cid + env;
  const hit = healthCache.get(k);
  if (hit) return hit;
  const c = byId[cid];
  let res: Health;
  if (c.noData && env === 'production') res = { level: 'nodata', breaches: [] };
  else {
    const breaches: Breach[] = [];
    for (const m of c.metrics) {
      const v = nowValue(c, m, env);
      const lv = levelOf(m, v);
      if (lv === 'ok' || lv === 'nodata') continue;
      let since = NOW - 5 * MIN;
      for (let t = NOW - 5 * MIN; t > NOW - DAY; t -= 5 * MIN) {
        if (levelOf(m, nowValue(c, m, env, t)) === 'ok') break;
        since = t - 5 * MIN;
      }
      breaches.push({ cid, mid: m.id, level: lv, value: v, threshold: lv === 'crit' ? m.crit! : m.warn!, since });
    }
    breaches.sort((a, b) => (a.level === b.level ? a.since - b.since : a.level === 'crit' ? -1 : 1));
    res = { level: breaches.some((b) => b.level === 'crit') ? 'crit' : breaches.length ? 'warn' : 'ok', breaches };
  }
  healthCache.set(k, res);
  return res;
}

export function platformHealth(env: Env) {
  const comps = COMPONENTS;
  const rows = comps.map((c) => ({ c, h: health(c.id, env) }));
  const count = (l: Level) => rows.filter((r) => r.h.level === l).length;
  const breaches = rows.flatMap((r) => r.h.breaches);
  const overall: Level = count('crit') ? 'crit' : count('warn') ? 'warn' : 'ok';
  return {
    rows, overall,
    healthy: count('ok'), degraded: count('warn'), critical: count('crit'), noData: count('nodata'),
    critAlerts: breaches.filter((b) => b.level === 'crit').length,
    warnAlerts: breaches.filter((b) => b.level === 'warn').length,
    breaches,
  };
}

/**
 * Worst status in each of `buckets` equal slices of the window. Each slice is sampled in
 * sub-intervals (≥ 5 min) so a 40-minute incident still shows on a 30-day bar.
 */
const histCache = new Map<string, Level[]>();
export function healthHistory(cid: string, ctx: Pick<Ctx, 'from' | 'to' | 'env'>, buckets = 36): Level[] {
  const key = `${cid}|${ctx.env}|${ctx.from}|${ctx.to}|${buckets}`;
  const hit = histCache.get(key);
  if (hit) return hit;
  const c = byId[cid];
  const span = (ctx.to - ctx.from) / buckets;
  const sub = Math.max(5 * MIN, span / 12);
  const out: Level[] = [];
  for (let i = 0; i < buckets; i++) {
    const t0 = ctx.from + i * span, t1 = t0 + span;
    if (c.noData && ctx.env === 'production' && t1 > NOW - 18 * MIN) { out.push('nodata'); continue; }
    let lv: Level = 'ok';
    outer: for (let t = t0; t < t1; t += sub) {
      for (const m of c.metrics) {
        if (m.warn == null) continue;
        const v = bucketValue(c, m, t, sub, { orgs: ALL_ORGS, env: ctx.env });
        const x = levelOf(m, m.kind === 'flow' ? v / (sub / MIN) : v);
        if (x === 'crit') { lv = 'crit'; break outer; }
        if (x === 'warn') lv = 'warn';
      }
    }
    out.push(lv);
  }
  histCache.set(key, out);
  return out;
}

/** Combine several components: worst wins; "no data" only when nothing reported. */
const AGG: Record<Level, number> = { crit: 3, warn: 2, ok: 1, nodata: 0 };
export const worstOf = (ls: Level[]): Level => ls.reduce<Level>((a, b) => (AGG[b] > AGG[a] ? b : a), 'nodata');

// ---------- organisations
export function orgStats(orgId: string, ctx: Ctx) {
  const o = ORGS.find((x) => x.id === orgId)!;
  const all = { ...ctx, orgs: ALL_ORGS };
  const s = (mid: string) => summary('calls', mid, all);
  const k = o.share * (0.92 + 0.16 * hash(sh(orgId), Math.floor(ctx.from / HOUR), 1));
  const total = s('total').value * k, totalPrev = s('total').prev * k;
  const connRate = o.connect * 100;
  const connected = total * o.connect;
  const failed = s('failed').value * k * o.fail;
  const lat = s('initLat').value * o.lat;
  const tokens = (summary('llm', 'inTok', all).value + summary('llm', 'outTok', all).value) * k;
  const failures = (['asrFail', 'ttsFail', 'llmFail', 'bargeFail', 'abrupt', 'blank', 'turnFail', 'langFail'] as const)
    .map((mid) => ({ id: mid, label: metricOf('calls', mid).label, v: s(mid).value * k * o.fail * (0.7 + 0.6 * hash(sh(orgId + mid), 3, 3)) }))
    .sort((a, b) => b.v - a.v);
  const split = (names: string[], salt: number) => {
    const w = names.map((n, i) => 0.5 + hash(sh(n), salt, i));
    const sum = w.reduce((a, b) => a + b, 0);
    return names.map((n, i) => ({ label: n, v: total * w[i] / sum })).sort((a, b) => b.v - a.v);
  };
  const lv: Level = connRate < 50 || failed / Math.max(total, 1) > 0.02 || lat > 1200 ? 'warn' : 'ok';
  return {
    org: o, total, totalPrev, attempted: total * 0.94, connected, failed, connRate,
    active: Math.round(summary('calls', 'active', { ...all, from: NOW - 5 * MIN, step: 5 * MIN }).value * k),
    avgDur: o.aht, totalMin: connected * o.aht / 60, latency: lat, tokens, failures,
    byCampaign: split(o.campaigns, 2), level: lv,
  };
}

// ---------- agent fleet (sample: ~2,200 deployed agents across the organisations)
const LANGS = ['Hindi', 'English', 'Tamil', 'Telugu', 'Kannada', 'Marathi', 'Bengali', 'Gujarati', 'Malayalam', 'Punjabi'];
export const FLEET_SIZE = 2184;
interface FleetAgent { id: string; name: string; org: string; w: number; act: number; lat: number; err: number }
let fleet: FleetAgent[] | null = null;
/** Deterministic fleet. Weights are heavy-tailed, so a few agents carry most of the traffic (as in production). */
function getFleet(): FleetAgent[] {
  if (fleet) return fleet;
  const out: FleetAgent[] = [];
  ORGS.forEach((o) => {
    const n = Math.round(FLEET_SIZE * o.share);
    const raw = Array.from({ length: n }, (_, i) => {
      const tpl = o.agents[i % o.agents.length].replace(/ agent$/, '');
      const lang = LANGS[Math.floor(i / o.agents.length) % LANGS.length];
      const v = Math.floor(i / (o.agents.length * LANGS.length)) + 1;
      const name = `${tpl} · ${lang}${v > 1 ? ' ' + String(v).padStart(2, '0') : ''}`;
      const r = hash(sh(o.id + name), 11, i);
      return { id: o.id + '/' + name, name, org: o.id, w: 1 / Math.pow(1 + i * (0.6 + r), 1.15), act: hash(sh(name), 12, i), lat: 0.85 + 0.35 * hash(sh(name), 13, i), err: 0.4 + 1.4 * hash(sh(name), 14, i) };
    });
    const sum = raw.reduce((a, x) => a + x.w, 0);
    raw.forEach((x) => out.push({ ...x, w: (x.w / sum) * o.share }));
  });
  fleet = out;
  return out;
}

/** Agents of one organisation, busiest first. */
export const agentsOf = (org: string) => getFleet().filter((a) => a.org === org).sort((x, y) => y.w - x.w).map((a) => ({ id: a.id, name: a.name }));
const agentById = (id: string) => getFleet().find((a) => a.id === id);

export interface AgentRow { id: string; agent: string; org: string; calls: number; prevCalls: number; connRate: number; failed: number; latency: number; active: number; share: number; errMult: number; latMult: number }
const agentCache = new Map<string, { rows: AgentRow[]; total: number; activeAgents: number }>();
/** Every agent in the selected organisations, busiest first. */
export function agentStats(ctx: Ctx) {
  const key = [ctx.from, ctx.to, ctx.step, ctx.env, ctx.orgs.join(), ctx.agent].join('|');
  const hit = agentCache.get(key);
  if (hit) return hit;
  const all = { ...ctx, orgs: ALL_ORGS };
  const total = summary('calls', 'total', all).value, prev = summary('calls', 'total', all).prev;
  const failed = summary('calls', 'failed', all).value, lat = summary('calls', 'initLat', all).value;
  const activeNow = summary('calls', 'active', { ...all, from: NOW - 5 * MIN, step: 5 * MIN }).value;
  const orgs = Object.fromEntries(ORGS.map((o) => [o.id, o]));
  const rows = getFleet().filter((a) => ctx.orgs.includes(a.org) && (!ctx.agent || ctx.orgs.length !== 1 || a.id === ctx.agent)).map((a) => {
    const o = orgs[a.org];
    // live calls: busy agents hold several, the long tail is mostly idle right now
    const live = activeNow * a.w * 1.6 * (0.4 + 1.2 * a.act);
    return {
      id: a.id, agent: a.name, org: a.org, share: a.w,
      calls: total * a.w, prevCalls: prev * a.w * (0.9 + 0.2 * a.act),
      connRate: Math.min(99, o.connect * 100 * (0.94 + 0.12 * a.act)),
      failed: failed * a.w * o.fail * a.err, latency: lat * o.lat * a.lat,
      active: live >= 0.5 ? Math.round(live) : 0,
      errMult: o.fail * a.err, latMult: o.lat * a.lat,
    };
  }).sort((x, y) => y.calls - x.calls);
  const res = { rows, total: rows.length, activeAgents: rows.filter((r) => r.active > 0).length };
  agentCache.set(key, res);
  return res;
}

/** Per-agent use of one service (ASR / TTS / LLM), top consumers first. */
export function agentServiceStats(cid: string, ctx: Ctx) {
  const { rows, total } = agentStats(ctx);
  const all = { ...ctx, orgs: ALL_ORGS };
  const vol = summary(cid, 'total', all).value, failed = summary(cid, 'failed', all).value;
  const lat = summary(cid, cid === 'llm' ? 'ttft' : 'p95', all).value;
  const tok = cid === 'llm' ? summary('llm', 'inTok', all).value + summary('llm', 'outTok', all).value : 0;
  const out = rows.map((r) => {
    const req = vol * r.share, f = failed * r.share * r.errMult;
    return { id: r.id, agent: r.agent, org: r.org, requests: req, tokens: tok * r.share, failed: f, errRate: req ? (f / req) * 100 : 0, latency: lat * r.latMult };
  });
  return { rows: out, total };
}

// ---------- providers and models behind ASR, TTS and LLM
export interface ModelRow { provider: string; model: string; requests: number; failed: number; errRate: number; latency: number; fallbacks: number }
export function modelStats(cid: string, ctx: Ctx): { rows: ModelRow[]; latLabel: string } | null {
  const defs = PROVIDERS[cid];
  if (!defs) return null;
  const latMid = cid === 'llm' ? 'ttft' : 'p95';
  const total = summary(cid, 'total', ctx).value, failed = summary(cid, 'failed', ctx).value;
  const lat = summary(cid, latMid, ctx).value, fb = summary(cid, 'fallback', ctx).value;
  const errW = defs.reduce((a, d) => a + d.share * d.err, 0), latW = defs.reduce((a, d) => a + d.share * d.lat, 0);
  const rows = defs.map((d) => {
    const requests = total * d.share, f = failed * d.share * d.err / errW;
    return { provider: d.provider, model: d.model, requests, failed: f, errRate: requests ? f / requests * 100 : 0, latency: lat * d.lat / latW, fallbacks: fb * d.share * d.err / errW };
  });
  return { rows, latLabel: cid === 'llm' ? 'Time to first token' : 'P95 latency' };
}
