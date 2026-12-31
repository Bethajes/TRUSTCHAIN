import { Check, FileCheck2, Lock, Scale } from 'lucide-react';
import { Badge, LinkButton } from '@/components/ui';

const STEPS = [
  { title: 'Lot prepared', by: 'Confirmed by the supplier', pay: null, done: true },
  { title: 'Quality inspection', by: 'Confirmed by the named inspector', pay: '24,000', done: true },
  { title: 'Export documents cleared', by: 'Waiting for the named inspector', pay: '18,000', done: false },
  { title: 'Goods received', by: 'Confirmed by the buyer', pay: '18,000', done: false },
];

const PARTS = [
  {
    icon: Lock,
    title: 'The money is there before work starts',
    text: 'The buyer deposits the full price into an escrow contract. No administrator can move it, and either side can check the balance at any time.',
  },
  {
    icon: FileCheck2,
    title: 'Each payment has a named witness',
    text: 'Both parties agree in advance who confirms each step. A supplier can never confirm a step that pays the supplier.',
  },
  {
    icon: Scale,
    title: 'Disagreements have an end',
    text: 'A dispute freezes the escrow. An arbitrator can only split it between the two parties, and the first decision can be appealed.',
  },
];

export default function Home() {
  return (
    <main>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
        <div>
          <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
            Sell and buy export crops without having to trust a stranger first
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted">
            TrustChain holds the payment in escrow and releases it step by step as inspections and deliveries are confirmed. Built first for
            Ethiopian coffee, sesame, teff and pulses.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <LinkButton href="/login">Start with your wallet</LinkButton>
            <LinkButton href="/discover" variant="secondary">
              Browse products
            </LinkButton>
          </div>
        </div>
        <figure className="rounded-2xl border border-line bg-panel p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold">Sidama Grade 1, 10,000 kg</p>
              <p className="text-sm text-muted">FOB Port of Djibouti</p>
            </div>
            <Badge tone="info">Active</Badge>
          </div>
          <div className="my-5 rounded-xl bg-ground p-4">
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-muted">Locked in escrow</span>
              <span className="text-muted">of 60,000 tUSD</span>
            </div>
            <p className="text-3xl font-semibold tabular-nums text-gold">36,000</p>
            <div className="mt-3 h-2 rounded-full bg-raised">
              <div className="h-2 w-[40%] rounded-full bg-brand" />
            </div>
          </div>
          <ol className="space-y-4">
            {STEPS.map((s) => (
              <li key={s.title} className="flex items-start gap-3">
                <span
                  className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full ${s.done ? 'bg-good text-ground' : 'border-2 border-line'}`}
                >
                  {s.done && <Check className="size-4" strokeWidth={3} aria-label="Done" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{s.title}</span>
                  <span className="text-sm text-muted">{s.by}</span>
                </span>
                {s.pay && <span className={`tabular-nums ${s.done ? 'text-good' : 'text-muted'}`}>{s.pay}</span>}
              </li>
            ))}
          </ol>
          <figcaption className="mt-5 text-[13px] text-muted">Example trade, for illustration.</figcaption>
        </figure>
      </section>
      <section className="border-y border-line bg-panel">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-3">
          {PARTS.map(({ icon: Icon, title, text }) => (
            <div key={title}>
              <Icon className="size-6 text-gold" aria-hidden />
              <h2 className="mt-3 text-lg font-semibold">{title}</h2>
              <p className="mt-2 text-muted">{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">What a blockchain record can and cannot tell you</h2>
          <p className="mt-3 text-muted">
            A record proves who confirmed something, when, and that a document has not changed since. It cannot prove that the person told
            the truth or that a bag holds the coffee on its label. That is why every confirmation carries a name you can judge.
          </p>
        </div>
        <div className="flex flex-col justify-center gap-3 rounded-2xl border border-line bg-panel p-6">
          <p className="font-medium">Received goods with a TrustChain QR code?</p>
          <p className="text-muted">See its origin, inspections and hand-overs. You need no account.</p>
          <div>
            <LinkButton href="/verify" variant="secondary">
              Verify a batch
            </LinkButton>
          </div>
        </div>
      </section>
    </main>
  );
}
