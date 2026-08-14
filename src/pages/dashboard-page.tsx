import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Briefcase,
  Inbox,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { useAppState } from '@/hooks/use-app-state'
import * as db from '@/lib/db'
import { dueForFollowUp } from '@/lib/format'
import { APPLICATION_STATUS_META } from '@/lib/constants'
import type { ApplicationWithRelations } from '@/lib/types'

export function DashboardPage() {
  const { profile, config, loaded } = useAppState()
  const [apps, setApps] = useState<ApplicationWithRelations[]>([])
  const [jobsCount, setJobsCount] = useState(0)
  const [draftsCount, setDraftsCount] = useState(0)
  const [targetsCount, setTargetsCount] = useState(0)

  useEffect(() => {
    void (async () => {
      const [all, jobs, targets] = await Promise.all([
        db.listApplications(),
        db.listJobs({ status: 'active' }),
        db.listTargetCompanies(),
      ])
      setApps(all)
      setDraftsCount(all.filter((a) => a.status === 'drafted').length)
      setJobsCount(
        jobs.filter((j) => (j.relevance_score ?? 0) >= (config?.relevance_threshold ?? 50)).length,
      )
      setTargetsCount(targets.length)
    })()
  }, [config])

  const stats = useMemo(() => {
    const sent = apps.filter((a) => a.status === 'sent').length
    const replied =
      apps.filter((a) => ['replied', 'interview', 'offer'].includes(a.status)).length
    const interviews = apps.filter((a) => a.status === 'interview').length
    const offers = apps.filter((a) => a.status === 'offer').length
    const followUpsDue = apps.filter(
      (a) => a.status === 'sent' && dueForFollowUp(a.sent_at, 5),
    ).length
    const responseRate = sent + replied > 0 ? Math.round((replied / (sent + replied)) * 100) : 0
    return { sent, replied, interviews, offers, followUpsDue, responseRate }
  }, [apps])

  if (!loaded) return null

  return (
    <div className="space-y-6">
      <PageHeader
        title={profile?.full_name ? `Salam, ${profile.full_name.split(' ')[0]}` : 'Welcome to Adwuma Wura'}
        description="A calm queue of well-matched, well-drafted opportunities. You review, you send."
      />

      {!profile?.full_name && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="font-medium">Let's set up your profile first</p>
              <p className="text-sm text-muted-foreground">
                Everything — scoring, contacts, drafting — personalizes against it.
              </p>
            </div>
            <Button asChild>
              <Link to="/profile">
                Set up profile <ArrowRight className="size-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="In review queue" value={draftsCount} icon={<Inbox className="size-4" />} to="/queue" />
        <StatCard label="Matched jobs" value={jobsCount} icon={<Briefcase className="size-4" />} to="/jobs" />
        <StatCard label="Applications sent" value={stats.sent} icon={<TrendingUp className="size-4" />} to="/applications" />
        <StatCard label="Target companies" value={targetsCount} icon={<Target className="size-4" />} to="/targets" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Response activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {['sent', 'replied', 'interview', 'offer', 'rejected', 'no_response'].map((s) => {
              const count = apps.filter((a) => a.status === s).length
              const meta = APPLICATION_STATUS_META[s]
              return (
                <div key={s} className="flex items-center gap-3 text-sm">
                  <span className={`size-2 rounded-full ${meta.dot}`} />
                  <span className="flex-1 text-muted-foreground">{meta.label}</span>
                  <span className="font-medium">{count}</span>
                </div>
              )
            })}
            <div className="mt-3 flex items-center justify-between border-t pt-3">
              <span className="text-sm text-muted-foreground">Response rate</span>
              <Badge variant="outline" className="text-emerald-600">
                {stats.responseRate}%
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Follow-ups due</span>
              <Badge variant={stats.followUpsDue > 0 ? 'secondary' : 'outline'}>
                {stats.followUpsDue}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Suggested next</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <NextAction
              done={draftsCount === 0}
              label={draftsCount ? `Review ${draftsCount} drafted message(s)` : 'Queue is clear'}
              hint="Everything is drafted by AI and sent by you."
              to="/queue"
            />
            <NextAction
              done={jobsCount === 0 && false}
              label="Browse the job feed"
              hint="Add jobs or wait for the next ingestion run, then match a contact."
              to="/jobs"
            />
            <NextAction
              done={stats.followUpsDue === 0}
              label={stats.followUpsDue ? `Draft follow-ups for ${stats.followUpsDue} application(s)` : 'No follow-ups due'}
              hint="Polite nudges for sent-but-unanswered outreach."
              to="/applications"
            />
            <NextAction
              done={false}
              label="Add target companies"
              hint="Companies worth a direct, speculative note."
              to="/targets"
            />
          </CardContent>
        </Card>
      </div>

      {apps.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Sparkles className="size-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              No applications yet. Head to the job feed, pick a good match, and draft your first outreach.
            </p>
            <Button asChild variant="outline">
              <Link to="/jobs">
                <Briefcase className="size-4" /> Go to job feed
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function StatCard({
  label,
  value,
  icon,
  to,
}: {
  label: string
  value: number
  icon: React.ReactNode
  to: string
}) {
  return (
    <Link to={to}>
      <Card className="transition-colors hover:bg-accent/40">
        <CardContent className="flex items-center gap-3 py-4">
          <div className="flex size-9 items-center justify-center rounded-md bg-muted text-muted-foreground">
            {icon}
          </div>
          <div>
            <p className="text-2xl font-semibold leading-none">{value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{label}</p>
          </div>
        </CardContent>
      </Card>
    </Link>
  )
}

function NextAction({
  done,
  label,
  hint,
  to,
}: {
  done: boolean
  label: string
  hint: string
  to: string
}) {
  return (
    <Link
      to={to}
      className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-accent/40"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {label} {done && <Badge variant="outline" className="ml-1 text-emerald-600">done</Badge>}
        </p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  )
}
