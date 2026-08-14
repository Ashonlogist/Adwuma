// Shared constants used across profile, jobs and settings.

import type { SourceConfig } from './types'

// Adzuna's currently supported country codes (verified against their API).
export const ADZUNA_COUNTRIES = [
  'at', 'au', 'be', 'br', 'ca', 'ch', 'de', 'es', 'fr', 'gb',
  'in', 'it', 'mx', 'nl', 'nz', 'pl', 'sg', 'us', 'za',
] as const

export const DEFAULT_SOURCES: SourceConfig[] = [
  {
    type: 'adzuna',
    label: 'Adzuna',
    enabled: true,
    config: { countries: ['gb', 'de', 'pl', 'nl', 'es', 'ca', 'nz', 'sg', 'za'] },
  },
  { type: 'rss', label: 'Company feeds', enabled: true, config: {} },
]

export const TARGET_COUNTRIES = [
  'UAE',
  'Saudi Arabia',
  'Qatar',
  'Kuwait',
  'Bahrain',
  'Oman',
  'Poland',
  'Germany',
  'Czechia',
  'Netherlands',
  'Spain',
  'Italy',
  'France',
  'United Kingdom',
  'Israel',
  'Canada',
  'United States',
  'Ghana',
] as const

export const DEFAULT_SKILL_TAGS = [
  'phone repair',
  'laptop repair',
  'appliance repair',
  'electronics repair',
  'diagnostics',
  'soldering',
  'component-level repair',
  'screen replacement',
  'battery replacement',
  'data recovery',
  'customer service',
  'refrigerator repair',
  'washing machine repair',
  'air conditioner repair',
  'TV repair',
] as const

export const DEFAULT_BRANDS = [
  'Samsung',
  'Apple',
  'LG',
  'Whirlpool',
  'Carrier',
  'Panasonic',
  'Sony',
  'Huawei',
  'Xiaomi',
  'Bosch',
  'TCL',
  'HP',
  'Dell',
  'Lenovo',
  'Acer',
  'Asus',
] as const

export const DEFAULT_LANGUAGES = [
  'English',
  'Twi',
  'Ga',
  'Ewe',
  'Hausa',
  'Arabic',
  'French',
  'Hindi',
  'Urdu',
  'German',
  'Polish',
  'Spanish',
] as const

export const DEFAULT_RELEVANCE_THRESHOLD = 50

export const APPLICATION_STATUS_META: Record<
  string,
  { label: string; dot: string }
> = {
  drafted: { label: 'Drafted', dot: 'bg-slate-400' },
  sent: { label: 'Sent', dot: 'bg-sky-500' },
  replied: { label: 'Replied', dot: 'bg-violet-500' },
  interview: { label: 'Interview', dot: 'bg-amber-500' },
  offer: { label: 'Offer', dot: 'bg-emerald-500' },
  rejected: { label: 'Rejected', dot: 'bg-rose-500' },
  no_response: { label: 'No response', dot: 'bg-zinc-400' },
}

export const CONTACT_CONFIDENCE_META: Record<
  string,
  { label: string; className: string }
> = {
  verified: { label: 'Verified', className: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30' },
  found: { label: 'Found on site', className: 'bg-sky-500/15 text-sky-600 border-sky-500/30' },
  inferred: { label: 'Inferred — unverified', className: 'bg-amber-500/15 text-amber-600 border-amber-500/30' },
}

export const RELOCATION_TIMELINES = [
  'Ready to relocate immediately',
  'Within 1–3 months',
  'Within 3–6 months',
  'Flexible',
] as const
