import { Link } from 'react-router-dom'
import { Send, Sparkles, Search, Eye, ShieldCheck, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ThemeToggle } from '@/components/theme-toggle'

const features = [
  {
    icon: Search,
    title: 'Curated job discovery',
    body: 'A tailored job feed for Ghanaian job seekers, with visa-sponsorship flags on the roles that offer them.',
  },
  {
    icon: Sparkles,
    title: 'AI-drafted applications',
    body: 'Turn your profile and a job description into a polished application or follow-up in seconds — then review before sending.',
  },
  {
    icon: Send,
    title: 'Review & send',
    body: 'Keep every outgoing message in one review queue and send it straight from your own Gmail when you are ready.',
  },
  {
    icon: Eye,
    title: 'Reply tracking',
    body: 'Your application tracker updates automatically when employers reply, so you never lose the thread.',
  },
]

export function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Send className="size-4" />
            </div>
            <span className="text-base font-semibold tracking-tight">Adwuma Wura</span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild size="sm">
              <Link to="/auth">Sign in</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto w-full max-w-5xl px-4 pb-16 pt-16 text-center sm:pt-24">
          <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border bg-muted/40 px-4 py-1.5 text-sm text-muted-foreground">
            <ShieldCheck className="size-4 text-emerald-500" />
            Built for job seekers in Ghana &amp; beyond
          </div>
          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-6xl">
            Adwuma Wura
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-xl font-medium text-foreground/90">
            Your personal job-search assistant
          </p>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">
            Adwuma Wura finds relevant job openings for you, flags the ones that may offer
            visa sponsorship, drafts human, tailored applications, and sends and tracks them
            from your own Gmail — all in one workspace.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="lg">
              <Link to="/auth">
                Get started free
                <ArrowRight className="ml-2 size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link to="/auth">Sign in</Link>
            </Button>
          </div>
        </section>

        <section className="mx-auto w-full max-w-5xl px-4 pb-16">
          <div className="rounded-xl border bg-card p-6 sm:p-8">
            <h2 className="text-xl font-semibold">What is Adwuma Wura?</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Adwuma Wura is a job-search assistant for job seekers in Ghana and beyond. Its
              purpose is simple: help you find the right openings, spot the ones that may
              offer visa sponsorship, and apply well — without sending a single message you
              haven't reviewed. It curates relevant jobs into one feed, turns your profile
              and a job description into a polished, human application, and sends it from
              your own Gmail account. Adwuma Wura then tracks the thread and lets you know
              when an employer replies.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              You stay in control: nothing is ever sent without your approval, and you can
              disconnect your Gmail account at any time.
            </p>
          </div>
        </section>

        <section className="mx-auto w-full max-w-5xl px-4 pb-16">
          <div className="grid gap-4 sm:grid-cols-2">
            {features.map((f) => (
              <div key={f.title} className="rounded-xl border bg-card p-6">
                <div className="mb-3 flex size-10 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <f.icon className="size-5" />
                </div>
                <h2 className="text-lg font-semibold">{f.title}</h2>
                <p className="mt-1.5 text-sm text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t bg-muted/30">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground sm:flex-row">
          <span>© {new Date().getFullYear()} Adwuma Wura</span>
          <div className="flex items-center gap-4">
            <a
              href="/privacy.html"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground"
            >
              Privacy Policy
            </a>
            <a
              href="mailto:aaronashong111@gmail.com"
              className="hover:text-foreground"
            >
              Contact
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}
