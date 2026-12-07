import { useState } from 'react'
import { ChevronDown, EyeOff, HardDrive, ShieldCheck, Trash2 } from 'lucide-react'
import { Logo } from '../common/Logo'
import { UploadDropzone } from './UploadDropzone'
import { FEATURES } from './features'
import { APP_NAME } from '../../config'
import { cn } from '../../utils/cn'

const YEAR = new Date().getFullYear()

export function LandingPage() {
  return (
    <div className="min-h-full bg-bg">
      <Navbar />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <Privacy />
        <Faq />
      </main>
      <Footer />
    </div>
  )
}

function Navbar() {
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/85 backdrop-blur">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5" aria-label="Main">
        <a href="#top" aria-label={`${APP_NAME} home`}>
          <Logo />
        </a>
        <ul className="hidden items-center gap-7 text-sm text-muted md:flex">
          <li><a className="hover:text-ink" href="#features">Features</a></li>
          <li><a className="hover:text-ink" href="#how-it-works">How it works</a></li>
          <li><a className="hover:text-ink" href="#privacy">Privacy</a></li>
          <li><a className="hover:text-ink" href="#faq">FAQ</a></li>
        </ul>
        <a
          href="#top"
          className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
        >
          Open a PDF
        </a>
      </nav>
    </header>
  )
}

function Hero() {
  return (
    <section id="top" className="mx-auto max-w-6xl scroll-mt-20 px-5 pt-14 pb-20 sm:pt-20">
      <div className="mx-auto max-w-3xl text-center">
        <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Free forever · No sign-up · No watermark
        </p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
          Edit your PDFs. <span className="text-accent">Move beyond limitations.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-pretty text-muted">
          Edit text, reposition signatures, organise documents, and download your PDFs — completely free.
        </p>
      </div>
      <div className="mx-auto mt-10 max-w-3xl">
        <UploadDropzone />
      </div>
    </section>
  )
}

function SectionHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold text-accent">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight text-balance">{title}</h2>
      {children && <p className="mt-3 text-pretty text-muted">{children}</p>}
    </div>
  )
}

function Features() {
  return (
    <section id="features" className="scroll-mt-20 border-t border-line bg-surface py-20">
      <div className="mx-auto max-w-6xl px-5">
        <SectionHeading eyebrow="Features" title="Everything you need for everyday documents" />
        <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, description, available }) => (
            <li key={title} className="bg-surface p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <h3 className="font-semibold">{title}</h3>
                {!available && (
                  <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-muted">
                    Coming soon
                  </span>
                )}
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted">{description}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

const STEPS = [
  { title: 'Open your PDF', body: 'Drop a file or browse. It opens instantly in your browser.' },
  { title: 'Make your changes', body: 'Add text, place a signature or stamp, annotate and organise pages.' },
  { title: 'Download for free', body: 'Get your edited PDF right away. No account, no watermark, no payment.' },
]

function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 py-20">
      <div className="mx-auto max-w-6xl px-5">
        <SectionHeading eyebrow="How it works" title="Three steps, no detours" />
        <ol className="mt-12 grid gap-6 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="rounded-2xl border border-line bg-surface p-6">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white">
                {i + 1}
              </span>
              <h3 className="mt-4 font-semibold">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

const PRIVACY_POINTS = [
  {
    icon: HardDrive,
    title: 'Processed on your device',
    body: 'Opening, viewing and editing happen in your browser. Your document is not sent to our servers.',
  },
  {
    icon: Trash2,
    title: 'Nothing is kept',
    body: 'We do not store your files. Closing the document releases it from memory.',
  },
  {
    icon: EyeOff,
    title: 'No tracking of content',
    body: 'Document contents, signatures and stamps never appear in logs or analytics.',
  },
  {
    icon: ShieldCheck,
    title: 'Hardened PDF handling',
    body: 'Files are checked before opening, and scripts embedded in PDFs are never executed.',
  },
]

function Privacy() {
  return (
    <section id="privacy" className="scroll-mt-20 border-y border-line bg-surface py-20">
      <div className="mx-auto max-w-6xl px-5">
        <SectionHeading eyebrow="Privacy & security" title="Your documents stay yours">
          Contracts, IDs and signed letters are sensitive. The editor is built so that they never need to leave your computer.
        </SectionHeading>
        <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {PRIVACY_POINTS.map(({ icon: Icon, title, body }) => (
            <li key={title}>
              <Icon className="h-6 w-6 text-accent" />
              <h3 className="mt-3 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

const FAQS = [
  {
    q: 'Is it really free?',
    a: 'Yes. There is no subscription, no premium tier, no download limit and no watermark. You never need an account to edit or download.',
  },
  {
    q: 'Are my files uploaded anywhere?',
    a: 'No. Your PDF is read and processed by your own browser. If a future optional feature (such as server-based text recognition) needs a server, it will say so clearly and ask before sending anything.',
  },
  {
    q: 'Is a signature placed here a legally valid digital signature?',
    a: 'A signature you draw or upload is placed as an image — a visual signature. It is not a cryptographic digital signature and does not prove who signed the document. Only place signatures and stamps you are authorised to use.',
  },
  {
    q: 'Can I edit the existing text in my PDF?',
    a: 'Often, yes — when the PDF contains real text. Exact fonts are not always available inside a PDF, so we will use the closest match and tell you when we do. Scanned documents are images and need text recognition (OCR) first.',
  },
  {
    q: 'What files can I open?',
    a: 'Any standard PDF up to 200 MB, including password-protected files if you know the password. Very large documents depend on your device’s available memory.',
  },
]

function Faq() {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <section id="faq" className="scroll-mt-20 py-20">
      <div className="mx-auto max-w-3xl px-5">
        <SectionHeading eyebrow="FAQ" title="Frequently asked questions" />
        <ul className="mt-10 divide-y divide-line rounded-2xl border border-line bg-surface">
          {FAQS.map((item, i) => {
            const isOpen = open === i
            return (
              <li key={item.q}>
                <h3>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-medium"
                  >
                    {item.q}
                    <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted transition-transform', isOpen && 'rotate-180')} />
                  </button>
                </h3>
                {isOpen && <p className="px-5 pb-5 text-sm leading-relaxed text-muted">{item.a}</p>}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-muted sm:flex-row">
        <Logo />
        <p>Free PDF editing in your browser. No accounts, no watermarks, no paywalls.</p>
        <p>© {YEAR} {APP_NAME}</p>
      </div>
    </footer>
  )
}
