import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Wrench } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/use-auth'
import { ThemeToggle } from '@/components/theme-toggle'
import { isSupabaseConfigured } from '@/lib/env'
import { toast } from 'sonner'

export function AuthPage() {
  const { isDemo, signIn, signUp, userId, loading } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  if (!isDemo && !loading && userId) return <Navigate to="/" replace />

  if (isDemo || !isSupabaseConfigured()) {
    return (
      <div className="relative flex min-h-screen items-center justify-center bg-background p-4">
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>
        <Card className="w-full max-w-sm">
          <CardHeader className="items-center text-center">
            <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Wrench className="size-5" />
            </div>
            <CardTitle className="text-xl">Adwuma Wura</CardTitle>
            <CardDescription>
              You are running in demo mode with sample data. To connect Supabase, add
              <code className="mx-1 rounded bg-muted px-1">VITE_SUPABASE_URL</code> and
              <code className="mx-1 rounded bg-muted px-1">VITE_SUPABASE_ANON_KEY</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button onClick={() => navigate('/')}>Continue in demo mode</Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      if (tab === 'signin') {
        await signIn(email, password)
        navigate('/')
      } else {
        await signUp(email, password)
        toast.success('Account created — please check your email to confirm.')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background p-4">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Wrench className="size-5" />
          </div>
          <CardTitle className="text-xl">Adwuma Wura</CardTitle>
          <CardDescription>Sign in to your job outreach workspace</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <div className="flex gap-2">
              <Button
                type="button"
                variant={tab === 'signin' ? 'default' : 'outline'}
                size="sm"
                className="flex-1"
                onClick={() => setTab('signin')}
              >
                Sign in
              </Button>
              <Button
                type="button"
                variant={tab === 'signup' ? 'default' : 'outline'}
                size="sm"
                className="flex-1"
                onClick={() => setTab('signup')}
              >
                Create account
              </Button>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
              />
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? 'Please wait…' : tab === 'signin' ? 'Sign in' : 'Create account'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
