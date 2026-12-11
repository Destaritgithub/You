import type {
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  ReactNode
} from 'react'

const baseField =
  'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100'

function FieldShell({
  label,
  error,
  children
}: {
  label?: string
  error?: string
  children: ReactNode
}): JSX.Element {
  return (
    <label className="block">
      {label && <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>}
      {children}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  )
}

export function TextInput({
  label,
  error,
  className = '',
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string }): JSX.Element {
  return (
    <FieldShell label={label} error={error}>
      <input className={[baseField, className].join(' ')} {...rest} />
    </FieldShell>
  )
}

export function TextArea({
  label,
  error,
  className = '',
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; error?: string }): JSX.Element {
  return (
    <FieldShell label={label} error={error}>
      <textarea className={[baseField, className].join(' ')} {...rest} />
    </FieldShell>
  )
}

export function Select({
  label,
  error,
  className = '',
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string; error?: string }): JSX.Element {
  return (
    <FieldShell label={label} error={error}>
      <select className={[baseField, 'bg-white', className].join(' ')} {...rest}>
        {children}
      </select>
    </FieldShell>
  )
}
