import { useMemo, useState } from 'react';

export type ChartDatum = { label: string; value: number };
export type ChartType = 'pie' | 'bar' | 'line';

const CHART_TYPES: ChartType[] = ['pie', 'bar', 'line'];
const PIE_COLORS = ['#1b1b19', '#4b4a45', '#77756d', '#a9a79d', '#d2cfbf', '#e8e5da'];

function totalOf(data: ChartDatum[]): number { return data.reduce((sum, datum) => sum + Math.max(0, datum.value), 0); }

function polar(cx: number, cy: number, radius: number, angle: number): [number, number] {
  const radians = (angle - 90) * (Math.PI / 180);
  return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)];
}

function pieSlice(cx: number, cy: number, radius: number, start: number, end: number): string {
  if (end - start >= 359.999) return `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius} Z`;
  const [sx, sy] = polar(cx, cy, radius, start);
  const [ex, ey] = polar(cx, cy, radius, end);
  const largeArc = end - start > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${sx} ${sy} A ${radius} ${radius} 0 ${largeArc} 1 ${ex} ${ey} Z`;
}

function PieChart({ data }: { data: ChartDatum[] }) {
  const total = totalOf(data);
  if (!total) return <p className="mono admin-chart__empty">No data recorded yet.</p>;
  let cursor = 0;
  const slices = data
    .filter((datum) => datum.value > 0)
    .map((datum, index) => {
      const start = (cursor / total) * 360;
      cursor += datum.value;
      const end = (cursor / total) * 360;
      return { datum, path: pieSlice(140, 150, 108, start, end), color: PIE_COLORS[index % PIE_COLORS.length] };
    });
  return (
    <div className="admin-chart__pie">
      <svg className="admin-chart__svg" viewBox="0 0 280 300" role="img" aria-label="Pie chart">
        {slices.map(({ datum, path, color }) => <path key={datum.label} d={path} fill={color} stroke="var(--paper)" strokeWidth="2"><title>{datum.label}: {datum.value}</title></path>)}
        <circle cx="140" cy="150" r="42" fill="var(--paper)" />
        <text x="140" y="146" textAnchor="middle" className="admin-chart__center-num">{total}</text>
        <text x="140" y="164" textAnchor="middle" className="admin-chart__center-label">TOTAL</text>
      </svg>
      <ul className="admin-chart__legend">
        {slices.map(({ datum, color }) => (
          <li key={datum.label}><span className="admin-chart__swatch" style={{ background: color }} /><span>{datum.label}</span><span className="mono">{datum.value}</span><span className="mono">{Math.round((datum.value / total) * 100)}%</span></li>
        ))}
      </ul>
    </div>
  );
}

function BarChart({ data }: { data: ChartDatum[] }) {
  if (!totalOf(data)) return <p className="mono admin-chart__empty">No data recorded yet.</p>;
  const width = 640;
  const height = 300;
  const padLeft = 42;
  const padBottom = 54;
  const padTop = 20;
  const max = Math.max(1, ...data.map((datum) => datum.value));
  const slot = (width - padLeft - 12) / Math.max(1, data.length);
  const barWidth = Math.max(8, slot * 0.55);
  return (
    <svg className="admin-chart__svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Bar chart">
      {[0, 0.25, 0.5, 0.75, 1].map((step) => {
        const y = height - padBottom - (height - padBottom - padTop) * step;
        return <g key={step}><line x1={padLeft} x2={width - 4} y1={y} y2={y} className="admin-chart__gridline" /><text x={padLeft - 8} y={y + 4} textAnchor="end" className="admin-chart__tick">{Math.round(max * step)}</text></g>;
      })}
      {data.map((datum, index) => {
        const barHeight = ((height - padBottom - padTop) * Math.max(0, datum.value)) / max;
        const x = padLeft + index * slot + (slot - barWidth) / 2;
        const y = height - padBottom - barHeight;
        return (
          <g key={datum.label}>
            <rect x={x} y={y} width={barWidth} height={barHeight} fill="var(--ink)"><title>{datum.label}: {datum.value}</title></rect>
            <text x={x + barWidth / 2} y={height - padBottom + 18} textAnchor="middle" className="admin-chart__label">{datum.label}</text>
            <text x={x + barWidth / 2} y={Math.max(12, y - 6)} textAnchor="middle" className="admin-chart__value">{datum.value}</text>
          </g>
        );
      })}
    </svg>
  );
}

function LineChart({ data }: { data: ChartDatum[] }) {
  if (!data.length || !totalOf(data)) return <p className="mono admin-chart__empty">No data recorded yet.</p>;
  const width = 640;
  const height = 300;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 22;
  const padBottom = 48;
  const max = Math.max(1, ...data.map((datum) => datum.value));
  const innerWidth = width - padLeft - padRight;
  const innerHeight = height - padTop - padBottom;
  const points = data.map((datum, index) => ({ ...datum, x: padLeft + (innerWidth * index) / Math.max(1, data.length - 1), y: padTop + innerHeight - (innerHeight * datum.value) / max }));
  const polyline = points.map((point) => `${point.x},${point.y}`).join(' ');
  const area = `${padLeft},${padTop + innerHeight} ${polyline} ${padLeft + innerWidth},${padTop + innerHeight}`;
  return (
    <svg className="admin-chart__svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Line chart">
      {[0, 0.25, 0.5, 0.75, 1].map((step) => {
        const y = padTop + innerHeight - innerHeight * step;
        return <g key={step}><line x1={padLeft} x2={width - padRight} y1={y} y2={y} className="admin-chart__gridline" /><text x={padLeft - 8} y={y + 4} textAnchor="end" className="admin-chart__tick">{Math.round(max * step)}</text></g>;
      })}
      <polygon points={area} fill="var(--ink)" opacity="0.08" />
      <polyline points={polyline} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((point, index) => (
        <g key={point.label}>
          <circle cx={point.x} cy={point.y} r="4" fill="var(--paper)" stroke="var(--ink)" strokeWidth="2"><title>{point.label}: {point.value}</title></circle>
          {(points.length <= 8 || index % Math.ceil(points.length / 8) === 0 || index === points.length - 1) ? <text x={point.x} y={height - padBottom + 20} textAnchor="middle" className="admin-chart__label">{point.label}</text> : null}
        </g>
      ))}
    </svg>
  );
}

export function AdminChart({ datasets }: { datasets: Record<string, ChartDatum[]> }) {
  const [type, setType] = useState<ChartType>(() => {
    try { return (window.localStorage.getItem('kotha:admin-chart-type') as ChartType | null) ?? 'pie'; } catch { return 'pie'; }
  });
  const [metric, setMetric] = useState(() => {
    try { return window.localStorage.getItem('kotha:admin-chart-metric') ?? 'People by role'; } catch { return 'People by role'; }
  });
  const metricKeys = Object.keys(datasets);
  const activeMetric = metricKeys.includes(metric) ? metric : metricKeys[0];
  const data = useMemo(() => datasets[activeMetric] ?? [], [datasets, activeMetric]);
  const safeType = CHART_TYPES.includes(type) ? type : 'pie';

  function chooseType(next: ChartType): void {
    setType(next);
    try { window.localStorage.setItem('kotha:admin-chart-type', next); } catch { /* private mode */ }
  }
  function chooseMetric(next: string): void {
    setMetric(next);
    try { window.localStorage.setItem('kotha:admin-chart-metric', next); } catch { /* private mode */ }
  }

  return (
    <section className="admin-panel admin-chart" aria-labelledby="admin-chart-title">
      <div className="admin-chart__head">
        <div>
          <p className="mono admin-panel__title" id="admin-chart-title">Live studio chart</p>
          <p className="admin-chart__sub">Every value is read from current accounts, plans, listings and activity.</p>
        </div>
        <div className="admin-chart__controls">
          <label className="field field--inline">
            <span className="mono">Chart</span>
            <select value={safeType} onChange={(event) => chooseType(event.target.value as ChartType)}>
              <option value="pie">Pie</option>
              <option value="bar">Bar</option>
              <option value="line">Line</option>
            </select>
          </label>
          <label className="field field--inline">
            <span className="mono">Measure</span>
            <select value={activeMetric} onChange={(event) => chooseMetric(event.target.value)}>
              {metricKeys.map((key) => <option key={key} value={key}>{key}</option>)}
            </select>
          </label>
        </div>
      </div>
      {safeType === 'pie' ? <PieChart data={data} /> : safeType === 'bar' ? <BarChart data={data} /> : <LineChart data={data} />}
    </section>
  );
}
