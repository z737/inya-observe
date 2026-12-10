import { useMemo, useState } from 'react';
import { ArrowDown, ChevronRight } from 'lucide-react';
import { useApp } from '../state';
import { orgStats } from '../data/engine';
import { fmt } from '../lib/format';
import { Card, Delta } from '../components/ui';

type Key = 'total' | 'connected' | 'connRate' | 'failed' | 'avgDur' | 'latency' | 'tokens';
const COLS: { key: Key; label: string }[] = [
  { key: 'total', label: 'Total calls' }, { key: 'connected', label: 'Connected' }, { key: 'connRate', label: 'Connection rate' },
  { key: 'failed', label: 'Failed' }, { key: 'avgDur', label: 'Avg duration' }, { key: 'latency', label: 'Avg response' }, { key: 'tokens', label: 'LLM tokens' },
];

export function Orgs() {
  const { ctx, orgs, open } = useApp();
  const [sort, setSort] = useState<Key>('total');
  const rows = useMemo(() => orgs.map((id) => orgStats(id, ctx)).sort((a, b) => b[sort] - a[sort]), [orgs, ctx, sort]);

  return (
    <Card title="All organisations" flush>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Organisation</th>
              {COLS.map((c) => (
                <th key={c.key} aria-sort={sort === c.key ? 'descending' : undefined}>
                  <button aria-pressed={sort === c.key} onClick={() => setSort(c.key)}>{c.label}{sort === c.key && <ArrowDown aria-hidden />}</button>
                </th>
              ))}
              <th aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.org.id} onClick={() => open({ kind: 'org', id: r.org.id })} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open({ kind: 'org', id: r.org.id })}>
                <td><span className="nm">{r.org.id}</span><span className="badge">{r.org.vertical}</span></td>
                <td>{fmt(r.total, 'count')} <Delta pct={(r.total - r.totalPrev) / r.totalPrev * 100} good="up" /></td>
                <td>{fmt(r.connected, 'count')}</td>
                <td>{r.connRate.toFixed(1)}%</td>
                <td>{fmt(r.failed, 'count')}</td>
                <td>{fmt(r.avgDur, 'sec')}</td>
                <td>{fmt(r.latency, 'ms')}</td>
                <td>{fmt(r.tokens, 'tokens')}</td>
                <td className="go"><ChevronRight aria-hidden /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
