import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Package, FileText, Receipt, Truck, BarChart3, Smartphone,
  ShieldCheck, Lock, KeyRound, FolderLock, Route, MapPin, CalendarClock,
  CalendarRange, BellRing, Timer, Landmark, UsersRound, Check, Mail, ChevronDown,
} from 'lucide-react';
import TopographicBackground from '../components/TopographicBackground';
import { LogoMark, Wordmark } from '../components/Brand';
import { useAuth } from '../auth/AuthContext';
import './landing.css';
import useDocumentTitle from '../utils/useDocumentTitle';

const FEATURES = [
  {
    icon: Package, title: 'Loads, start to finish', chip: true, wide: true,
    body: 'Pickup and delivery, appointment times, rate, commodity and weight. Miles are worked out from the addresses, and rate per mile follows.',
  },
  { icon: CalendarRange, title: 'Calendar and timeline', body: 'See the week at a glance, or a timeline lane for every driver or truck, so double bookings stand out.' },
  { icon: Timer, title: 'Detention, counted for you', body: 'Arrive and leave times at each stop give you time on site. Past your free time it’s billed at your hourly rate.' },
  { icon: Landmark, title: 'Factoring ready', body: 'Assign invoices to your factoring company, and the invoice tells the broker where to send payment.' },
  { icon: Truck, title: 'Fleet and compliance', body: 'Drivers, trucks, trailers and brokers in one list, with CDL, insurance and registration expiry dates in plain sight.' },
  { icon: BellRing, title: 'Gentle reminders', body: 'A one-tap nudge when a load’s trip hasn’t been updated, so the board stays true without chasing anyone.' },
  { icon: UsersRound, title: 'Bring your team', body: 'Invite your dispatcher or office help. Everyone works on the same loads, and only the owner changes company settings.' },
  { icon: Smartphone, title: 'Made for the phone too', body: 'Add a load from the truck stop. The whole app works on a phone, with a quick add button always in reach.' },
  { icon: BarChart3, title: 'Know your numbers', full: true, body: 'Revenue by week or month, by driver and by broker. Rate per mile, what’s still owed, and a CSV export for your accountant.' },
];

const STEPS = [
  ['Create your company account', 'Your name, your company and a password. You get a private workspace that only your company can see.'],
  ['Add your fleet', 'Enter your drivers, trucks, trailers and the brokers you haul for. It takes a few minutes, once.'],
  ['Book loads and get paid', 'Log each load, update the trip as it rolls, send the packet and mark it paid when the money lands.'],
];

const FAQ = [
  ['Do I have to move everything over at once?', 'No. Start with the next load you book. Add drivers, trucks and brokers as they come up, and older loads whenever you have a quiet hour.'],
  ['I use a factoring company. Does that work?', 'Yes. Add your factoring company in Settings and mark which invoices are assigned. The invoice tells the broker to remit payment to them, and the packet is in the order factors expect.'],
  ['Can my dispatcher use it too?', 'Yes. Invite people from Settings with their email. They see and work on the same loads and invoices. Company settings stay with the owner.'],
  ['Does it work on my phone?', 'Every page works on a phone browser. Add a load, update the trip or open a BOL from the cab.'],
];

const SECURITY = [
  [FolderLock, 'A private workspace per company', 'Every request is checked on our server against your company. Other TruckFlow customers can’t see or change your loads, drivers, brokers or files.'],
  [KeyRound, 'Passwords stored as hashes', 'We never keep your password itself, only a bcrypt hash of it. Reset links expire after 30 minutes and work once.'],
  [Lock, 'Locked-down sessions', 'You stay signed in with a secure cookie that page scripts can’t read. Repeated wrong passwords pause the account, and you can sign out every device at once.'],
  [ShieldCheck, 'Private documents', 'Rate cons and BOLs are never on a public link. Only signed-in people from your company can open them.'],
];

