interface BarDatum {
  label: string
  value: number
  display?: string // text shown at the end of the bar (defaults to value)
}

interface BarsProps {
  data: BarDatum[]
  /** Max value for scaling; defaults to the largest value (or 100 for pct). */
  max?: number
  emptyText?: string
  color?: string // tailwind bg-* class for the fill
}

/**
 * A minimal, accessible horizontal bar chart (no chart library needed). Used
 * for "watch time per student" and "completion per group".
 */
export default function Bars({
  data,
  max,
  emptyText = 'No data yet.',
  color = 'bg-brand-500'
}: BarsProps): JSX.Element {
  if (data.length === 0) {
    return <div className="py-6 text-center text-sm text-slate-400">{emptyText}</div>
  }
  const top = max ?? Math.max(1, ...data.map((d) => d.value))

  return (
    <div className="space-y-2">
      {data.map((d, i) => {
        const pct = Math.max(0, Math.min(100, (d.value / top) * 100))
        return (
          <div key={i} className="flex items-center gap-3 text-xs">
            <div className="w-32 flex-none truncate text-slate-600" title={d.label}>
              {d.label}
            </div>
            <div className="h-4 flex-1 overflow-hidden rounded bg-slate-100">
              <div
                className={`h-full rounded ${color}`}
                style={{ width: `${pct}%` }}
                role="img"
                aria-label={`${d.label}: ${d.display ?? d.value}`}
              />
            </div>
            <div className="w-16 flex-none text-right font-medium text-slate-700">
              {d.display ?? d.value}
            </div>
          </div>
        )
      })}
    </div>
  )
}
