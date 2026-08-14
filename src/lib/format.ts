import { formatDistanceToNow, format } from 'date-fns'

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return format(d, 'MMM d, yyyy')
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return formatDistanceToNow(d, { addSuffix: true })
}

export function formatSalary(
  min: number | null,
  max: number | null,
  currency: string | null,
): string {
  if (min == null && max == null) return 'Not stated'
  const cur = currency ? currency : ''
  const range = [min, max].filter((n) => n != null).join('–')
  return `${cur} ${range}`.trim()
}

export function dueForFollowUp(sentAt: string | null, days = 5): boolean {
  if (!sentAt) return false
  const diff = Date.now() - new Date(sentAt).getTime()
  return diff > days * 24 * 60 * 60 * 1000
}