function HeroMock() {
  const rows = [
    ['TF-00128', 'Chicago, IL', 'Dallas, TX', '$3,450', 'In Transit', 'var(--blue)'],
    ['TF-00127', 'Joliet, IL', 'Memphis, TN', '$1,980', 'Delivered', 'var(--green)'],
    ['TF-00126', 'Gary, IN', 'Columbus, OH', '$1,240', 'Invoiced', 'var(--accent)'],
    ['TF-00125', 'Elk Grove, IL', 'Atlanta, GA', '$2,760', 'Paid', 'var(--purple)'],
  ];
  return (
    <div className="lp-mock" aria-hidden="true">
      <div className="lp-mock-bar"><i /><i /><i /><span>truckflow · Dashboard</span></div>
      <div className="lp-mock-body">
        <div className="lp-mock-hero">
          <div className="lp-k">Revenue · this month</div>
          <div className="lp-v">$48,920</div>
          <svg viewBox="0 0 300 70" className="lp-spark" preserveAspectRatio="none">
            <defs>
              <linearGradient id="lpSpark" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#D8BC86" stopOpacity=".35" />
                <stop offset="1" stopColor="#D8BC86" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M0 58 L30 52 L60 55 L90 40 L120 44 L150 30 L180 34 L210 22 L240 26 L270 12 L300 8 L300 70 L0 70 Z" fill="url(#lpSpark)" />
            <path d="M0 58 L30 52 L60 55 L90 40 L120 44 L150 30 L180 34 L210 22 L240 26 L270 12 L300 8" fill="none" stroke="#D8BC86" strokeWidth="2" strokeLinejoin="round" />
            <circle cx="300" cy="8" r="3.5" fill="#D8BC86" />
          </svg>
          <div className="lp-mock-foot"><span>14 loads</span><span>$2.71 / mile</span></div>
        </div>
        <div className="lp-mock-side">
          <div className="lp-mock-tile"><div className="lp-k">Awaiting invoice</div><div className="lp-v sm">3</div></div>
          <div className="lp-mock-tile"><div className="lp-k">Miles</div><div className="lp-v sm">18,052</div></div>
        </div>
        <div className="lp-mock-list">
          {rows.map(([num, from, to, rate, status, color]) => (
            <div className="lp-mock-row" key={num}>
              <span className="lp-mono">{num}</span>
              <span className="lp-route">{from}<ArrowRight size={12} />{to}</span>
              <span className="lp-status"><i style={{ background: color, boxShadow: `0 0 10px ${color}` }} />{status}</span>
              <span className="lp-mono lp-rate">{rate}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function LoadVisual() {
  const fields = [['Broker', 'Summit Freight LLC'], ['Rate', '$3,450.00'], ['Pickup', 'Chicago, IL · Tue 8:00 AM'], ['Delivery', 'Dallas, TX · Wed 2:00 PM']];
  return (
    <div className="lp-vis lp-vis-rc" aria-hidden="true">
      <ul className="lp-rc-fields">
        {fields.map(([k, v], i) => (
          <li key={k} style={{ '--i': i }}><small>{k}</small><span>{v}</span></li>
        ))}
      </ul>
      <div className="lp-rc-calc"><Route size={14} /><span className="lp-mono">967 mi</span><span>worked out</span><span className="lp-mono lp-rc-rpm">$3.57 / mi</span></div>
    </div>
  );
}

function TripVisual() {
  const steps = [
    ['Booked', 'Mon 4:12 PM', null],
    ['At shipper', 'Tue 7:42 AM', 'On time'],
    ['Loaded & rolling', 'Tue 11:10 AM', '3h 28m on site'],
    ['At receiver', 'Wed 1:55 PM', 'On time'],
    ['Delivered', 'Wed 3:20 PM', null],
  ];
  return (
    <div className="lp-vis lp-vis-trip" aria-hidden="true">
      <ol className="lp-trip">
        {steps.map(([name, time, note], i) => (
          <li key={name} style={{ '--i': i }}>
            <span className="lp-trip-dot" />
            <strong>{name}</strong>
            <span className="lp-mono">{time}</span>
            {note && <em>{note}</em>}
          </li>
        ))}
      </ol>
      <div className="lp-trip-det"><Timer size={14} /><span>Detention at shipper</span><span className="lp-mono">1h 30m · $75.00</span></div>
    </div>
  );
}

function PacketVisual() {
  const pages = ['Lumper receipt', 'Bill of lading', 'Rate confirmation', 'Invoice TF-00128']; // back to front
  return (
    <div className="lp-vis lp-vis-pk" aria-hidden="true">
      <div className="lp-pk-stack">
        {pages.map((p, i) => <div key={p} className="lp-pk-page" style={{ '--i': i }}><FileText size={13} />{p}</div>)}
      </div>
      <div className="lp-pk-mail">
        <div><Mail size={14} /><span>To</span>billing@summitfreight.example</div>
        <div><Landmark size={14} /><span>Remit to</span>Your factoring company</div>
      </div>
    </div>
  );
}

const FLOW = [
  ['01', 'Book the load', 'Enter the broker, rate and stops. Miles and rate per mile are worked out for you, and the rate con goes on the load.', LoadVisual],
  ['02', 'Follow the trip', 'One tap at each stop. TruckFlow notes whether you were on time and how long you waited.', TripVisual],
  ['03', 'Send the packet', 'Invoice, rate con, BOL and receipts merged into one PDF, emailed to the broker from the app.', PacketVisual],
];

// Fade sections in as they scroll into view. Content stays visible without JS or with reduced motion.
function useReveal() {
  const ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const items = root.querySelectorAll('[data-reveal]');
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });
    root.classList.add('lp-reveal-on');
    items.forEach(el => io.observe(el));
    return () => io.disconnect();
  }, []);
  return ref;
}

export default function Landing() {
  const { status } = useAuth();
  const signedIn = status === 'in';

  const revealRef = useReveal();

  useDocumentTitle('Fleet management for small carriers');

  const primaryCta = signedIn
    ? <Link to="/dashboard" className="lp-btn lp-btn-gold">Open your dashboard<ArrowRight size={16} /></Link>
    : <Link to="/signup" className="lp-btn lp-btn-gold">Create your company account<ArrowRight size={16} /></Link>;

  return (
    <div className="lp" ref={revealRef}>
      <TopographicBackground forceDark />
      <a href="#main" className="lp-skip">Skip to content</a>

      <header className="lp-nav-wrap">
        <nav className="lp-nav" aria-label="Main">
          <Link to="/" className="lp-brand" aria-label="TruckFlow home">
            <LogoMark size={32} className="lp-logo" />
            <Wordmark size={25} />
          </Link>
          <div className="lp-links">
            <a href="#workflow">How it works</a>
            <a href="#features">Features</a>
            <a href="#security">Security</a>
            <a href="#faq">FAQ</a>
          </div>
          <div className="lp-nav-cta">
            {signedIn ? (
              <Link to="/dashboard" className="lp-btn lp-btn-gold lp-btn-sm">Dashboard<ArrowRight size={14} /></Link>
            ) : (
              <>
                <Link to="/login" className="lp-btn lp-btn-ghost lp-btn-sm">Sign in</Link>
                <Link to="/signup" className="lp-btn lp-btn-gold lp-btn-sm">Get started</Link>
              </>
            )}
          </div>
        </nav>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="lp-hero">
          <div className="lp-hero-copy">
            <div className="lp-eyebrow">For owner-operators and small carriers</div>
            <h1 className="lp-h1"><span>Every mile,</span><span className="lp-gold">accounted for.</span></h1>
            <p className="lp-lede">
              TruckFlow tracks each trip stop by stop, counts your detention, and sends the invoice packet when it’s delivered. Loads, drivers, paperwork and pay in one quiet place.
            </p>
            <div className="lp-ctas">
              {primaryCta}
              {!signedIn && <Link to="/login" className="lp-btn lp-btn-ghost">Sign in</Link>}
            </div>
            <ul className="lp-proof">
              <li><Timer size={14} />Detention counted for you</li>
              <li><Lock size={14} />Private to your company</li>
              <li><Smartphone size={14} />Works on your phone</li>
            </ul>
          </div>
          <HeroMock />
        </section>

        {/* Workflow */}
        <section id="workflow" className="lp-section" aria-labelledby="flow-h">
          <div className="lp-sec-head" data-reveal>
            <div className="lp-eyebrow">How a load moves</div>
            <h2 id="flow-h" className="lp-h2">From booked to paid, <span className="lp-gold">all in one place.</span></h2>
            <p className="lp-sub">What you enter when you book the load carries through to the trip, the invoice and the payment.</p>
          </div>
          <ol className="lp-flow">
            {FLOW.map(([n, title, body, Visual]) => (
              <li key={n} className="lp-flow-card" data-reveal>
                <Visual />
                <div className="lp-flow-copy">
                  <span className="lp-flow-n lp-mono">{n}</span>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Features */}
        <section id="features" className="lp-section" aria-labelledby="feat-h">
          <div className="lp-sec-head" data-reveal>
            <div className="lp-eyebrow">What’s inside</div>
            <h2 id="feat-h" className="lp-h2">Everything a small fleet runs on.</h2>
            <p className="lp-sub">No spreadsheets passed around, no folders of PDFs on the dashboard of the truck.</p>
          </div>
          <div className="lp-bento">
            {FEATURES.map(({ icon: Icon, title, body, wide, full, chip }) => (
              <article key={title} data-reveal className={`lp-card${wide ? ' is-wide' : ''}${full ? ' is-full' : ''}`}>
                <span className="lp-icon"><Icon size={19} strokeWidth={1.8} /></span>
                <h3>{title}</h3>
                <p>{body}</p>
                {chip && (
                  <div className="lp-load-chip" aria-hidden="true">
                    <span><MapPin size={13} />Chicago, IL</span>
                    <Route size={14} className="lp-chip-route" />
                    <span><MapPin size={13} />Dallas, TX</span>
                    <span className="lp-chip-sep" />
                    <span><CalendarClock size={13} />Tue 8:00 AM</span>
                    <span className="lp-mono">967 mi</span>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="lp-section" aria-labelledby="how-h">
          <div className="lp-sec-head" data-reveal>
            <div className="lp-eyebrow">Getting started</div>
            <h2 id="how-h" className="lp-h2">Up and running before your next pickup.</h2>
          </div>
          <ol className="lp-steps">
            {STEPS.map(([title, body], i) => (
              <li key={title} data-reveal>
                <span className="lp-step-n">{i + 1}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Security */}
        <section id="security" className="lp-section lp-security" aria-labelledby="sec-h">
          <div className="lp-sec-head" data-reveal>
            <div className="lp-eyebrow">Security</div>
            <h2 id="sec-h" className="lp-h2">Your company’s data stays yours.</h2>
            <p className="lp-sub">Rates, customers and driver details are the business. TruckFlow is built so they stay private.</p>
          </div>
          <div className="lp-sec-grid">
            {SECURITY.map(([Icon, title, body]) => (
              <div key={title} className="lp-sec-item" data-reveal>
                <span className="lp-icon"><Icon size={18} strokeWidth={1.8} /></span>
                <div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="lp-section lp-faq-sec" aria-labelledby="faq-h">
          <div className="lp-sec-head" data-reveal>
            <div className="lp-eyebrow">Questions</div>
            <h2 id="faq-h" className="lp-h2">Before you switch.</h2>
          </div>
          <div className="lp-faq" data-reveal>
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}<ChevronDown size={18} /></summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final call to action */}
        <section className="lp-final" aria-labelledby="final-h" data-reveal>
          <h2 id="final-h" className="lp-h2">Run the whole fleet <span className="lp-gold">from one place.</span></h2>
          <p className="lp-sub">Set up your company in a minute. Bring your loads over at your own pace.</p>
          <div className="lp-ctas" style={{ justifyContent: 'center' }}>{primaryCta}</div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-brand"><LogoMark size={26} className="lp-logo" /><Wordmark size={21} /></div>
        <div className="lp-foot-links">
          {signedIn ? <Link to="/dashboard">Dashboard</Link> : <><Link to="/login">Sign in</Link><Link to="/signup">Create account</Link></>}
          <Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link>
        </div>
        <div className="lp-copy">© {new Date().getFullYear()} TruckFlow</div>
      </footer>
    </div>
  );
}
