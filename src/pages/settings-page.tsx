import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Mail, Plus, RefreshCw, Save, Trash2, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { PageHeader } from '@/components/page-header'
import { useAppState } from '@/hooks/use-app-state'
import { useAuth } from '@/hooks/use-auth'
import { useMonetization } from '@/hooks/use-monetization'
import * as db from '@/lib/db'
import { isSupabaseConfigured } from '@/lib/env'
import { JOB_API_SOURCES } from '@/lib/constants'
import type { Ad, AdInput, GmailAccount, MonetizationMode, PlatformEmailStatus, RssFeedConfig, SourceConfig } from '@/lib/types'

const BLANK_AD: AdInput = {
  kind: 'sponsored',
  placement: 'feed',
  title: '',
  body: '',
  cta_label: 'Learn more',
  cta_url: '',
  enabled: true,
  starts_at: null,
  ends_at: null,
  image_url: null,
  video_url: null,
}

export function SettingsPage() {
  const { config, profile, refresh } = useAppState()
  const { isDemo, resetDemo } = useAuth()
  const { mode: siteMode, refresh: refreshMonetization, trialEndsAt, isPremium } = useMonetization()
  const [modeSel, setModeSel] = useState<MonetizationMode>(siteMode)
  const [threshold, setThreshold] = useState(50)
  const [sendMethod, setSendMethod] = useState<'mailto' | 'api'>('mailto')
  const [sources, setSources] = useState<SourceConfig[]>([])
  const [adzunaCountries, setAdzunaCountries] = useState('')
  const [fetching, setFetching] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [ads, setAds] = useState<Ad[]>([])
  const [draft, setDraft] = useState<AdInput | null>(null)
  const [draftId, setDraftId] = useState<string | null>(null)
  const [savingAd, setSavingAd] = useState(false)
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [gmail, setGmail] = useState<GmailAccount | null>(null)
  const [gmailBusy, setGmailBusy] = useState(false)
  const [emailStatus, setEmailStatus] = useState<PlatformEmailStatus | null>(null)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    let alive = true
    Promise.all([db.listAds(), db.isAdmin(), db.listGmailAccount(), db.getPlatformEmailStatus()])
      .then(([rows, admin, acc, mail]) => {
        if (!alive) return
        setAds(rows)
        setIsAdmin(admin)
        setGmail(acc)
        setEmailStatus(mail)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('gmail') === 'connected') {
      toast.success('Gmail connected — outreach can now be sent from the app.')
      void db.listGmailAccount().then(setGmail).catch(() => {})
      window.history.replaceState({}, '', window.location.pathname)
    } else if (params.get('gmail') === 'error') {
      toast.error('Gmail connection was not completed. Try again.')
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [])

  useEffect(() => {
    setModeSel(siteMode)
  }, [siteMode])

  async function connectGmail() {
    setGmailBusy(true)
    try {
      const url = await db.connectGmail()
      window.location.assign(url)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start Gmail connection')
      setGmailBusy(false)
    }
  }

  async function disconnectGmail() {
    setGmailBusy(true)
    try {
      await db.disconnectGmail()
      setGmail(null)
      toast.success('Gmail disconnected.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not disconnect Gmail')
    } finally {
      setGmailBusy(false)
    }
  }

  async function sendTest() {
    const to = profile?.email
    if (!to) {
      toast.error('No email on your profile yet — add one first.')
      return
    }
    setTesting(true)
    try {
      await db.sendTestEmail(to)
      toast.success(`Test email sent to ${to} — check your inbox.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send test email')
    } finally {
      setTesting(false)
    }
  }

  async function saveMonetizationMode() {
    try {
      await db.setMonetizationMode(modeSel)
      await refreshMonetization()
      toast.success('Monetization mode updated.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update mode')
    }
  }

  useEffect(() => {
    if (!config) return
    setThreshold(config.relevance_threshold)
    setSendMethod(config.email_send_method)
    setSources(config.sources)
    const adzuna = config.sources.find((s) => s.type === 'adzuna')
    setAdzunaCountries((adzuna?.config.countries as string[] | undefined)?.join(', ') ?? '')
    setLoaded(true)
  }, [config])

  async function save() {
    setSaving(true)
    try {
      const nextSources = sources.map((s) =>
        s.type === 'adzuna'
          ? {
              ...s,
              config: {
                ...s.config,
                countries: adzunaCountries
                  .split(',')
                  .map((c) => c.trim())
                  .filter(Boolean),
              },
            }
          : s,
      )
      await db.saveAppConfig({
        relevance_threshold: threshold,
        email_send_method: sendMethod,
        sources: nextSources,
      })
      await refresh()
      toast.success('Settings saved.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save settings')
    } finally {
      setSaving(false)
    }
  }

  async function fetchNow(kind: 'adzuna' | 'rss' | 'api') {
    setFetching((f) => ({ ...f, [kind]: true }))
    try {
      const n = await db.triggerIngest(kind)
      toast.success(n > 0 ? `Fetched ${n} new job${n === 1 ? '' : 's'}.` : 'Fetched — nothing new.')
      await refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not fetch now')
    } finally {
      setFetching((f) => ({ ...f, [kind]: false }))
    }
  }

  const feedsOf = (i: number): RssFeedConfig[] =>
    (sources[i].config.feeds as RssFeedConfig[] | undefined) ?? []

  const apisOf = (i: number): string[] => (sources[i].config.apis as string[] | undefined) ?? []

  function toggleApi(i: number, key: string) {
    setSources((ss) =>
      ss.map((x, idx) => {
        if (idx !== i) return x
        const apis = apisOf(idx)
        const next = apis.includes(key) ? apis.filter((a) => a !== key) : [...apis, key]
        return { ...x, config: { ...x.config, apis: next } }
      }),
    )
  }

  function addRssFeed(i: number) {
    setSources((ss) =>
      ss.map((x, idx) =>
        idx === i
          ? { ...x, config: { ...x.config, feeds: [...feedsOf(idx), { url: '' }] } }
          : x,
      ),
    )
  }

  function updateRssFeed(i: number, fi: number, key: 'label' | 'url', value: string) {
    setSources((ss) =>
      ss.map((x, idx) =>
        idx === i
          ? {
              ...x,
              config: {
                ...x.config,
                feeds: feedsOf(idx).map((f, j) => (j === fi ? { ...f, [key]: value } : f)),
              },
            }
          : x,
      ),
    )
  }

  function removeRssFeed(i: number, fi: number) {
    setSources((ss) =>
      ss.map((x, idx) =>
        idx === i
          ? { ...x, config: { ...x.config, feeds: feedsOf(idx).filter((_, j) => j !== fi) } }
          : x,
      ),
    )
  }

  function startEdit(ad?: Ad) {
    setDraftId(ad?.id ?? null)
    setDraft(ad ? { ...ad } : { ...BLANK_AD })
  }

  async function saveAd() {
    if (!draft) return
    if (!draft.title.trim() || !draft.cta_url.trim()) {
      toast.error('Title and destination URL are required.')
      return
    }
    setSavingAd(true)
    try {
      await db.saveAd(draft, draftId ?? undefined)
      setDraft(null)
      setDraftId(null)
      const rows = await db.listAds()
      setAds(rows)
      toast.success(draftId ? 'Ad updated.' : 'Ad added.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save ad')
    } finally {
      setSavingAd(false)
    }
  }

  async function removeAd(id: string) {
    try {
      await db.deleteAd(id)
      setAds(await db.listAds())
      toast.success('Ad removed.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove ad')
    }
  }

  if (!loaded && !config) {
    return (
      <div className="space-y-6">
        <PageHeader title="Settings" />
        <Card>
          <CardContent className="py-10">
            {config === null ? (
              <p className="text-sm text-muted-foreground">
                You don't have a profile yet — set that up first.
              </p>
            ) : (
              <div className="flex justify-center">
                <Loader2 className="size-6 animate-spin" />
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Relevance threshold, sending method, and ingestion sources."
        actions={
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            <Save className="size-4" /> Save settings
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Relevance filter</CardTitle>
          <CardDescription>
            Jobs below this score are hidden from the feed by default. You can always show everything.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex w-full max-w-sm items-center gap-4">
            <Slider value={[threshold]} onValueChange={([v]) => setThreshold(v ?? 50)} min={0} max={100} step={5} className="flex-1" />
            <span className="w-12 text-right font-semibold">{threshold}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Current threshold: {config?.relevance_threshold ?? 50}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Email sending</CardTitle>
          <CardDescription>
            How "Approve & Send" delivers email outreach. Both keep you as the final human step.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <label className="flex items-center gap-3 rounded-lg border p-3">
            <input type="radio" name="send-method" checked={sendMethod === 'mailto'} onChange={() => setSendMethod('mailto')} />
            <div>
              <p className="text-sm font-medium">Your mail app (mailto)</p>
              <p className="text-xs text-muted-foreground">
                Opens your default mail client with the message pre-filled. Simplest, zero infrastructure.
              </p>
            </div>
          </label>
          <label className="flex items-center gap-3 rounded-lg border p-3 opacity-60">
            <input type="radio" name="send-method" checked={sendMethod === 'api'} onChange={() => setSendMethod('api')} disabled />
            <div>
              <p className="text-sm font-medium">Transactional email API (Resend / Postmark)</p>
              <p className="text-xs text-muted-foreground">
                In-app sending from your own verified domain. Needs an API key — coming when you connect a backend.
              </p>
            </div>
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Gmail inbox connection</CardTitle>
          <CardDescription>
            Connect your Gmail and outreach is sent straight from your own account — no leaving the app. Your
            replies are watched, so the Tracker flips to "replied" on its own.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {gmail ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Mail className="size-4 text-emerald-600" />
                <div>
                  <p className="text-sm font-medium">{gmail.email}</p>
                  <p className="text-xs text-muted-foreground">
                    Sending &amp; reply-tracking are on. The 30-minute sync keeps your Tracker current.
                  </p>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => void disconnectGmail()} disabled={gmailBusy}>
                {gmailBusy && <Loader2 className="size-4 animate-spin" />}
                <Unplug className="size-4" /> Disconnect
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {isDemo
                  ? 'Gmail connection works in the live app (Supabase mode) — not in demo mode.'
                  : 'Sign in with Google to allow Adwuma to send and read your own email. Only your connected account is touched.'}
              </p>
              <Button size="sm" onClick={() => void connectGmail()} disabled={gmailBusy || isDemo}>
                {gmailBusy && <Loader2 className="size-4 animate-spin" />}
                <Mail className="size-4" /> Connect Gmail
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Platform email (your domain)</CardTitle>
          <CardDescription>
            Adwuma's own mail — welcome messages, subscription receipts, and alerts — sent from your
            domain. Outreach to companies still goes from each user's Gmail.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {emailStatus?.configured ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Badge className="gap-1 border-emerald-500/30 bg-emerald-500/15 text-emerald-600">
                  <Mail className="size-3" /> Connected
                </Badge>
                <span className="text-sm text-muted-foreground">sends from {emailStatus.from}</span>
              </div>
              <Button variant="outline" size="sm" onClick={() => void sendTest()} disabled={testing}>
                {testing && <Loader2 className="size-4 animate-spin" />}
                Send test email
              </Button>
            </div>
          ) : (
            <div className="space-y-2 text-sm">
              <p className="text-xs text-muted-foreground">
                {emailStatus?.reason ?? 'Not configured yet.'} Add the <code className="rounded bg-muted px-1">RESEND_API_KEY</code>{' '}
                and <code className="rounded bg-muted px-1">RESEND_FROM</code> secrets to enable welcome emails, payment
                receipts, and alerts from your own domain.
              </p>
              {profile?.email && !isDemo && (
                <Button variant="outline" size="sm" onClick={() => void sendTest()} disabled={testing}>
                  {testing && <Loader2 className="size-4 animate-spin" />}
                  Send test email
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ingestion sources</CardTitle>
          <CardDescription>
            Only official APIs, public feeds, and your own company career pages. No scraping.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {sources.map((s, i) => (
            <div key={s.type} className="rounded-lg border p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium">{s.label}</p>
                    <Badge variant="secondary">{s.type}</Badge>
                  </div>
                  {s.type === 'adzuna' && (
                    <div className="mt-2 flex max-w-sm flex-col gap-1.5">
                      <Label className="text-xs text-muted-foreground">Country codes (Adzuna ISO codes, comma separated)</Label>
                      <Input
                        value={adzunaCountries}
                        onChange={(e) => setAdzunaCountries(e.target.value)}
                        placeholder="ae, sa, qa, pl, ca, gb"
                      />
                    </div>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {s.type === 'adzuna' &&
                      'Official Adzuna API. Your app_id/app_key live in the Edge Function environment.'}
                    {s.type === 'rss' && 'Public RSS/XML feeds from job portals and company career pages.'}
                    {s.type === 'api' && 'Free public job APIs — no key needed. Checked ones are fetched each cycle.'}
                    {s.type === 'company_careers' && 'Periodic checks of your Target Companies career pages.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {s.enabled && s.type !== 'company_careers' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => fetchNow(s.type as 'adzuna' | 'rss' | 'api')}
                      disabled={Boolean(fetching[s.type])}
                    >
                      {fetching[s.type] ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <RefreshCw className="size-4" />
                      )}
                      Fetch now
                    </Button>
                  )}
                  <Switch
                    checked={s.enabled}
                    onCheckedChange={(v) =>
                      setSources((ss) => ss.map((x, idx) => (idx === i ? { ...x, enabled: v } : x)))
                    }
                  />
                </div>
              </div>
              {s.type === 'rss' && (
                <div className="mt-3 space-y-2 border-t pt-3">
                  {feedsOf(i).map((f, fi) => (
                    <div key={fi} className="flex items-end gap-2">
                      <div className="w-40 space-y-1">
                        <Label className="text-xs text-muted-foreground">Label</Label>
                        <Input
                          value={f.label ?? ''}
                          onChange={(e) => updateRssFeed(i, fi, 'label', e.target.value)}
                          placeholder="e.g. Dubizzle careers"
                        />
                      </div>
                      <div className="flex-1 space-y-1">
                        <Label className="text-xs text-muted-foreground">Feed URL</Label>
                        <Input
                          value={f.url}
                          onChange={(e) => updateRssFeed(i, fi, 'url', e.target.value)}
                          placeholder="https://example.com/careers/feed.xml"
                        />
                      </div>
                      <Button type="button" variant="ghost" size="icon" onClick={() => removeRssFeed(i, fi)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm" onClick={() => addRssFeed(i)}>
                    <Plus className="size-4" /> Add feed
                  </Button>
                </div>
              )}
              {s.type === 'api' && (
                <div className="mt-3 space-y-1.5 border-t pt-3">
                  {JOB_API_SOURCES.map((api) => {
                    const on = apisOf(i).includes(api.key)
                    return (
                      <label
                        key={api.key}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 transition-colors hover:bg-background/60"
                      >
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={on}
                          onChange={() => toggleApi(i, api.key)}
                        />
                        <span className="text-sm font-medium">{api.label}</span>
                        <span className="text-xs text-muted-foreground">{api.note}</span>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {isAdmin !== false && (
        <Card>
          <CardHeader>
            <CardTitle>Monetization</CardTitle>
            <CardDescription>
              Choose the whole app's money model. Sponsored slots always carry an explicit "Sponsored" badge.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border bg-muted/30 p-4">
              <p className="text-sm font-medium">Monetization model</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                One button flips the entire app for every user. Changes apply immediately.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {(
                  [
                    ['free', 'Totally free', 'Everything open, no prompts.'],
                    ['donation', 'Donation', 'Everything free, voluntary GHS 5 support prompt.'],
                    ['freemium', 'Freemium', 'Free + AI features gated behind GHS 5 (30-day window, 7-day trial).'],
                    ['paywall', 'Full paywall', 'Entire app behind GHS 5 (30-day window, 7-day trial).'],
                  ] as Array<[MonetizationMode, string, string]>
                ).map(([value, label, hint]) => (
                  <label
                    key={value}
                    className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                      modeSel === value ? 'border-primary bg-background' : 'hover:bg-background/60'
                    }`}
                  >
                    <input
                      type="radio"
                      name="monetization-mode"
                      className="sr-only"
                      checked={modeSel === value}
                      onChange={() => setModeSel(value)}
                    />
                    <p className="text-sm font-medium">{label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
                  </label>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <Button size="sm" onClick={() => void saveMonetizationMode()} disabled={modeSel === siteMode}>
                  Apply model
                </Button>
                <span className="text-xs text-muted-foreground">Current: {siteMode}</span>
              </div>
              {isPremium && (
                <p className="mt-2 rounded-md border border-dashed bg-background/50 p-2 text-xs text-muted-foreground">
                  Your account is covered by the 7-day trial
                  {trialEndsAt ? ` (ends ${new Date(trialEndsAt).toLocaleDateString()})` : ''}
                  , so gates stay open for you — the change applies to free users past their trial. Sign in with a
                  fresh account to see the paywall exactly as users will.
                </p>
              )}
              {!isPremium && siteMode !== 'free' && siteMode !== 'donation' && (
                <p className="mt-2 rounded-md border border-dashed bg-background/50 p-2 text-xs text-muted-foreground">
                  This mode is now live for every user — free accounts past their trial see the gates.
                </p>
              )}
            </div>

            <div className="space-y-3">
              {ads.length === 0 && (
                <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                  No ad slots yet. Add one to start selling space to sponsors.
                </p>
              )}
              {ads.map((ad) => (
                <div key={ad.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium">{ad.title}</p>
                      <Badge variant="secondary">{ad.placement}</Badge>
                      {!ad.enabled && <Badge variant="outline">paused</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {ad.cta_label} → {ad.cta_url}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => startEdit(ad)}>
                      Edit
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => void removeAd(ad.id)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            {draft ? (
              <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
                <p className="text-sm font-medium">{draftId ? 'Edit sponsored slot' : 'New sponsored slot'}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs text-muted-foreground">Title</Label>
                    <Input
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      placeholder="e.g. Certification or training you completed"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs text-muted-foreground">Body (one short line)</Label>
                    <Textarea
                      value={draft.body ?? ''}
                      onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                      rows={2}
                      placeholder="What the sponsor offers, in a single honest sentence."
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">CTA label</Label>
                    <Input
                      value={draft.cta_label}
                      onChange={(e) => setDraft({ ...draft, cta_label: e.target.value })}
                      placeholder="Learn more"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Destination URL</Label>
                    <Input
                      value={draft.cta_url}
                      onChange={(e) => setDraft({ ...draft, cta_url: e.target.value })}
                      placeholder="https://sponsor.example.com/apply"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Placement</Label>
                    <select
                      value={draft.placement}
                      onChange={(e) => setDraft({ ...draft, placement: e.target.value as AdInput['placement'] })}
                      className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      <option value="feed">Job feed (card)</option>
                      <option value="sidebar">Sidebar (banner)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Image URL</Label>
                    <Input
                      value={draft.image_url ?? ''}
                      onChange={(e) => setDraft({ ...draft, image_url: e.target.value.trim() || null })}
                      placeholder="https://sponsor.example.com/banner.jpg"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Video URL (muted, loops)</Label>
                    <Input
                      value={draft.video_url ?? ''}
                      onChange={(e) => setDraft({ ...draft, video_url: e.target.value.trim() || null })}
                      placeholder="https://sponsor.example.com/spot.mp4"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch checked={draft.enabled} onCheckedChange={(v) => setDraft({ ...draft, enabled: v })} />
                    Enabled
                  </label>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Button size="sm" onClick={() => void saveAd()} disabled={savingAd}>
                    {savingAd && <Loader2 className="size-4 animate-spin" />}
                    <Save className="size-4" /> {draftId ? 'Save changes' : 'Add ad'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={() => startEdit()}>
                <Plus className="size-4" /> Add sponsored slot
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              You get paid directly by sponsors (PayPal, Wise, bank transfer, or a Stripe Payment Link) — no
              platform account needed for sponsored slots. AdSense and affiliate links are reserved in the
              data model but need public pages + traffic and their own signup/payout accounts.
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Backend</CardTitle>
          <CardDescription>How the app is connected.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <Badge variant={isDemo ? 'secondary' : 'outline'}>{isDemo ? 'demo mode' : 'supabase'}</Badge>
            <span className="text-muted-foreground">
              {isDemo
                ? 'All data lives in your browser. Connect Supabase for real persistence, auth and Edge Functions.'
                : 'Connected to Supabase. AI runs through Edge Functions.'}
            </span>
          </div>
          {isDemo && (
            <>
              <p className="text-xs text-muted-foreground">
                Add <code className="rounded bg-muted px-1">VITE_SUPABASE_URL</code> and{' '}
                <code className="rounded bg-muted px-1">VITE_SUPABASE_ANON_KEY</code> to{' '}
                <code className="rounded bg-muted px-1">.env</code>, apply the migration in{' '}
                <code className="rounded bg-muted px-1">supabase/migrations</code>, deploy the Edge Functions,
                and the app switches to live mode automatically.
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={resetDemo}>
                  Reset demo data
                </Button>
                <Button variant="outline" size="sm" disabled={!isSupabaseConfigured()}>
                  Refresh connection
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
