import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle,
  Flame,
  Wheelchair,
  ShieldCheck,
  ClockCountdown,
  EnvelopeOpen,
  GitBranch,
  CloudArrowUp,
  Cpu,
  Database,
  WarningCircle,
  Sparkle,
  UsersThree,
  CaretDown,
} from '@phosphor-icons/react';
import { useAuth } from '@/lib/auth';
import { Badge, Button, Card, ShaadiLogo } from '@/components/ui/primitives';
import { AnimatedNumber, SF_EASE, SF_SPRING, StatusPulse } from '@/components/motion/MotionPrimitives';
import { apiFetch } from '@/lib/api';

const BASE_EASE = [0.22, 1, 0.36, 1] as const;

function WordRevealTagline({ text }: { text: string }) {
  const words = text.split(' ');
  const [visibleCount, setVisibleCount] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setVisibleCount(words.length);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    let rafId = 0;
    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight;
        const progress = Math.min(1, Math.max(0, (vh * 0.85 - rect.top) / (vh * 0.45)));
        setVisibleCount(Math.round(progress * words.length));
      });
    };
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          window.addEventListener('scroll', onScroll, { passive: true });
          onScroll();
        }
      },
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(rafId);
    };
  }, [words.length]);

  return (
    <div ref={containerRef} className="max-w-[740px] mx-auto text-center">
      <p className="heading-3 text-[#1C1917] leading-tight">
        {words.map((word, idx) => (
          <span
            key={idx}
            style={{
              opacity: idx < visibleCount ? 1 : 0.22,
              transition: 'opacity 500ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="inline-block mr-[0.28em]"
          >
            {word}
          </span>
        ))}
      </p>
    </div>
  );
}

export function LandingPage() {
  const { enterDemo, authMode } = useAuth();
  const navigate = useNavigate();
  const [entering, setEntering] = useState<'organizer' | 'coordinator' | null>(null);
  const [lateIncluded, setLateIncluded] = useState(false);
  const [protectDraught, setProtectDraught] = useState(true);
  const [demoInviteToken, setDemoInviteToken] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeAwsNode, setActiveAwsNode] = useState<'amplify' | 'sfn' | 'lambda' | 'data'>('sfn');

  useEffect(() => {
    apiFetch<{ invites: Array<{ demo_plain_token: string }> }>('/public/demo-invites')
      .then((res) => {
        if (res.invites?.[0]?.demo_plain_token) {
          setDemoInviteToken(res.invites[0].demo_plain_token);
        }
      })
      .catch(() => {});
  }, []);

  const launchDemo = async (role: 'organizer' | 'coordinator') => {
    if (authMode === 'cognito') {
      navigate('/login');
      return;
    }
    setEntering(role);
    try {
      await enterDemo(role);
      navigate(role === 'coordinator' ? '/coordinator' : '/app');
    } catch {
      navigate('/login');
    } finally {
      setEntering(null);
    }
  };

  // Interactive landing-page constraint preview (deterministic!)
  const previewTables = [
    {
      id: 'W-01',
      label: 'W-01 Hearth',
      zone: 'Warm · Accessible',
      cap: 10,
      guests: lateIncluded
        ? ['Dadi ji (WC)', 'Nana ji (Warm)', 'Savitri Bhatia (WC, Late)', 'Harpreet Bhatia (Late)', 'Gurpreet Bhatia (Late)', 'Kabir Bhatia (Late)', 'Meera Mom', 'Meera Dad']
        : ['Dadi ji (WC)', 'Nana ji (Warm)', 'Meera Mom', 'Meera Dad', 'Asha Aunt', 'Ramesh Uncle'],
      highlight: lateIncluded,
    },
    {
      id: 'C-02',
      label: 'C-02 Royal',
      zone: 'Heated Center',
      cap: 12,
      guests: protectDraught
        ? ['Dada ji (76)', 'Kamla ji (72)', 'Rajesh Uncle', 'Sunita Aunt', 'Vikram Mom', 'Vikram Dad', 'Ananya', 'Rohan']
        : ['Rajesh Uncle', 'Sunita Aunt', 'Vikram Mom', 'Vikram Dad', 'Ananya', 'Rohan'],
      highlight: false,
    },
    {
      id: 'E-05',
      label: 'E-05 Garden Door',
      zone: 'Draught Zone',
      cap: 10,
      guests: protectDraught
        ? ['Kabir (Friend)', 'Tanvi (Friend)', 'Arjun (Colleague)', 'Neha (Colleague)', 'Kunal (Friend)', 'Pooja (Friend)']
        : ['Dada ji (76) ⚠', 'Kamla ji (72) ⚠', 'Kabir (Friend)', 'Tanvi (Friend)', 'Arjun (Colleague)', 'Neha (Colleague)'],
      warning: !protectDraught,
    },
  ];

  const faqs = [
    {
      q: 'How is ShaadiFlow different from a traditional seating chart website?',
      a: 'Traditional seating tools focus on arranging chairs after RSVPs arrive manually. ShaadiFlow handles the complete loop: personalized household invitations, multi-event ranked time-slot preferences, winter environmental zones (warmth, draughts, wheelchair pathways), and deterministic re-optimization when families respond late.',
    },
    {
      q: 'Does an LLM make the seating decisions?',
      a: 'No. Hard constraints — table capacity, wheelchair-accessible pathways, keep-apart conflict pairs, and locked seats — are enforced strictly by a deterministic constraint-based solver written in TypeScript. No probabilistic model can ever silently violate a hard rule.',
    },
    {
      q: 'How do AWS Amplify, Step Functions, and Lambda fit together?',
      a: 'AWS Amplify hosts the React frontend with security headers. AWS Step Functions orchestrates the 10-stage optimization state machine (validate guests, check feasibility, balance slots, optimize seating, validate rules, save draft, notify organizer). Modular AWS Lambda functions execute each stage with retries and Catch error handling.',
    },
    {
      q: 'Can one household view or edit another household’s RSVP link?',
      a: 'No. Every household receives a cryptographically random token stored only as a SHA-256 hash. Both the API route and the RSVP Lambda strictly verify token ownership and reject any cross-household guest modification.',
    },
    {
      q: 'What happens when a family confirms at the last minute?',
      a: 'ShaadiFlow preserves locked seats and unaffected confirmed arrangements, inserts the late family into the closest valid slot and table zone, explains every single change in a before-and-after diff, and waits for organizer approval before publishing to coordinators.',
    },
    {
      q: 'Is the AWS pipeline live or local in this demo?',
      a: 'This workspace ships with real AWS SAM IaC (aws/template.yaml), a real Step Functions ASL definition, and modular Lambda handlers. When AWS credentials are unset, the exact state machine runs through a transparent local execution runner so judges can inspect every transition without cloud charges.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#1C1917]">
      {/* Floating compact top nav */}
      <header className="sticky top-0 z-40 px-4 pt-4">
        <div className="mx-auto max-w-6xl rounded-2xl border border-[#E5DDD0] bg-white/85 backdrop-blur-md px-4 sm:px-6 h-14 flex items-center justify-between shadow-[0_2px_10px_rgba(28,25,23,0.04)]">
          <ShaadiLogo />
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#4F4942]">
            <a href="#preview" className="hover:text-[#0E4D3A] transition-colors">Solver Preview</a>
            <a href="#compare" className="hover:text-[#0E4D3A] transition-colors">Comparison</a>
            <a href="#architecture" className="hover:text-[#0E4D3A] transition-colors">AWS Architecture</a>
            <a href="#faq" className="hover:text-[#0E4D3A] transition-colors">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/login" className="hidden sm:inline-flex text-sm font-medium text-[#4F4942] hover:text-[#1C1917] px-3 py-1.5">
              Sign in
            </Link>
            <Button size="sm" onClick={() => launchDemo('organizer')} disabled={entering !== null}>
              {entering === 'organizer' ? 'Opening...' : 'Launch Demo'}
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content">
        {/* Hero */}
        <section className="px-4 sm:px-6 pt-16 pb-16 sm:pt-24 sm:pb-20 max-w-6xl mx-auto text-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: BASE_EASE }}
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E5D5B2] bg-[#F6EFE0] px-3.5 py-1 text-xs font-semibold text-[#8A6724] mb-6">
              <Sparkle size={14} weight="fill" />
              <span>Winter Hacks · AWS Amplify, Step Functions & Lambda</span>
            </div>

            <h1 className="heading-1 max-w-[760px] mx-auto bg-gradient-to-r from-[#1C1917] to-[#4A433C] bg-clip-text text-transparent pb-1">
              Seat 400 winter guests without family friction
            </h1>

            <p className="body-3 text-[#4F4942] max-w-[650px] mx-auto mt-6 text-base sm:text-lg leading-7">
              ShaadiFlow connects personalized invitations, ranked meal time slots, accessibility corridors, and a deterministic constraint solver so last-minute RSVPs never derail your floor plan.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Button size="lg" onClick={() => launchDemo('organizer')} disabled={entering !== null}>
                Open Organizer Workspace
                <ArrowRight size={18} />
              </Button>
              {demoInviteToken ? (
                <Link to={`/invite/${demoInviteToken}`}>
                  <Button size="lg" variant="outline">
                    <EnvelopeOpen size={18} />
                    Try Guest RSVP Invite
                  </Button>
                </Link>
              ) : (
                <Button size="lg" variant="outline" onClick={() => launchDemo('coordinator')}>
                  Open Live Check-in View
                </Button>
              )}
            </div>

            {/* Proof Metrics Strip */}
            <div className="mt-12 grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-3xl mx-auto">
              {[
                { val: 400, label: 'Demo guests seeded' },
                { val: 42, label: 'Tables · 430 seats' },
                { val: 10, label: 'Step Functions stages' },
                { val: 0, label: 'Hard rule violations' },
              ].map((s, idx) => (
                <motion.div
                  key={s.label}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.22 + idx * 0.06, ease: SF_EASE }}
                  className="sf-card-lift rounded-xl border border-[#E5DDD0] bg-white px-4 py-3 text-center"
                >
                  <p className="font-mono text-2xl font-semibold text-[#0E4D3A] tabular-nums">
                    <AnimatedNumber value={s.val} />
                  </p>
                  <p className="caption-5 text-[#7A7269] mt-0.5">{s.label}</p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </section>

        {/* Interactive Mini Seating Optimizer Preview */}
        <section id="preview" className="px-4 sm:px-6 pb-20 max-w-6xl mx-auto">
          <Card className="p-5 sm:p-8 venue-grid">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
              <div>
                <Badge tone="emerald" className="mb-2">Interactive Constraint Preview</Badge>
                <h2 className="heading-5 text-[#1C1917]">See how ShaadiFlow adapts in real time</h2>
                <p className="body-6 text-[#4F4942] mt-1">
                  Toggle winter draught protection or inject the late-arriving Bhatia family of four.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant={protectDraught ? 'primary' : 'outline'}
                  onClick={() => setProtectDraught((v) => !v)}
                >
                  <Flame size={15} />
                  Draught Protection: {protectDraught ? 'On' : 'Off'}
                </Button>
                <Button
                  size="sm"
                  variant={lateIncluded ? 'gold' : 'outline'}
                  onClick={() => setLateIncluded((v) => !v)}
                >
                  <UsersThree size={15} />
                  {lateIncluded ? 'Remove Late Family' : 'Add Late RSVP (+4)'}
                </Button>
              </div>
            </div>

            <div className="grid md:grid-cols-3 gap-4">
              {previewTables.map((tbl) => (
                <motion.div
                  key={tbl.id}
                  layout
                  transition={{ duration: 0.35, ease: SF_EASE }}
                  className={`rounded-xl border p-4 bg-white transition-colors duration-300 ${
                    tbl.warning
                      ? 'border-[#D99DA3] bg-[#FDF6F7]'
                      : tbl.highlight
                        ? 'border-[#C9A45A] bg-[#FFFCF5]'
                        : 'border-[#E5DDD0]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <p className="text-sm font-semibold text-[#1C1917] flex items-center gap-1.5">
                        {tbl.highlight && <StatusPulse tone="gold" />}
                        {tbl.warning && <StatusPulse tone="rose" />}
                        {tbl.label}
                      </p>
                      <p className="caption-5 text-[#7A7269]">{tbl.zone}</p>
                    </div>
                    <Badge tone={tbl.warning ? 'rose' : tbl.highlight ? 'gold' : 'emerald'}>
                      <span className="font-mono tabular-nums">{tbl.guests.length}/{tbl.cap}</span>
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5 min-h-[76px] content-start">
                    <AnimatePresence mode="popLayout">
                      {tbl.guests.map((g) => (
                        <motion.span
                          key={g}
                          layout
                          initial={{ opacity: 0, scale: 0.88 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.86 }}
                          transition={SF_SPRING}
                          className={`rounded-md border px-2 py-1 text-xs font-medium ${
                            g.includes('Late')
                              ? 'bg-[#F6EFE0] border-[#E4C991] text-[#7D5B1C]'
                              : g.includes('⚠')
                                ? 'bg-[#F8ECEE] border-[#E5B8BC] text-[#9E4750]'
                                : g.includes('WC')
                                  ? 'bg-[#E7F2F3] border-[#BBD9DC] text-[#1A5D66]'
                                  : 'bg-[#FAF7F2] border-[#E5DDD0] text-[#4F4942]'
                          }`}
                        >
                          {g}
                        </motion.span>
                      ))}
                    </AnimatePresence>
                  </div>
                  <AnimatePresence>
                    {tbl.warning && (
                      <motion.p
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="mt-3 text-xs text-[#9E4750] flex items-center gap-1.5"
                      >
                        <WarningCircle size={14} weight="fill" />
                        Soft warning: elderly guests exposed to garden door draught.
                      </motion.p>
                    )}
                    {tbl.highlight && (
                      <motion.p
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="mt-3 text-xs text-[#8A6724] flex items-center gap-1.5"
                      >
                        <CheckCircle size={14} weight="fill" />
                        Late RSVP family seated together near hearth & wheelchair route.
                      </motion.p>
                    )}
                  </AnimatePresence>
                </motion.div>
              ))}
            </div>
          </Card>
        </section>

        {/* Mandatory Word-by-Word Scroll Tagline Reveal */}
        <section className="px-4 sm:px-6 py-20 border-y border-[#E5DDD0] bg-white">
          <WordRevealTagline text="We are not merely assigning chairs. We are coordinating people, warm places, accessible pathways, and time across every wedding function." />
        </section>

        {/* 3-Step Workflow */}
        <section className="px-4 sm:px-6 py-20 max-w-6xl mx-auto">
          <div className="max-w-xl mb-12">
            <Badge tone="gold" className="mb-3">End-to-End Flow</Badge>
            <h2 className="heading-4 text-[#1C1917]">One shared dataset from invitation to check-in</h2>
          </div>
          <div className="grid md:grid-cols-3 gap-5">
            {[
              {
                step: '01',
                icon: EnvelopeOpen,
                title: 'Invite every household securely',
                body: 'Generate unique SHA-256 hashed RSVP links and QR codes. Families confirm attendance, dietary allergies, wheelchair needs, and warmth preferences on mobile.',
              },
              {
                step: '02',
                icon: ClockCountdown,
                title: 'Collect ranked event time slots',
                body: 'For staggered royal lunches and gala dinners, guests rank first, second, and third slot choices. The slot allocator prevents overbooking automatically.',
              },
              {
                step: '03',
                icon: ShieldCheck,
                title: 'Optimize & adapt without chaos',
                body: 'A deterministic constraint solver honors keep-apart conflicts, accessible pathways, and locked seats. Late RSVPs generate a diff awaiting organizer approval.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.step} className="p-6 flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E8F1ED] text-[#0E4D3A]">
                      <Icon size={22} weight="duotone" />
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#B0893E]">{item.step}</span>
                  </div>
                  <h3 className="title-2 font-semibold text-[#1C1917]">{item.title}</h3>
                  <p className="body-6 text-[#4F4942] mt-2 leading-6">{item.body}</p>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Differentiator Comparison */}
        <section id="compare" className="px-4 sm:px-6 pb-20 max-w-6xl mx-auto">
          <div className="max-w-2xl mb-8">
            <Badge tone="neutral" className="mb-3">Product Benchmark</Badge>
            <h2 className="heading-4 text-[#1C1917]">Why wedding planners need more than a seating canvas</h2>
            <p className="body-6 text-[#4F4942] mt-2">
              Benchmarked against public seating-chart capabilities such as SeatCanvas, where invitations and RSVP collection remain outside the platform.
            </p>
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F2ECE1] border-b border-[#E5DDD0] text-xs uppercase tracking-wider text-[#4F4942]">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold">Capability</th>
                    <th className="px-5 py-3.5 font-semibold">Typical Seating Tool</th>
                    <th className="px-5 py-3.5 font-semibold text-[#0E4D3A]">ShaadiFlow</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8DC]">
                  {[
                    ['Floor-plan canvas & drag-and-drop', 'Supported', 'Supported with warm/draught/accessible zones'],
                    ['Digital household invitations & QR codes', 'External tool required', 'Built-in with SHA-256 scoped links'],
                    ['Staggered lunch & dinner slot ranking', 'Not supported', 'Ranked preferences + capacity balancing'],
                    ['Winter draught & wheelchair corridor rules', 'Manual placement', 'Hard & soft deterministic constraint rules'],
                    ['Last-minute RSVP minimal disruption', 'Manual reshuffle', 'Step Functions pipeline + diff approval'],
                    ['Live coordinator check-in console', 'Static PDF export', 'Role-scoped real-time check-in interface'],
                  ].map(([cap, typ, sf]) => (
                    <tr key={cap} className="hover:bg-[#FCF9F4]">
                      <td className="px-5 py-3.5 font-medium text-[#1C1917]">{cap}</td>
                      <td className="px-5 py-3.5 text-[#7A7269]">{typ}</td>
                      <td className="px-5 py-3.5 font-medium text-[#0E4D3A]">{sf}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>

        {/* AWS Architecture Interactive Explorer */}
        <section id="architecture" className="px-4 sm:px-6 py-20 bg-white border-y border-[#E5DDD0]">
          <div className="max-w-6xl mx-auto">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div className="max-w-2xl">
                <Badge tone="gold" className="mb-3">Cloud Architecture</Badge>
                <h2 className="heading-4 text-[#1C1917]">Built for AWS Amplify, Step Functions & Lambda</h2>
                <p className="body-6 text-[#4F4942] mt-2">
                  Click any tier below to inspect its exact role in `aws/template.yaml` and the local execution adapter.
                </p>
              </div>
              <Badge tone="neutral">IaC + Local Runner included</Badge>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
              {[
                { key: 'amplify' as const, icon: CloudArrowUp, title: 'AWS Amplify', sub: 'Hosting & CI/CD' },
                { key: 'sfn' as const, icon: GitBranch, title: 'AWS Step Functions', sub: '10-Stage ASL Pipeline' },
                { key: 'lambda' as const, icon: Cpu, title: 'AWS Lambda', sub: '8 Modular Handlers' },
                { key: 'data' as const, icon: Database, title: 'DynamoDB · S3 · SES', sub: 'Storage & Events' },
              ].map((n) => {
                const Icon = n.icon;
                const active = activeAwsNode === n.key;
                return (
                  <button
                    key={n.key}
                    onClick={() => setActiveAwsNode(n.key)}
                    className={`relative rounded-2xl border p-4 text-left cursor-pointer transition-colors ${
                      active
                        ? 'border-[#0E4D3A] shadow-xs'
                        : 'border-[#E5DDD0] bg-[#FAF7F2] hover:border-[#C5DDD3]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="aws-active-tab"
                        transition={SF_SPRING}
                        className="absolute inset-0 rounded-2xl bg-[#E8F1ED] -z-0"
                      />
                    )}
                    <div className="relative z-10">
                      <Icon size={22} weight="duotone" className={active ? 'text-[#0E4D3A]' : 'text-[#4F4942]'} />
                      <p className="mt-3 text-sm font-semibold text-[#1C1917]">{n.title}</p>
                      <p className="caption-5 text-[#7A7269]">{n.sub}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            <Card className="p-6 bg-[#FCF9F4]">
              {activeAwsNode === 'amplify' && (
                <p className="body-6 text-[#4F4942]">
                  <strong className="text-[#1C1917]">amplify.yml</strong> builds the Vite React SPA and deploys with strict security headers (`X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`). Separate bundles serve the organizer workspace, mobile guest RSVP view, and coordinator check-in console.
                </p>
              )}
              {activeAwsNode === 'sfn' && (
                <p className="body-6 text-[#4F4942]">
                  <strong className="text-[#1C1917]">aws/state-machine/shaadiflow-optimizer.asl.json</strong> orchestrates 10 explicit states: ValidateEventAndGuests → ValidatePreferences → CheckConstraints → EvaluateFeasibility (Choice) → GenerateInitialSchedule → OptimizeEventSlots → OptimizeSeating → ValidateAssignments → GenerateReports → SaveDraftVersion → NotifyOrganizerApproval, complete with exponential Retry policies and Catch failure routing.
                </p>
              )}
              {activeAwsNode === 'lambda' && (
                <p className="body-6 text-[#4F4942]">
                  Eight focused handlers under <strong className="text-[#1C1917]">server/lambdas/</strong> isolate RSVP processing, invitation validation, CSV guest import, slot allocation, deterministic seating optimization, constraint validation, CSV report generation, and notification dispatch.
                </p>
              )}
              {activeAwsNode === 'data' && (
                <p className="body-6 text-[#4F4942]">
                  <strong className="text-[#1C1917]">aws/template.yaml</strong> provisions Amazon Cognito (User Pool), DynamoDB (PAY_PER_REQUEST with GSI1), encrypted S3 exports bucket (30-day lifecycle), and EventBridge custom event bus. Locally, ShaadiFlow uses relational SQLite with an honest local-adapter indicator.
                </p>
              )}
            </Card>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="px-4 sm:px-6 py-20 max-w-4xl mx-auto">
          <h2 className="heading-4 text-[#1C1917] text-center mb-10">Frequently asked questions</h2>
          <div className="space-y-3">
            {faqs.map((f, i) => {
              const open = openFaq === i;
              return (
                <Card key={f.q} className="overflow-hidden">
                  <button
                    onClick={() => setOpenFaq(open ? null : i)}
                    className="w-full px-5 py-4 flex items-center justify-between text-left cursor-pointer hover:bg-[#FCF9F4]"
                  >
                    <span className="text-sm sm:text-base font-semibold text-[#1C1917] pr-4">{f.q}</span>
                    <CaretDown
                      size={18}
                      className={`text-[#7A7269] shrink-0 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.25, ease: SF_EASE }}
                        className="overflow-hidden"
                      >
                        <div className="px-5 pb-4 text-sm text-[#4F4942] leading-6 border-t border-[#EFE8DC] pt-3">
                          {f.a}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </Card>
              );
            })}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#E5DDD0] bg-[#F2ECE1]/60 px-4 sm:px-6 py-10">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <ShaadiLogo />
          <p className="caption-5 text-[#7A7269] text-center">
            ShaadiFlow · Built for Winter Hacks (Amazon AWS Hackathon). Fictional 400-guest demo dataset.
          </p>
          <div className="flex items-center gap-4 text-xs text-[#4F4942]">
            <Link to="/login" className="hover:text-[#0E4D3A]">Sign in</Link>
            <button onClick={() => launchDemo('coordinator')} className="hover:text-[#0E4D3A] cursor-pointer">
              Coordinator View
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
