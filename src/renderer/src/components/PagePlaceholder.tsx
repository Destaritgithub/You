interface PagePlaceholderProps {
  title: string
  description: string
  phase: string
}

/**
 * A simple, friendly placeholder shown on pages whose features arrive in a
 * later phase, so the navigation shell is fully clickable from Phase 1.
 */
export default function PagePlaceholder({
  title,
  description,
  phase
}: PagePlaceholderProps): JSX.Element {
  return (
    <div className="flex h-full flex-col items-center justify-center text-center">
      <div className="max-w-md rounded-2xl border border-dashed border-slate-300 bg-white px-10 py-12">
        <h2 className="text-xl font-semibold text-slate-800">{title}</h2>
        <p className="mt-2 text-sm text-slate-500">{description}</p>
        <span className="mt-4 inline-block rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">
          Coming in {phase}
        </span>
      </div>
    </div>
  )
}
