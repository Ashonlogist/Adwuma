import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  ArrowRight,
  Archive,
  BadgeCheck,
  Briefcase,
  Building2,
  HelpCircle,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Search,
  ShieldX,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Slider } from '@/components/ui/slider'
import { PageHeader } from '@/components/page-header'
import { SponsoredAd } from '@/components/sponsored-ad'
import { SubscribePanel } from '@/components/subscribe-panel'
import { useAppState } from '@/hooks/use-app-state'
import { useMonetization } from '@/hooks/use-monetization'
import { cn } from '@/lib/utils'
import * as db from '@/lib/db'
import * as ai from '@/lib/ai'
import { formatSalary, formatRelative } from '@/lib/format'
import { detectVisa } from '@/lib/visa'
import type { Ad, Job, JobWithCompany } from '@/lib/types'

function scoreColor(score: number) {
  if (score >= 75) return 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
  if (score >= 50) return 'bg-amber-500/15 text-amber-600 border-amber-500/30'
  return 'bg-rose-500/15 text-rose-600 border-rose-500/30'
}

/** AI-classified visa flag when present, else the regex fallback. */
function visaOf(job: Pick<JobWithCompany, 'visa_flag' | 'description'>) {
  return job.visa_flag ?? detectVisa(job.description)
}

export function JobsPage() {
  const { config, profile } = useAppState()
  const { mode, isPremium } = useMonetization()
  const premiumGated = mode === 'freemium' && !isPremium
  const navigate = useNavigate()
  const [jobs, setJobs] = useState<JobWithCompany[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [country, setCountry] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'scored' | 'new'>('all')
  const [threshold, setThreshold] = useState<number>(config?.relevance_threshold ?? 50)
  const [showAll, setShowAll] = useState(false)
  const [visaOnly, setVisaOnly] = useState(false)
  const [emailOnly, setEmailOnly] = useState(false)
  const [visibleCount, setVisibleCount] = useState(25)
  const [scoring, setScoring] = useState<Record<string, boolean>>({})
  const [addOpen, setAddOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [feedAds, setFeedAds] = useState<Ad[]>([])

  useEffect(() => {
    let alive = true
    db
      .listAds('feed')
      .then((ads) => {
        if (alive) setFeedAds(ads)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const load = useMemo(() => {
    return async (f: { search?: string; country?: string } = {}) => {
      setLoading(true)
      try {
        const rows = await db.listJobs({ status: 'active', search: f.search || null, country: f.country || null })
        setJobs(rows)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load jobs')
      } finally {
        setLoading(false)
      }
    }
  }, [])

  useState(() => {
    void load()
  })

  const filtered = useMemo(() => {
    let rows = jobs
    if (statusFilter === 'scored') rows = rows.filter((j) => j.relevance_status === 'scored')
    if (statusFilter === 'new') rows = rows.filter((j) => j.relevance_status !== 'scored')
    if (!showAll) rows = rows.filter((j) => (j.relevance_score ?? 0) >= threshold)
    if (visaOnly) rows = rows.filter((j) => visaOf(j) === 'yes')
    if (emailOnly) rows = rows.filter((j) => (j.company?.contacts ?? []).some((c) => c.email))
    return [...rows].sort((a, b) => {
      const boost = (j: JobWithCompany) => (j.relevance_score != null && visaOf(j) === 'yes' ? 8 : 0)
      const aScored = (a.relevance_score ?? -1) + boost(a)
      const bScored = (b.relevance_score ?? -1) + boost(b)
      if (aScored >= 0 && bScored >= 0) return bScored - aScored
      if (aScored >= 0) return -1
      if (bScored >= 0) return 1
      return (b.posted_date ?? '').localeCompare(a.posted_date ?? '')
    })
  }, [jobs, statusFilter, threshold, showAll, visaOnly, emailOnly])

  const visibleJobs = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])

  const countries = useMemo(
    () => Array.from(new Set(jobs.map((j) => j.country).filter(Boolean))) as string[],
    [jobs],
  )

  const unscored = jobs.filter((j) => j.relevance_status === 'pending').length

  async function scoreNow(job: JobWithCompany) {
    if (!profile) return
    setScoring((s) => ({ ...s, [job.id]: true }))
    try {
      const result = await ai.scoreSingleJob(profile, job)
      await db.updateJob(job.id, {
        relevance_score: result.score,
        relevance_rationale: result.rationale,
        relevance_status: 'scored',
        ...(result.visa ? { visa_flag: result.visa } : {}),
      })
      await load()
      toast.success(`Scored ${result.score}/100`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Scoring failed')
    } finally {
      setScoring((s) => ({ ...s, [job.id]: false }))
    }
  }

  async function archive(job: JobWithCompany) {
    await db.archiveJob(job.id)
    await load()
  }

  function applyFilter() {
    void load({ search, country })
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job Feed"
        description="Relevant openings, scored against your profile. Filter, expand, then match a contact and draft outreach."
        actions={
          <div className="flex items-center gap-2">
            {!premiumGated && (
              <Dialog open={findOpen} onOpenChange={setFindOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline">
                    <Search className="size-4" /> Find jobs
                  </Button>
                </DialogTrigger>
                <FindJobsDialog onAdded={() => void load()} />
              </Dialog>
            )}
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="size-4" /> Add job
                </Button>
              </DialogTrigger>
              <AddJobDialog
                onAdded={(jobId) => {
                  setAddOpen(false)
                  navigate(`/jobs/${jobId}/draft`)
                }}
              />
            </Dialog>
          </div>
        }
      />

      <div className="rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-muted-foreground">
        Showing only jobs whose company website we found — contact discovery (and Match &amp; Draft) needs a site to
        work. More jobs appear as companies are resolved automatically.
      </div>

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <div className="relative">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && applyFilter()}
                placeholder="Search title, company, description…"
              />
            </div>
            <select
              value={country}
              onChange={(e) => {
                setCountry(e.target.value)
                void load({ search, country: e.target.value })
              }}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">All countries</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <Button variant="outline" onClick={applyFilter}>
              Filter
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
              {(
                [
                  ['all', 'All'],
                  ['scored', 'Scored'],
                  ['new', 'New'],
                ] as Array<[typeof statusFilter, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setStatusFilter(value)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    statusFilter === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex w-48 items-center gap-2 sm:w-64">
                <Label className="shrink-0 text-xs text-muted-foreground">Score ≥</Label>
                <Slider
                  value={[threshold]}
                  onValueChange={([v]) => setThreshold(v ?? 50)}
                  min={0}
                  max={100}
                  step={5}
                />
                <span className="w-6 text-right text-xs font-medium tabular-nums">{threshold}</span>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                Show all
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={visaOnly} onChange={(e) => setVisaOnly(e.target.checked)} />
                Visa sponsorship
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={emailOnly}
                  onChange={(e) => setEmailOnly(e.target.checked)}
                />
                Has contact email
              </label>
              {unscored > 0 && (
                <Badge variant="outline" className="text-muted-foreground">
                  {unscored} unscored
                </Badge>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {premiumGated && (
        <SubscribePanel
          variant="card"
        />
      )}

      {loading ? (
        <div className="flex justify-center py-16 text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          onAdd={() => setAddOpen(true)}
          hasJobs={jobs.length > 0}
          threshold={threshold}
          showAll={showAll}
        />
      ) : (
        <div className="space-y-3">
          {visibleJobs.flatMap((job, i) => {
            const cards = [
              <JobCard
                key={job.id}
                job={job}
                scoring={Boolean(scoring[job.id])}
                premiumGated={premiumGated}
                onScore={() => scoreNow(job)}
                onArchive={() => archive(job)}
                onDraft={() => navigate(`/jobs/${job.id}/draft`)}
              />,
            ]
            if (i > 0 && i % 4 === 3 && feedAds.length > 0) {
              const ad = feedAds[(i / 4 - 1) % feedAds.length]
              cards.push(
                <SponsoredAd
                  key={`ad-${ad.id}-${i}`}
                  ad={ad}
                  className="border-primary/20"
                />,
              )
            }
            return cards
          })}
          <div className="flex items-center justify-between pt-2">
            <p className="text-xs text-muted-foreground">
              {filtered.length} job{filtered.length === 1 ? '' : 's'}
              {statusFilter !== 'all' ? ` · ${statusFilter}` : ''}
            </p>
            {visibleJobs.length < filtered.length && (
              <Button variant="outline" size="sm" onClick={() => setVisibleCount((c) => c + 25)}>
                Load more
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function EmptyState({
  onAdd,
  hasJobs,
  threshold,
  showAll,
}: {
  onAdd: () => void
  hasJobs: boolean
  threshold: number
  showAll: boolean
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
        <Briefcase className="size-10 text-muted-foreground" />
        <div>
          <p className="font-medium">
            {showAll || !hasJobs ? 'No jobs yet' : `No jobs scored above ${threshold}`}
          </p>
          <p className="text-sm text-muted-foreground">
            {showAll || !hasJobs
              ? 'Paste in a job you found, or let ingestion pull from your sources.'
              : 'Lower the threshold or show all jobs to browse everything.'}
          </p>
        </div>
        <Button onClick={onAdd}>
          <Plus className="size-4" /> Add a job
        </Button>
      </CardContent>
    </Card>
  )
}

function JobCard({
  job,
  scoring,
  premiumGated,
  onScore,
  onArchive,
  onDraft,
}: {
  job: JobWithCompany
  scoring: boolean
  premiumGated: boolean
  onScore: () => void
  onArchive: () => void
  onDraft: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const score = job.relevance_score
  return (
    <Card className="overflow-hidden">
      <CardContent className="space-y-3 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold leading-snug">{job.title}</h3>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-muted-foreground">
              <Building2 className="size-3.5 shrink-0" />
              <span className="truncate">{job.company_name}</span>
            </p>
          </div>
          {score != null ? (
            <Badge variant="outline" className={cn('shrink-0', scoreColor(score))}>
              {score}/100
            </Badge>
          ) : (
            <Badge variant="outline" className="shrink-0 text-muted-foreground">
              new
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {job.location && (
            <span className="flex items-center gap-1">
              <MapPin className="size-3.5" /> {job.location}
              {job.country ? `, ${job.country}` : ''}
            </span>
          )}
          {formatSalary(job.salary_min, job.salary_max, job.salary_currency) && (
            <span>{formatSalary(job.salary_min, job.salary_max, job.salary_currency)}</span>
          )}
          {job.posted_date && <span>{formatRelative(job.posted_date)}</span>}
          <Badge variant="secondary" className="text-[10px]">
            {job.source}
          </Badge>
          {visaOf(job) === 'yes' && (
            <Badge
              variant="outline"
              className="border-emerald-500/30 bg-emerald-500/15 text-emerald-600"
            >
              <BadgeCheck className="mr-1 size-3" /> Visa sponsorship
            </Badge>
          )}
          {visaOf(job) === 'no' && (
            <Badge
              variant="outline"
              className="border-amber-500/30 bg-amber-500/15 text-amber-600"
            >
              <ShieldX className="mr-1 size-3" /> No sponsorship
            </Badge>
          )}
          {visaOf(job) === 'unknown' && (
            <Badge variant="outline" className="text-muted-foreground">
              <HelpCircle className="mr-1 size-3" /> Visa not stated
            </Badge>
          )}
          {(job.company?.contacts ?? []).some((c) => c.email) && (
            <Badge
              variant="outline"
              className="border-sky-500/30 bg-sky-500/15 text-sky-600"
            >
              <Building2 className="mr-1 size-3" /> Contact found
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          {score == null &&
            (premiumGated ? (
              <Badge variant="outline" className="text-muted-foreground">
                <Lock className="mr-1 size-3" /> Premium
              </Badge>
            ) : (
              <Button variant="outline" size="sm" onClick={onScore} disabled={scoring}>
                {scoring ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                Score
              </Button>
            ))}
          <Button size="sm" onClick={onDraft}>
            Match & draft <ArrowRight className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onArchive} aria-label="Archive job" className="ml-auto">
            <Archive className="size-4" />
          </Button>
        </div>

        {score != null && job.relevance_rationale && (
          <p className="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Why:</span> {job.relevance_rationale}
          </p>
        )}

        <div>
          <button
            onClick={() => setExpanded((v) => !v)}
            className="text-sm font-medium text-primary underline-offset-2 hover:underline"
          >
            {expanded ? 'Hide description' : 'Show description'}
          </button>
          {expanded && (
            <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{job.description}</p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Find & add job dialogs
// ---------------------------------------------------------------------------

function termPriority(t: string): number {
  let p = 0
  if (/engineer|driver|nurse|accountant|welder|electrician|plumber|cook|chef|teacher|sales|manager|technician|assistant|operator/.test(t)) p += 2
  if (/experience|skills|good|great|work|job|general|other|misc/.test(t)) p -= 3
  if (t.length > 10) p -= 1
  return p
}

function FindJobsDialog({ onAdded }: { onAdded: () => void }) {
  const { profile, config } = useAppState()
  const navigate = useNavigate()
  const defaultTerms = useMemo(() => {
    const pool = [profile?.primary_trade, ...(profile?.skills ?? [])]
      .filter((s): s is string => typeof s === 'string' && s.trim().length >= 3)
      .map((s) => s.trim().toLowerCase())
    const sorted = [...new Set(pool)].sort((a, b) => termPriority(b) - termPriority(a)).slice(0, 6)
    const orTerms = sorted.map((s) => s.slice(0, 32))
    const display = sorted.slice(0, 3).join(' ') || 'job'
    return { orTerms, display }
  }, [profile])
  const [q, setQ] = useState(() => defaultTerms.display)
  const [countries, setCountries] = useState(() => {
    const adzuna = config?.sources.find((s) => s.type === 'adzuna')
    const list = (adzuna?.config.countries as string[] | undefined) ?? []
    return list.join(', ')
  })
  const [allCountries, setAllCountries] = useState(true)
  const [finding, setFinding] = useState(false)
  const [results, setResults] = useState<Array<{ job: Job; score: number | null; rationale: string }>>([])
  const [adding, setAdding] = useState<Record<string, boolean>>({})

  async function run() {
    const terms = q.trim()
    if (!profile) {
      toast.error('Set up your profile first so found jobs can be scored.')
      return
    }
    if (!terms) {
      toast.error('Enter what you want to search for.')
      return
    }
    const countryList = allCountries
      ? []
      : countries
          .split(',')
          .map((c) => c.trim().toLowerCase())
          .filter(Boolean)
    if (!allCountries && countryList.length === 0) {
      toast.error('Add at least one country code, or switch on "All countries".')
      return
    }
    setFinding(true)
    setResults([])
    try {
      // A hand-typed query is used as-is (AND); the untouched profile default
      // broadens into OR terms so the feed isn't limited to one exact phrase.
      const orTerms = terms === defaultTerms.display ? defaultTerms.orTerms : []
      const candidates = await db.searchJobs(terms, countryList, 20, allCountries, orTerms)
      if (candidates.length === 0) {
        toast.info('No jobs found — try different terms or countries.')
        return
      }
      const jobs = candidates.map(db.candidateToJob)
      const scores = await ai.rankJobs(profile, jobs)
      const byId = new Map(scores.map((s) => [s.job_id, s]))
      const scored = jobs
        .map((job) => {
          const s = byId.get(job.id)
          return { job, score: s?.score ?? null, rationale: s?.rationale ?? '' }
        })
        .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
      setResults(scored)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Search failed')
    } finally {
      setFinding(false)
    }
  }

  async function add(r: { job: Job; score: number | null; rationale: string }) {
    setAdding((s) => ({ ...s, [r.job.id]: true }))
    try {
      const { job, created } = await db.insertJob({
        title: r.job.title,
        company_name: r.job.company_name,
        location: r.job.location,
        country: r.job.country,
        description: r.job.description,
        source: r.job.source,
        source_url: r.job.source_url,
        posted_date: r.job.posted_date,
        raw_payload: r.job.raw_payload,
      })
      if (r.score != null) {
        await db.updateJob(job.id, {
          relevance_score: r.score,
          relevance_rationale: r.rationale,
          relevance_status: 'scored',
        })
      }
      onAdded()
      toast.success(created ? 'Job added to your feed.' : 'That job is already in your feed.')
      navigate(`/jobs/${job.id}/draft`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add job')
      setAdding((s) => ({ ...s, [r.job.id]: false }))
    }
  }

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Find jobs</DialogTitle>
        <DialogDescription>
          Searches Adzuna's official API — one country or all of them. Results are scored against your
          profile; pick the ones worth your time.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <div className="space-y-2">
            <Label htmlFor="find-q">Search terms</Label>
            <Input
              id="find-q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && run()}
              placeholder="e.g. electrician, nurse, accountant"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="find-countries">Country codes</Label>
            <Input
              id="find-countries"
              value={countries}
              onChange={(e) => setCountries(e.target.value)}
              placeholder="ae, sa, qa, gb"
              className="w-44"
              disabled={allCountries}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allCountries}
            onChange={(e) => setAllCountries(e.target.checked)}
          />
          All countries (everywhere Adzuna operates)
        </label>
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          {results.length > 0
            ? `${results.length} results, sorted by relevance`
            : allCountries
              ? 'Searching all Adzuna countries takes a few seconds.'
              : 'Terms are pre-filled from your profile — edit freely.'}
        </p>
        <Button onClick={run} disabled={finding}>
          {finding ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          {finding ? 'Searching…' : 'Search'}
        </Button>
      </div>

      {results.length > 0 && (
        <div className="space-y-2">
          {results.map((r) => (
            <div key={r.job.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{r.job.title}</p>
                  {r.score != null && <Badge variant="outline" className={scoreColor(r.score)}>{r.score}/100</Badge>}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Building2 className="size-3.5" /> {r.job.company_name}
                  </span>
                  <span className="flex items-center gap-1">
                    <MapPin className="size-3.5" /> {r.job.country ?? r.job.location ?? 'Unknown'}
                  </span>
                  <span>{formatSalary(r.job.salary_min, r.job.salary_max, r.job.salary_currency)}</span>
                </div>
                {r.rationale && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{r.rationale}</p>}
              </div>
              <Button size="sm" onClick={() => add(r)} disabled={Boolean(adding[r.job.id])}>
                {adding[r.job.id] ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Add & draft
              </Button>
            </div>
          ))}
        </div>
      )}
    </DialogContent>
  )
}

function AddJobDialog({ onAdded }: { onAdded: (jobId: string) => void }) {
  const { profile } = useAppState()
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [company, setCompany] = useState('')
  const [location, setLocation] = useState('')
  const [country, setCountry] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<'form' | 'scoring'>('form')

  function guessFromUrl(raw: string) {
    try {
      const u = new URL(raw.startsWith('http') ? raw : `https://${raw}`)
      const host = u.hostname.replace(/^www\./, '')
      const parts = host.split('.')
      const name = parts[parts.length - 2] ?? host
      setCompany(
        name
          .split(/[-_]/)
          .map((w) => w[0].toUpperCase() + w.slice(1))
          .join(' '),
      )
    } catch {
      // ignore, user can type it
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!profile) {
      toast.error('Set up your profile first so jobs can be scored against it.')
      return
    }
    if (!title.trim() || !company.trim()) {
      toast.error('Title and company are required.')
      return
    }
    setBusy(true)
    try {
      const { job, created } = await db.insertJob({
        title: title.trim(),
        company_name: company.trim(),
        location: location.trim() || null,
        country: country.trim() || null,
        description: description.trim() || null,
        source: 'manual',
        source_url: url.trim() || null,
      })
      if (!created) {
        toast.info('This job already exists — continuing to draft.')
      }
      setStage('scoring')
      const result = await ai.scoreSingleJob(profile, job)
      await db.updateJob(job.id, {
        relevance_score: result.score,
        relevance_rationale: result.rationale,
        relevance_status: 'scored',
      })
      onAdded(job.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add job')
      setStage('form')
      setBusy(false)
    }
  }

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{stage === 'form' ? 'Add a job manually' : 'Scoring…'}</DialogTitle>
        <DialogDescription>
          {stage === 'form'
            ? 'Paste a job link or job description you found. Adwuma Wura never scrapes job boards — you paste, we process.'
            : 'Checking this job against your profile…'}
        </DialogDescription>
      </DialogHeader>
      {stage === 'form' ? (
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="job-url">Job URL (optional)</Label>
            <Input
              id="job-url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                if (!company) guessFromUrl(e.target.value)
              }}
              placeholder="https://…"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="job-title">Job title *</Label>
              <Input id="job-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Electrician, Nurse, Driver" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="job-company">Company *</Label>
              <Input id="job-company" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Acme Ltd" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="job-location">Location</Label>
              <Input id="job-location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Dubai" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="job-country">Country</Label>
              <Input id="job-country" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="UAE" />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="job-description">Job description (paste text)</Label>
            <Textarea id="job-description" rows={6} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Paste the full description here…" />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              Add & score
            </Button>
          </DialogFooter>
        </form>
      ) : (
        <div className="flex justify-center py-8">
          <Loader2 className="size-6 animate-spin" />
        </div>
      )}
    </DialogContent>
  )
}

export { scoreColor }
