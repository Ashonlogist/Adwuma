import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { FacebookIcon, InstagramIcon, LinkedinIcon } from '@/components/brand-icons'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { PageHeader } from '@/components/page-header'
import * as db from '@/lib/db'
import * as ai from '@/lib/ai'
import { dueForFollowUp, formatDate, formatRelative } from '@/lib/format'
import { APPLICATION_STATUS_META } from '@/lib/constants'
import { useAppState } from '@/hooks/use-app-state'
import type { ApplicationStatus, ApplicationWithRelations, Channel } from '@/lib/types'

const STATUSES: ApplicationStatus[] = ['sent', 'replied', 'interview', 'offer', 'rejected', 'no_response']

const CHANNEL_META: Record<Channel, { icon: React.ReactNode; label: string }> = {
  email: { icon: <Mail className="size-3" />, label: 'Email' },
  whatsapp: { icon: <MessageCircle className="size-3" />, label: 'WhatsApp' },
  linkedin: { icon: <LinkedinIcon className="size-3" />, label: 'LinkedIn' },
  facebook: { icon: <FacebookIcon className="size-3" />, label: 'Facebook' },
  instagram: { icon: <InstagramIcon className="size-3" />, label: 'Instagram' },
  sms: { icon: <MessageSquare className="size-3" />, label: 'SMS' },
  phone: { icon: <Phone className="size-3" />, label: 'Phone call' },
}

