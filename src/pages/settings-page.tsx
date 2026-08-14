import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { PageHeader } from '@/components/page-header'
import { useAppState } from '@/hooks/use-app-state'
import { useAuth } from '@/hooks/use-auth'
import * as db from '@/lib/db'
import { isSupabaseConfigured } from '@/lib/env'
import type { RssFeedConfig, SourceConfig } from '@/lib/types'

export function SettingsPage() {
  const { config, refresh } = useAppState()
  const { isDemo, resetDemo } = useAuth()
  const [threshold, setThreshold] = useState(50)
  const [sendMethod, setSendMethod] = useState<'mailto' | 'api'>('mailto')
  const [sources, setSources] = useState<SourceConfig[]>([])
  const [adzunaCountries, setAdzunaCountries] = useState('')
  const [fetching, setFetching] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)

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

  async function fetchNow(kind: 'adzuna' | 'rss') {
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
                    {s.type === 'company_careers' && 'Periodic checks of your Target Companies career pages.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {s.enabled && s.type !== 'company_careers' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => fetchNow(s.type as 'adzuna' | 'rss')}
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
            </div>
          ))}
        </CardContent>
      </Card>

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
