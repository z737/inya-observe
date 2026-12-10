/**
 * Metric catalogue. Every component and metric in the observability spec is declared here once;
 * pages, drawers, alerts and health roll-ups are all derived from it.
 *
 * All numbers are SAMPLE values for the prototype. Thresholds are placeholders [TO CONFIRM].
 */
export type Unit = 'pct' | 'ms' | 'sec' | 'count' | 'num' | 'tokens';
/** flow = events summed over the period (base is per minute). level = a gauge (summarised by its average). */
export type Kind = 'flow' | 'level';
export type Good = 'up' | 'down' | 'none';

export interface MetricDef {
  id: string;
  label: string;
  unit: Unit;
  kind: Kind;
  base: number;
  good: Good;
  /** thresholds: compared against the latest per-minute rate (flow) or latest level */
  warn?: number;
  crit?: number;
  /** how much the metric follows call traffic (0 = flat, 1 = fully) */
  load?: number;
  vol?: number;
  /** headline metric, shown before disclosure */
  key?: boolean;
  /** compact label for small cards */
  short?: string;
  /** can be attributed to an organisation */
  org?: boolean;
  /** share noise with this metric, so a subset (e.g. dispatched) never exceeds its whole (triggered) */
  pair?: string;
  /** a "right now" gauge: summarise with the latest value, not the period average */
  latest?: boolean;
  hint?: string;
}

export type Layer = 'infra' | 'fastorch' | 'apporch' | 'backend' | 'calls' | 'campaigns';

export interface ComponentDef {
  id: string;
  name: string;
  layer: Layer;
  desc: string;
  metrics: MetricDef[];
  noData?: string;
}

export const LAYERS: Record<Layer, { name: string; desc: string }> = {
  infra: { name: 'Infrastructure', desc: 'Shared data stores and message brokers' },
  fastorch: { name: 'Fast Orch', desc: 'Real-time call path: telephony, speech in, speech out' },
  apporch: { name: 'App Orch', desc: 'Reasoning path: LLM, knowledge, tools' },
  backend: { name: 'Backend', desc: 'Messaging, call status and platform APIs' },
  calls: { name: 'Calls', desc: 'End-to-end call experience' },
  campaigns: { name: 'Campaign Manager', desc: 'Scheduling and dispatch of outbound calls' },
};

type Opts = Partial<Omit<MetricDef, 'id' | 'label' | 'unit' | 'kind' | 'base'>>;
const f = (id: string, label: string, unit: Unit, base: number, o: Opts = {}): MetricDef =>
  ({ id, label, unit, kind: 'flow', base, good: 'none', ...o });
const l = (id: string, label: string, unit: Unit, base: number, o: Opts = {}): MetricDef =>
  ({ id, label, unit, kind: 'level', base, good: 'none', ...o });

// Reusable groups
const util = (mem: number, cpu: number) => [
  l('mem', 'Memory utilisation', 'pct', mem, { short: 'Memory', good: 'down', warn: 80, crit: 90, load: 0.2, vol: 0.03, key: true }),
  l('cpu', 'CPU utilisation', 'pct', cpu, { short: 'CPU', good: 'down', warn: 75, crit: 90, load: 0.6, vol: 0.08, key: true }),
];
const reqTriple = (base: number, failWarn: number, failCrit: number) => [
  f('total', 'Total requests', 'count', base, { load: 1, org: true }),
  f('ok', 'Successful requests', 'count', base * 0.996, { load: 1, org: true, good: 'up', pair: 'total' }),
  f('failed', 'Failed requests', 'count', base * 0.004, { load: 1, org: true, good: 'down', warn: failWarn, crit: failCrit, key: true }),
];

