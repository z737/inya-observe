import type { Unit } from '../data/catalog';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function num(v: number): string {
  if (!isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a >= 10000) return compact.format(v);
  if (a >= 100) return whole.format(v);
  if (a >= 10) return v.toFixed(0);
  if (a === 0) return '0';
  if (Number.isInteger(v)) return String(v);
  if (a < 0.1) return v.toFixed(2);
  return v.toFixed(1);
}

export function fmt(v: number, unit: Unit): string {
  if (!isFinite(v)) return '–';
  switch (unit) {
    case 'pct':
      return (Math.abs(v) >= 99 && Math.abs(v) < 100 ? v.toFixed(2) : Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(1)) + '%';
    case 'ms':
      return v >= 1000 ? (v / 1000).toFixed(2) + ' s' : v < 10 ? v.toFixed(1) + ' ms' : Math.round(v) + ' ms';
    case 'sec':
      return v >= 60 ? Math.floor(v / 60) + 'm ' + Math.round(v % 60) + 's' : Math.round(v) + ' s';
    case 'tokens':
      return compact.format(v);
    case 'count':
    case 'num':
      return v > 0 && v < 1 ? '<1' : num(Math.round(v));
    default:
      return num(v);
  }
}

/** Axis tick formatter: short and round. */
export function tick(v: number, unit: Unit): string {
  if (unit === 'pct') return Math.round(v * 10) / 10 + '%';
  if (unit === 'ms') return v >= 1000 ? v / 1000 + 's' : Math.round(v) + 'ms';
  if (unit === 'sec') return Math.round(v) + 's';
  return Math.abs(v) >= 1000 ? compact.format(v) : String(Math.round(v * 10) / 10);
}

export function duration(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60);
  if (h < 48) return h + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  return Math.floor(h / 24) + ' d';
}

export function clock(t: number, step: number): string {
  const d = new Date(t);
  const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  if (step >= 12 * 3600000) return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });
  if (step >= 3600000) return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' }) + ' ' + hm;
  return hm;
}