export function ApplicationsPage() {
  const { profile, refresh } = useAppState()
  const [apps, setApps] = useState<ApplicationWithRelations[]>([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | ''>('')
  const [followUpTarget, setFollowUpTarget] = useState<ApplicationWithRelations | null>(null)
  const [followUpBody, setFollowUpBody] = useState('')
  const [followUpBusy, setFollowUpBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      setApps(await db.listApplications())
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load applications')
    } finally {
      setLoading(false)
    }
  }

  async function syncReplies() {
    setSyncing(true)
    try {
      const { updated } = await db.syncGmailReplies()
      await load()
      if (updated > 0) {
        toast.success(`Marked ${updated} application${updated === 1 ? '' : 's'} as replied.`)
      } else {
        toast.info('No new replies found.')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reply sync failed')
    } finally {
      setSyncing(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const filtered = useMemo(() => {
    const rows = statusFilter ? apps.filter((a) => a.status === statusFilter) : apps
    return rows.filter((a) => a.status !== 'drafted')
  }, [apps, statusFilter])

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const a of apps) c[a.status] = (c[a.status] ?? 0) + 1
    return c
  }, [apps])

  async function setStatus(app: ApplicationWithRelations, status: ApplicationStatus) {
    await db.updateApplication(app.id, {
      status,
      sent_at: status === 'sent' ? (app.sent_at ?? new Date().toISOString()) : app.sent_at,
    })
    await load()
    await refresh()
  }

  async function draftFollowUp(app: ApplicationWithRelations) {
    if (!profile) return
    setFollowUpBusy(true)
    setFollowUpTarget(app)
    try {
      const draft = await ai.draftFollowUp(profile, app)
      setFollowUpBody(draft.body)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not draft follow-up')
      setFollowUpTarget(null)
    } finally {
      setFollowUpBusy(false)
    }
  }

  async function sendFollowUp() {
    const app = followUpTarget
    if (!app) return
    setFollowUpBusy(true)
    try {
      const dest =
        app.channel === 'email'
          ? app.contact?.email
          : app.channel === 'whatsapp' || app.channel === 'sms' || app.channel === 'phone'
            ? app.contact?.whatsapp_number
            : app.channel === 'linkedin'
              ? app.contact?.linkedin_url
              : app.channel === 'facebook'
                ? app.contact?.facebook_url
                : app.contact?.instagram_url
      if (!dest) {
        toast.error('No destination address for this channel.')
        setFollowUpBusy(false)
        return
      }
      // A follow-up goes through the queue like any other draft — human approval included.
      await db.createApplication({
        job_id: app.job_id,
        contact_id: app.contact_id,
        company_id: app.company_id,
        channel: app.channel,
        draft_subject: app.channel === 'email' ? `Following up: ${app.job?.title ?? ''}` : null,
        draft_body: followUpBody,
      })
      await db.updateApplication(app.id, { follow_up_sent_at: new Date().toISOString() })
      setFollowUpTarget(null)
      toast.success('Follow-up drafted and added to the Review & Send queue.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create follow-up')
    } finally {
      setFollowUpBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Applications Tracker"
        description="Where every outreach stands — update statuses as replies land in your inbox."
        actions={
          <div className="flex items-center gap-3">
            <StatusSummary counts={counts} />
            <Button variant="outline" size="sm" onClick={() => void syncReplies()} disabled={syncing}>
              {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              Refresh
            </Button>
          </div>
        }
      />

      <Card>
        <CardContent className="pt-6">
          <div className="mb-4 flex flex-wrap gap-1.5">
            <Button variant={statusFilter === '' ? 'default' : 'outline'} size="sm" onClick={() => setStatusFilter('')}>
              All
            </Button>
            {STATUSES.map((s) => (
              <Button key={s} variant={statusFilter === s ? 'default' : 'outline'} size="sm" onClick={() => setStatusFilter(s)}>
                {APPLICATION_STATUS_META[s].label}
                <span className="ml-1 text-xs opacity-70">{counts[s] ?? 0}</span>
              </Button>
            ))}
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="size-6 animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center">
              <ClipboardList className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                No applications here yet — send something from the Review & Send queue.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Role</TableHead>
                      <TableHead>Company</TableHead>
                      <TableHead>Channel</TableHead>
                      <TableHead>Sent</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((app) => (
                      <TrackerRow
                        key={app.id}
                        app={app}
                        onStatus={(s) => setStatus(app, s)}
                        onFollowUp={() => draftFollowUp(app)}
                      />
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-3 md:hidden">
                {filtered.map((app) => (
                  <TrackerCard
                    key={app.id}
                    app={app}
                    onStatus={(s) => setStatus(app, s)}
                    onFollowUp={() => draftFollowUp(app)}
                  />
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(followUpTarget)} onOpenChange={(o) => !o && setFollowUpTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Draft a follow-up</DialogTitle>
            <DialogDescription>
              For {followUpTarget?.job?.title ?? 'the role'} at {followUpTarget?.company?.name}. This goes to the
              Review & Send queue for your approval before anything is sent.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Follow-up message</Label>
            <Textarea value={followUpBody} onChange={(e) => setFollowUpBody(e.target.value)} rows={8} className="font-mono text-xs" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFollowUpTarget(null)}>
              Cancel
            </Button>
            <Button onClick={sendFollowUp} disabled={followUpBusy}>
              {followUpBusy && <Loader2 className="size-4 animate-spin" />}
              <Sparkles className="size-4" /> Add to queue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function StatusSummary({ counts }: { counts: Record<string, number> }) {
  const sent = counts['sent'] ?? 0
  const replied = (counts['replied'] ?? 0) + (counts['interview'] ?? 0) + (counts['offer'] ?? 0)
  const responseRate = sent + replied > 0 ? Math.round((replied / (sent + replied)) * 100) : 0
  return (
    <div className="flex items-center gap-2 text-sm">
      <Badge variant="secondary">{sent} sent</Badge>
      <Badge variant="secondary">{replied} responded</Badge>
      <Badge variant="outline" className="text-muted-foreground">
        {responseRate}% response
      </Badge>
    </div>
  )
}

function StatusPills({
  current,
  onSelect,
}: {
  current: ApplicationStatus
  onSelect: (s: ApplicationStatus) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {Object.entries(APPLICATION_STATUS_META)
        .filter(([k]) => k !== 'drafted')
        .map(([k, m]) => (
          <button
            key={k}
            onClick={() => onSelect(k as ApplicationStatus)}
            className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors ${
              current === k
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border text-muted-foreground hover:bg-accent'
            }`}
            title={`Mark as ${m.label}`}
          >
            {k === 'rejected' ? (
              <XCircle className="size-3" />
            ) : k === 'offer' ? (
              <CheckCircle2 className="size-3" />
            ) : null}
            {m.label}
          </button>
        ))}
    </div>
  )
}

function ReplyBlock({ app }: { app: ApplicationWithRelations }) {
  if (!app.last_reply_snippet) return null
  return (
    <div className="mt-1 max-w-[18rem]">
      <p className="line-clamp-2 text-xs text-muted-foreground">
        <span className="font-medium text-emerald-600">Reply:</span> {app.last_reply_snippet}
      </p>
      {app.gmail_thread_id && (
        <a
          href={`https://mail.google.com/mail/u/0/#all/${app.gmail_thread_id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-0.5 inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
        >
          View thread <ExternalLink className="size-3" />
        </a>
      )}
    </div>
  )
}

function TrackerRow({
  app,
  onStatus,
  onFollowUp,
}: {
  app: ApplicationWithRelations
  onStatus: (s: ApplicationStatus) => void
  onFollowUp: () => void
}) {
  const meta = APPLICATION_STATUS_META[app.status]
  const needsFollowUp = app.status === 'sent' && dueForFollowUp(app.sent_at, 5)
  return (
    <TableRow>
      <TableCell className="font-medium">
        <div className="flex items-center gap-1.5">
          {app.job?.title ?? 'Speculative outreach'}
          {needsFollowUp && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700">
              follow-up due
            </span>
          )}
        </div>
        <ReplyBlock app={app} />
      </TableCell>
      <TableCell>
        <span className="flex items-center gap-1 text-muted-foreground">
          <Building2 className="size-3.5" /> {app.company?.name ?? app.job?.company_name ?? '—'}
        </span>
      </TableCell>
      <TableCell>
        <Badge variant="outline" className="gap-1">
          {CHANNEL_META[app.channel]?.icon}
          {CHANNEL_META[app.channel]?.label}
        </Badge>
      </TableCell>
      <TableCell className="text-muted-foreground">
        <div className="text-sm">{app.sent_at ? formatDate(app.sent_at) : '—'}</div>
        {app.sent_at && <div className="text-xs text-muted-foreground/70">{formatRelative(app.sent_at)}</div>}
      </TableCell>
      <TableCell>
        <StatusPills current={app.status} onSelect={onStatus} />
        {needsFollowUp && (
          <Button variant="outline" size="sm" className="mt-2" onClick={onFollowUp}>
            <Sparkles className="size-3.5" /> Draft follow-up
          </Button>
        )}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1 text-xs text-muted-foreground">
          <span className="font-medium">{meta.label}</span>
        </div>
      </TableCell>
    </TableRow>
  )
}

/** Mobile: the tracker table becomes a stacked card list — no sideways scroll. */
function TrackerCard({
  app,
  onStatus,
  onFollowUp,
}: {
  app: ApplicationWithRelations
  onStatus: (s: ApplicationStatus) => void
  onFollowUp: () => void
}) {
  const needsFollowUp = app.status === 'sent' && dueForFollowUp(app.sent_at, 5)
  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium leading-snug">{app.job?.title ?? 'Speculative outreach'}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            <Building2 className="size-3" /> {app.company?.name ?? app.job?.company_name ?? '—'}
          </p>
        </div>
        {needsFollowUp && (
          <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700">
            follow-up due
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <Badge variant="outline" className="gap-1">
          {CHANNEL_META[app.channel]?.icon}
          {CHANNEL_META[app.channel]?.label}
        </Badge>
        <span>
          Sent {app.sent_at ? formatDate(app.sent_at) : '—'}
          {app.sent_at ? ` (${formatRelative(app.sent_at)})` : ''}
        </span>
      </div>

      <ReplyBlock app={app} />

      <div className="mt-3 border-t pt-3">
        <StatusPills current={app.status} onSelect={onStatus} />
        {needsFollowUp && (
          <Button variant="outline" size="sm" className="mt-2" onClick={onFollowUp}>
            <Sparkles className="size-3.5" /> Draft follow-up
          </Button>
        )}
      </div>
    </div>
  )
}
