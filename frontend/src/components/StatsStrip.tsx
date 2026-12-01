import type { ModelInfo } from '../api';

export function StatsStrip({ info }: { info: ModelInfo | null }) {
  const pct = info?.typical_error_pct != null ? Math.round(info.typical_error_pct * 100) : null;
  const stats = [
    { value: info ? info.training_rows.toLocaleString('en-IN') : '—', label: 'real listings trained on' },
    { value: pct != null ? `±${pct}%` : '—', label: "typical model error" },
    { value: '2', label: 'cities covered' },
    { value: 'Open', label: 'source, free to use' },
  ];
  return (
    <section className="stats-strip" aria-label="Room Finder in numbers">
      <div className="stats-strip-inner">
        {stats.map((s) => (
          <div className="stat" key={s.label}>
            <span className="stat-value">{s.value}</span>
            <span className="stat-label">{s.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