export const COMPONENTS: ComponentDef[] = [
  // ---------------- 2. Infrastructure (global, never org-filtered)
  {
    id: 'redis', name: 'Redis', layer: 'infra', desc: 'Session state and low-latency cache',
    metrics: [
      ...util(62, 38),
      l('conn', 'Active connections', 'num', 1450, { load: 0.6 }),
      f('connFail', 'Connection failures', 'count', 0.2, { good: 'down', warn: 2, crit: 10 }),
      l('latency', 'Command latency', 'ms', 0.9, { good: 'down', warn: 5, crit: 20, load: 0.4, key: true }),
      f('timeouts', 'Timeouts', 'count', 0.05, { good: 'down', warn: 1, crit: 5 }),
      f('evictions', 'Evictions', 'count', 0.5, { good: 'down', warn: 50, crit: 200 }),
    ],
  },
  {
    id: 'mongodb', name: 'MongoDB', layer: 'infra', desc: 'Primary datastore for agents, calls and campaigns',
    metrics: [
      ...util(64, 44),
      l('disk', 'Disk utilisation', 'pct', 63, { good: 'down', warn: 80, crit: 90, load: 0, vol: 0.01 }),
      l('conn', 'Active connections', 'num', 820, { load: 0.6 }),
      l('latency', 'Query latency', 'ms', 14, { good: 'down', warn: 50, crit: 150, load: 0.5, key: true }),
      f('slow', 'Slow queries', 'count', 1.2, { good: 'down', warn: 5, crit: 20, load: 0.5, key: true }),
      f('timeouts', 'Timeouts', 'count', 0.05, { good: 'down', warn: 1, crit: 5 }),
      f('failedOps', 'Failed operations', 'count', 0.1, { good: 'down', warn: 2, crit: 10 }),
    ],
  },
  {
    id: 'nats', name: 'NATS', layer: 'infra', desc: 'Event bus between Fast Orch and App Orch',
    metrics: [
      ...util(41, 29),
      l('conn', 'Active connections', 'num', 310, { load: 0.4 }),
      f('pub', 'Messages published', 'count', 42000, { load: 1 }),
      f('sub', 'Messages consumed', 'count', 41800, { load: 1, pair: 'pub' }),
      l('depth', 'Queue depth', 'num', 120, { good: 'down', warn: 2000, crit: 5000, load: 0.6 }),
      l('lag', 'Consumer lag', 'num', 80, { good: 'down', warn: 1000, crit: 3000, load: 0.6, key: true, hint: 'Messages waiting behind the slowest consumer' }),
      f('redeliv', 'Redelivered messages', 'count', 20, { good: 'down', warn: 300, crit: 1000, load: 0.6 }),
      f('fail', 'Publish / consume failures', 'count', 0.1, { good: 'down', warn: 5, crit: 20 }),
      f('timeouts', 'Timeouts', 'count', 0.05, { good: 'down', warn: 1, crit: 5 }),
    ],
  },
  {
    id: 'rabbitmq', name: 'RabbitMQ', layer: 'infra', desc: 'Work queues for campaigns and post-call jobs',
    metrics: [
      ...util(48, 33),
      l('conn', 'Active connections', 'num', 210, { load: 0.3 }),
      l('consumers', 'Active consumers', 'num', 64, { load: 0.1, vol: 0.02 }),
      l('depth', 'Queue depth', 'num', 340, { good: 'down', warn: 5000, crit: 20000, load: 0.7, key: true }),
      l('unacked', 'Unacknowledged messages', 'num', 90, { good: 'down', warn: 2000, crit: 8000, load: 0.7 }),
      f('pub', 'Messages published', 'count', 3200, { load: 1 }),
      f('sub', 'Messages consumed', 'count', 3190, { load: 1, pair: 'pub' }),
      f('consFail', 'Consumer failures', 'count', 0.1, { good: 'down', warn: 5, crit: 20 }),
      l('oldest', 'Oldest message age', 'sec', 4, { short: 'Oldest message', good: 'down', warn: 60, crit: 300, load: 0.3, key: true }),
    ],
  },

  // ---------------- 3. Application services — Fast Orch
  {
    id: 'call-handler', name: 'Call Handler', layer: 'fastorch', desc: 'Accepts and bridges telephony sessions',
    metrics: [
      l('active', 'Active calls', 'num', 180, { load: 1, org: true, key: true, latest: true }),
      f('incoming', 'Incoming requests', 'count', 60, { load: 1, org: true }),
      f('ok', 'Successful requests', 'count', 59.7, { load: 1, org: true, good: 'up', pair: 'incoming' }),
      f('failed', 'Failed requests', 'count', 0.3, { load: 1, org: true, good: 'down', warn: 3, crit: 10, key: true }),
      f('fallback', 'Fallbacks', 'count', 0.5, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      l('latency', 'Request latency', 'ms', 85, { good: 'down', warn: 300, crit: 800, load: 0.4, key: true }),
      l('workers', 'Worker availability', 'pct', 92, { good: 'up', warn: 70, crit: 50, load: 0.3, vol: 0.02 }),
    ],
  },
  {
    id: 'main-repo', name: 'Main Repo', layer: 'fastorch', desc: 'Conversation runtime that drives each turn',
    metrics: [
      f('total', 'Request count', 'count', 240, { load: 1, org: true }),
      l('success', 'Success rate', 'pct', 99.7, { good: 'up', warn: 99, crit: 97, vol: 0.001, key: true }),
      l('errors', 'Error rate', 'pct', 0.3, { good: 'down', warn: 1, crit: 3, vol: 0.3 }),
      f('fallback', 'Fallbacks', 'count', 1.2, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      l('latency', 'Response latency', 'ms', 120, { good: 'down', warn: 400, crit: 1000, load: 0.4, key: true }),
      f('depFail', 'Dependency failures', 'count', 0.2, { good: 'down', warn: 5, crit: 20 }),
    ],
  },
  {
    id: 'asr', name: 'ASR', layer: 'fastorch', desc: 'Speech-to-text streaming',
    metrics: [
      ...reqTriple(900, 20, 60),
      f('fallback', 'Fallbacks', 'count', 3, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      l('avg', 'Average latency', 'ms', 180, { good: 'down', warn: 400, crit: 800, load: 0.4 }),
      l('p95', 'P95 latency', 'ms', 320, { good: 'down', warn: 600, crit: 1200, load: 0.4, key: true }),
      f('timeouts', 'Timeouts', 'count', 0.4, { good: 'down', warn: 5, crit: 20, load: 1 }),
    ],
  },
  {
    id: 'tts', name: 'TTS', layer: 'fastorch', desc: 'Text-to-speech synthesis',
    metrics: [
      ...reqTriple(820, 20, 60),
      f('fallback', 'Fallbacks', 'count', 2, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      l('avg', 'Average latency', 'ms', 140, { good: 'down', warn: 350, crit: 700, load: 0.4 }),
      l('p95', 'P95 latency', 'ms', 260, { good: 'down', warn: 500, crit: 1000, load: 0.4, key: true }),
      f('timeouts', 'Timeouts', 'count', 0.3, { good: 'down', warn: 5, crit: 20, load: 1 }),
    ],
  },

  // ---------------- App Orch
  {
    id: 'app-nats', name: 'NATS consumer', layer: 'apporch', desc: 'App Orch subscription to call events',
    metrics: [
      l('conn', 'Connection status', 'pct', 100, { good: 'up', warn: 99, crit: 95, vol: 0, key: true, hint: 'Share of the period the consumer was connected' }),
      f('consumed', 'Messages consumed', 'count', 12000, { load: 1 }),
      l('pending', 'Pending messages', 'num', 40, { good: 'down', warn: 500, crit: 2000, load: 0.6, key: true }),
      l('lag', 'Consumer lag', 'num', 30, { good: 'down', warn: 400, crit: 1500, load: 0.6 }),
      f('fail', 'Failures', 'count', 0.1, { good: 'down', warn: 5, crit: 20 }),
    ],
  },
  {
    id: 'llm', name: 'LLM', layer: 'apporch', desc: 'Response generation across model providers',
    metrics: [
      ...reqTriple(700, 15, 50),
      f('fallback', 'Fallbacks', 'count', 4, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      l('avg', 'Average latency', 'ms', 620, { good: 'down', warn: 1200, crit: 2500, load: 0.3 }),
      l('p95', 'P95 latency', 'ms', 1150, { good: 'down', warn: 2000, crit: 3500, load: 0.3, key: true }),
      l('ttft', 'Time to first token', 'ms', 380, { good: 'down', warn: 800, crit: 1500, load: 0.3, key: true }),
      f('inTok', 'Input tokens', 'tokens', 850000, { load: 1, org: true }),
      f('outTok', 'Output tokens', 'tokens', 95000, { load: 1, org: true }),
      f('timeouts', 'Timeouts', 'count', 0.5, { good: 'down', warn: 5, crit: 20, load: 1 }),
      f('provErr', 'Provider errors', 'count', 0.8, { good: 'down', warn: 6, crit: 20, load: 1 }),
    ],
  },
  {
    id: 'kb', name: 'Knowledge Base', layer: 'apporch', desc: 'Retrieval for grounded answers',
    metrics: [
      f('total', 'Retrieval requests', 'count', 260, { load: 1, org: true }),
      f('ok', 'Successful retrievals', 'count', 259, { load: 1, org: true, good: 'up', pair: 'total' }),
      f('failed', 'Failed retrievals', 'count', 0.5, { load: 1, org: true, good: 'down', warn: 5, crit: 20, key: true }),
      f('fallback', 'Fallbacks', 'count', 1.5, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      f('empty', 'Empty results', 'count', 14, { load: 1, org: true, good: 'down', warn: 40, crit: 80 }),
      l('latency', 'Retrieval latency', 'ms', 95, { good: 'down', warn: 300, crit: 800, load: 0.4, key: true }),
    ],
  },
  {
    id: 'tools', name: 'Tool Calling', layer: 'apporch', desc: 'Function calls made by agents',
    metrics: [
      f('total', 'Total invocations', 'count', 180, { load: 1, org: true }),
      f('ok', 'Successful calls', 'count', 178.8, { load: 1, org: true, good: 'up', pair: 'total' }),
      f('failed', 'Failed calls', 'count', 1.2, { load: 1, org: true, good: 'down', warn: 8, crit: 25, key: true }),
      f('fallback', 'Fallbacks', 'count', 2, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      l('latency', 'Average latency', 'ms', 340, { good: 'down', warn: 1000, crit: 3000, load: 0.3, key: true }),
      f('timeouts', 'Timeouts', 'count', 0.3, { good: 'down', warn: 5, crit: 20, load: 1 }),
    ],
  },
  {
    id: 'mcp', name: 'MCP', layer: 'apporch', desc: 'Model Context Protocol servers',
    noData: 'No metrics received for 18 min — the exporter on the MCP gateway stopped reporting.',
    metrics: [
      l('conn', 'Active connections', 'num', 24, { load: 0.3, key: true }),
      f('connFail', 'Connection failures', 'count', 0.05, { good: 'down', warn: 2, crit: 10 }),
      f('total', 'Total invocations', 'count', 60, { load: 1, org: true }),
      f('ok', 'Successful invocations', 'count', 59.6, { load: 1, org: true, good: 'up', pair: 'total' }),
      f('failed', 'Failed invocations', 'count', 0.4, { load: 1, org: true, good: 'down', warn: 5, crit: 20, key: true }),
      f('fallback', 'Fallbacks', 'count', 0.6, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      l('latency', 'Latency', 'ms', 410, { good: 'down', warn: 1200, crit: 3000, load: 0.3 }),
    ],
  },

  // ---------------- Backend
  {
    id: 'initial-msg', name: 'Initial Message', layer: 'backend', desc: 'Pre-call SMS / WhatsApp messages',
    metrics: [
      f('initiated', 'Messages initiated', 'count', 38, { load: 1, org: true }),
      f('delivered', 'Messages delivered', 'count', 37.8, { load: 1, org: true, good: 'up', pair: 'initiated' }),
      f('failed', 'Messages failed', 'count', 0.2, { load: 1, org: true, good: 'down', warn: 2, crit: 8, key: true }),
      f('fallback', 'Fallbacks', 'count', 0.3, { load: 1, org: true, good: 'down', hint: 'Requests that switched to a backup provider, model or path' }),
      l('latency', 'Delivery latency', 'ms', 240, { good: 'down', warn: 1000, crit: 3000, load: 0.3, key: true }),
    ],
  },
  {
    id: 'call-status', name: 'Call Status', layer: 'backend', desc: 'Post-call status events and webhooks',
    metrics: [
      f('received', 'Messages received', 'count', 40, { load: 1, org: true }),
      f('processed', 'Messages processed', 'count', 39.9, { load: 1, org: true, good: 'up', pair: 'received' }),
      f('failed', 'Messages failed', 'count', 0.1, { load: 1, org: true, good: 'down', warn: 2, crit: 8 }),
      l('pending', 'Pending messages', 'num', 25, { good: 'down', warn: 500, crit: 2000, load: 0.6, key: true }),
      l('latency', 'Processing latency', 'ms', 60, { good: 'down', warn: 500, crit: 1500, load: 0.3, key: true }),
    ],
  },
  {
    id: 'be-redis', name: 'Redis client', layer: 'backend', desc: 'Backend view of Redis',
    metrics: [
      l('latency', 'Operation latency', 'ms', 1.1, { good: 'down', warn: 5, crit: 20, load: 0.4, key: true }),
      f('timeouts', 'Timeouts', 'count', 0.05, { good: 'down', warn: 1, crit: 5, key: true }),
      f('connFail', 'Connection failures', 'count', 0.05, { good: 'down', warn: 2, crit: 10 }),
    ],
  },
  {
    id: 'be-mongo', name: 'MongoDB client', layer: 'backend', desc: 'Backend view of MongoDB',
    metrics: [
      l('latency', 'Query latency', 'ms', 18, { good: 'down', warn: 60, crit: 200, load: 0.5, key: true }),
      f('failedOps', 'Failed operations', 'count', 0.1, { good: 'down', warn: 2, crit: 10, key: true }),
      l('storage', 'Storage utilisation', 'pct', 63, { good: 'down', warn: 80, crit: 90, load: 0, vol: 0.01 }),
    ],
  },
  {
    id: 'be-api', name: 'Backend API', layer: 'backend', desc: 'Public and console APIs',
    metrics: [
      f('total', 'Request count', 'count', 520, { load: 1, org: true }),
      l('errors', 'Error rate', 'pct', 0.4, { good: 'down', warn: 1, crit: 3, vol: 0.3, key: true }),
      l('latency', 'Response latency', 'ms', 140, { good: 'down', warn: 500, crit: 1200, load: 0.4, key: true }),
      l('workers', 'Active workers', 'num', 48, { load: 0.3, vol: 0.03 }),
      f('workerFail', 'Worker failures', 'count', 0.05, { good: 'down', warn: 1, crit: 5 }),
      f('jobFail', 'Background job failures', 'count', 0.3, { good: 'down', warn: 5, crit: 20 }),
    ],
  },

  // ---------------- 4. Campaign Manager
  {
    id: 'campaigns', name: 'Campaign Manager', layer: 'campaigns', desc: 'Scheduling, dispatch and retries',
    metrics: [
      f('scheduled', 'Campaigns scheduled', 'count', 0.09, { load: 0.8, org: true }),
      f('started', 'Campaigns started', 'count', 0.088, { load: 0.8, org: true, good: 'up', pair: 'scheduled' }),
      f('startFail', 'Campaign start failures', 'count', 0.001, { load: 0.8, org: true, good: 'down', warn: 0.05, crit: 0.2 }),
      f('delayed', 'Delayed campaign starts', 'count', 0.004, { load: 0.8, org: true, good: 'down', warn: 0.1, crit: 0.3 }),
      l('active', 'Active campaigns', 'num', 34, { load: 0.8, org: true, key: true, latest: true }),
      f('completed', 'Completed campaigns', 'count', 0.07, { load: 0.8, org: true }),
      l('paused', 'Paused campaigns', 'num', 6, { load: 0.1, org: true, latest: true }),
      f('failedCamp', 'Failed campaigns', 'count', 0.002, { load: 0.8, org: true, good: 'down' }),
      f('triggered', 'Calls triggered', 'count', 40, { load: 1, org: true }),
      f('dispatched', 'Calls successfully dispatched', 'count', 39.65, { load: 1, org: true, good: 'up', pair: 'triggered' }),
      f('dispFail', 'Call dispatch failures', 'count', 0.35, { load: 1, org: true, good: 'down', warn: 3, crit: 10, key: true }),
      l('dispLatency', 'Dispatch latency', 'ms', 450, { good: 'down', warn: 2000, crit: 5000, load: 0.4, key: true }),
      f('retrySched', 'Retries scheduled', 'count', 6, { load: 1, org: true }),
      f('retryExec', 'Retries executed', 'count', 5.8, { load: 1, org: true, good: 'up', pair: 'retrySched' }),
      f('retryFail', 'Failed retries', 'count', 0.3, { load: 1, org: true, good: 'down', warn: 3, crit: 10 }),
      l('overdue', 'Overdue retries', 'num', 12, { load: 0.5, org: true, good: 'down', warn: 200, crit: 1000, key: true }),
    ],
  },

  // ---------------- 5. Call health
  {
    id: 'calls', name: 'Calls', layer: 'calls', desc: 'End-to-end voice agent call experience',
    metrics: [
      f('total', 'Total calls', 'count', 40, { load: 1, org: true }),
      l('active', 'Active calls', 'num', 180, { load: 1, org: true, latest: true }),
      f('completed', 'Completed calls', 'count', 25, { load: 1, org: true, good: 'up', pair: 'total' }),
      f('connected', 'Connected calls', 'count', 25.6, { load: 1, org: true, good: 'up', pair: 'total' }),
      f('failed', 'Failed calls', 'count', 0.5, { load: 1, org: true, good: 'down', warn: 3, crit: 8, key: true }),
      l('concurrent', 'Concurrent calls', 'num', 196, { load: 1, org: true }),
      l('connRate', 'Connection rate', 'pct', 64, { good: 'up', warn: 55, crit: 40, vol: 0.02, load: 0, org: true, key: true }),
      l('duration', 'Average call duration', 'sec', 152, { vol: 0.04, org: true }),
      l('initLat', 'Initial response latency', 'ms', 900, { good: 'down', warn: 1500, crit: 2500, load: 0.3, org: true, key: true }),
      l('turnLat', 'Average turn latency', 'ms', 1100, { good: 'down', warn: 1600, crit: 2500, load: 0.3, org: true, key: true }),
      f('asrFail', 'ASR failures', 'count', 0.15, { load: 1, org: true, good: 'down', warn: 1, crit: 3 }),
      f('ttsFail', 'TTS failures', 'count', 0.1, { load: 1, org: true, good: 'down', warn: 1, crit: 3 }),
      f('llmFail', 'LLM failures', 'count', 0.2, { load: 1, org: true, good: 'down', warn: 1, crit: 3 }),
      f('bargeFail', 'Barge-in failures', 'count', 0.3, { load: 1, org: true, good: 'down', warn: 2, crit: 5 }),
      f('abrupt', 'Abrupt call terminations', 'count', 0.25, { load: 1, org: true, good: 'down', warn: 2, crit: 5 }),
      f('blank', 'Blank calls', 'count', 0.6, { load: 1, org: true, good: 'down', warn: 3, crit: 8 }),
      f('turnFail', 'Turn detection failures', 'count', 0.2, { load: 1, org: true, good: 'down', warn: 2, crit: 5 }),
      f('langFail', 'Language switching failures', 'count', 0.08, { load: 1, org: true, good: 'down', warn: 1, crit: 3 }),
    ],
  },

];

/**
 * Sample provider / model mix behind each speech and language service.
 * share = traffic share; err / lat = relative failure rate and latency. Third-party vendors are placeholders.
 */
export const PROVIDERS: Record<string, { provider: string; model: string; share: number; err: number; lat: number }[]> = {
  asr: [
    { provider: 'In-house', model: 'ASR · multilingual', share: 0.72, err: 0.7, lat: 0.9 },
    { provider: 'Provider A', model: 'asr-a-2', share: 0.2, err: 1.6, lat: 1.25 },
    { provider: 'Provider B', model: 'asr-b-1', share: 0.08, err: 2.1, lat: 1.4 },
  ],
  tts: [
    { provider: 'In-house', model: 'TTS · expressive', share: 0.8, err: 0.8, lat: 0.92 },
    { provider: 'Provider A', model: 'tts-a-1', share: 0.2, err: 1.8, lat: 1.3 },
  ],
  llm: [
    { provider: 'Provider A', model: 'model-a-large', share: 0.38, err: 2.4, lat: 1.7 },
    { provider: 'Provider A', model: 'model-a-mini', share: 0.24, err: 0.9, lat: 0.8 },
    { provider: 'In-house', model: 'SLM', share: 0.26, err: 0.5, lat: 0.6 },
    { provider: 'Provider B', model: 'model-b', share: 0.12, err: 1.1, lat: 1.1 },
  ],
};

export const byId = Object.fromEntries(COMPONENTS.map((c) => [c.id, c])) as Record<string, ComponentDef>;
export const metricOf = (cid: string, mid: string) => byId[cid].metrics.find((m) => m.id === mid)!;

/**
 * Sample incidents, relative to "now". mult scales a metric; add shifts a level.
 * Only applied in Production.
 */
export interface Incident { title: string; from: number; to: number; effects: { c: string; m: string; mult?: number; add?: number }[] }
const MIN = 60000;
export const INCIDENTS: Incident[] = [
  {
    title: 'LLM provider slowdown',
    from: -38 * MIN, to: 1,
    effects: [
      { c: 'llm', m: 'ttft', mult: 4.2 }, { c: 'llm', m: 'p95', mult: 2.0 }, { c: 'llm', m: 'avg', mult: 1.9 },
      { c: 'llm', m: 'provErr', mult: 10 }, { c: 'llm', m: 'fallback', mult: 7 }, { c: 'llm', m: 'timeouts', mult: 9 }, { c: 'llm', m: 'failed', mult: 6 },
      { c: 'calls', m: 'turnLat', mult: 1.55 }, { c: 'calls', m: 'llmFail', mult: 8 }, { c: 'calls', m: 'abrupt', mult: 2.5 },
    ],
  },
  {
    title: 'NATS consumer lag behind slow LLM',
    from: -30 * MIN, to: 1,
    effects: [
      { c: 'nats', m: 'lag', mult: 45 }, { c: 'nats', m: 'depth', mult: 22 }, { c: 'nats', m: 'redeliv', mult: 6 },
      { c: 'app-nats', m: 'pending', mult: 16 }, { c: 'app-nats', m: 'lag', mult: 24 },
    ],
  },
  {
    title: 'MongoDB slow queries',
    from: -22 * MIN, to: 1,
    effects: [{ c: 'mongodb', m: 'slow', mult: 5.5 }, { c: 'mongodb', m: 'latency', mult: 2.6 }, { c: 'be-mongo', m: 'latency', mult: 2.2 }],
  },
  {
    title: 'RabbitMQ backlog delayed campaign dispatch',
    from: -(2 * 24 * 60 + 190) * MIN, to: -(2 * 24 * 60 + 130) * MIN,
    effects: [
      { c: 'rabbitmq', m: 'depth', mult: 30 }, { c: 'rabbitmq', m: 'oldest', mult: 40 }, { c: 'rabbitmq', m: 'unacked', mult: 12 },
      { c: 'campaigns', m: 'dispFail', mult: 9 }, { c: 'campaigns', m: 'dispLatency', mult: 6 }, { c: 'campaigns', m: 'overdue', mult: 30 },
    ],
  },
  {
    title: 'TTS latency spike',
    from: -(26 * 60) * MIN, to: -(25 * 60 + 15) * MIN,
    effects: [{ c: 'tts', m: 'p95', mult: 2.3 }, { c: 'tts', m: 'avg', mult: 2.1 }, { c: 'calls', m: 'ttsFail', mult: 9 }, { c: 'calls', m: 'initLat', mult: 1.4 }],
  },
];

/** Sample deployments, relative to "now". Service names are generic placeholders. */
export interface Deploy { at: number; c: string; title: string; ok: boolean }
export const DEPLOYS: Deploy[] = [
  { at: -46 * MIN, c: 'llm', title: 'llm-gateway v3.14', ok: true },
  { at: -5 * 60 * MIN, c: 'main-repo', title: 'conversation-runtime v8.2', ok: true },
  { at: -(26 * 60 + 20) * MIN, c: 'tts', title: 'tts-service v2.8', ok: true },
  { at: -(2 * 24 * 60 + 200) * MIN, c: 'campaigns', title: 'campaign-scheduler v4.1', ok: true },
  { at: -(3 * 24 * 60 + 90) * MIN, c: 'be-api', title: 'backend-api v5.2', ok: false },
  { at: -(9 * 24 * 60) * MIN, c: 'asr', title: 'asr-streaming v6.0', ok: true },
];

/** Incidents and deploys that touch a component, within [from, to]. */
export function changesFor(cids: string[], from: number, to: number, now: number) {
  const incidents = INCIDENTS.filter((i) => i.effects.some((e) => cids.includes(e.c)) && now + i.to > from && now + i.from < to)
    .map((i) => ({ title: i.title, from: Math.max(from, now + i.from), to: Math.min(to, now + i.to), ongoing: i.to > 0 }));
  const deploys = DEPLOYS.filter((d) => cids.includes(d.c) && now + d.at >= from && now + d.at <= to).map((d) => ({ ...d, t: now + d.at }));
  return { incidents, deploys };
}

// ---------------- 6. Organisations (placeholders only)
export interface OrgDef { id: string; vertical: string; share: number; connect: number; aht: number; lat: number; fail: number; agents: string[]; campaigns: string[] }
export const ORGS: OrgDef[] = [
  { id: 'Org A', vertical: 'Banking', share: 0.3, connect: 0.66, aht: 156, lat: 0.95, fail: 0.9, agents: ['Collections agent', 'Card activation agent', 'Support agent'], campaigns: ['EMI reminder', 'Card activation', 'Early-stage collections'] },
  { id: 'Org B', vertical: 'Insurance', share: 0.22, connect: 0.58, aht: 188, lat: 1.05, fail: 1.1, agents: ['Renewal agent', 'Claims status agent'], campaigns: ['Policy renewal', 'Claims follow-up'] },
  { id: 'Org C', vertical: 'Telecom', share: 0.18, connect: 0.71, aht: 94, lat: 0.9, fail: 0.8, agents: ['Recharge agent', 'Plan upgrade agent'], campaigns: ['Recharge offer', 'Plan upgrade'] },
  { id: 'Org D', vertical: 'Lending', share: 0.14, connect: 0.52, aht: 132, lat: 1.35, fail: 2.6, agents: ['KYC agent', 'Collections agent'], campaigns: ['KYC update', 'Bucket-1 collections'] },
  { id: 'Org E', vertical: 'Healthcare', share: 0.1, connect: 0.66, aht: 210, lat: 1.0, fail: 1.0, agents: ['Appointment agent'], campaigns: ['Appointment confirmation'] },
  { id: 'Org F', vertical: 'Banking', share: 0.06, connect: 0.47, aht: 118, lat: 1.2, fail: 1.6, agents: ['Lead qualification agent'], campaigns: ['Pre-approved loan offer'] },
];
