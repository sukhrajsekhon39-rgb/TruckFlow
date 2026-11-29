import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { LogoMark } from './Brand';
import { useAuth } from '../auth/AuthContext';
import { authApi } from '../utils/api';

// A first-run tour: dims the page, lights up one part of the app at a time and explains it.
// It runs once per account (saved on the server) and can be replayed from Settings.

const START_EVENT = 'tf:start-tour';
export const startTour = () => window.dispatchEvent(new Event(START_EVENT));

// The sidebar turns into the phone header + dock below this width (see index.css)
const PHONE_QUERY = '(max-width: 1024px)';
const sel = (...names) => names.map(n => `[data-tour="${n}"]`).join(',');

const DESKTOP_STEPS = [
  { id: 'welcome' },
  { target: sel('nav-dashboard'), place: 'right', title: 'Dashboard',
    body: 'Your day at a glance: loads on the road, what’s waiting to be invoiced, and this month’s revenue.' },
  { target: sel('nav-loads'), place: 'right', title: 'Loads',
    body: 'Every shipment from pickup to paid. Add a load, attach the BOL and rate confirmation, then make the invoice in one click.' },
  { target: sel('nav-calendar'), place: 'right', title: 'Calendar',
    body: 'Every load on a calendar from pickup to delivery, by day, week or month. Click any load for its details.' },
  { target: sel('nav-drivers', 'nav-trucks', 'nav-trailers', 'nav-brokers'), place: 'right', title: 'Your fleet',
    body: 'Drivers, trucks, trailers and the brokers you haul for. Add these first so you can pick them on each load. Expiry dates for CDLs, insurance and registration live here too.' },
  { target: sel('nav-analytics'), place: 'right', title: 'Analytics',
    body: 'Revenue, miles and rate per mile by week or month, with your best lanes, brokers and drivers. Export it all to a spreadsheet.' },
  { target: sel('nav-settings'), place: 'right', title: 'Settings',
    body: 'Your company details print on every invoice, so fill them in early. You can also change your password and replay this tour here.' },
  { target: sel('account'), place: 'right', title: 'Your account',
    body: 'Sign out here, or collapse the sidebar for more room.' },
  { id: 'finish' },
];

const PHONE_STEPS = [
  { id: 'welcome' },
  { target: sel('dock-dashboard'), place: 'top', title: 'Home',
    body: 'Your day at a glance: loads on the road, what’s waiting to be invoiced, and this month’s revenue.' },
  { target: sel('dock-loads'), place: 'top', title: 'Loads',
    body: 'Every shipment from pickup to paid, with its documents and invoice.' },
  { target: sel('dock-add'), place: 'top', title: 'Add anything',
    body: 'Tap + to add a load, driver, truck, trailer or broker from any screen.' },
  { target: sel('dock-analytics'), place: 'top', title: 'Analytics',
    body: 'Revenue, miles and rate per mile, with your best lanes and brokers.' },
  { target: sel('menu'), place: 'bottom', title: 'Everything else',
    body: 'Open the menu for the calendar, drivers, trucks, trailers and brokers. Add your fleet first so you can pick it on each load.' },
  { target: sel('dock-settings'), place: 'top', title: 'Settings',
    body: 'Your company details print on every invoice, so fill them in early. You can replay this tour here.' },
  { id: 'finish' },
];

const PAD = 8;      // space around the lit-up area
const GAP = 14;     // space between the lit-up area and the card
const EDGE = 12;    // keep the card this far from the screen edge

// The area around every element the step points at
function targetRect(selector) {
  const els = [...document.querySelectorAll(selector)].filter(el => el.offsetParent !== null || getComputedStyle(el).position === 'fixed');
  const rects = els.map(el => el.getBoundingClientRect()).filter(r => r.width && r.height);
  if (!rects.length) return null;
  const top = Math.min(...rects.map(r => r.top)) - PAD;
  const left = Math.min(...rects.map(r => r.left)) - PAD;
  const bottom = Math.max(...rects.map(r => r.bottom)) + PAD;
  const right = Math.max(...rects.map(r => r.right)) + PAD;
  return { top, left, width: right - left, height: bottom - top };
}

function cardPosition(rect, place, card) {
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = card?.offsetWidth || 340, h = card?.offsetHeight || 220;
  const clampX = x => Math.max(EDGE, Math.min(x, vw - w - EDGE));
  const clampY = y => Math.max(EDGE, Math.min(y, vh - h - EDGE));
  if (!rect) return { left: (vw - w) / 2, top: (vh - h) / 2 };
  let p = place;
  if (p === 'right' && rect.left + rect.width + GAP + w > vw - EDGE) p = 'bottom';
  if (p === 'top' && rect.top - GAP - h < EDGE) p = 'bottom';
  if (p === 'bottom' && rect.top + rect.height + GAP + h > vh - EDGE) p = 'top';
  // The card's pointer sits opposite the target's middle, kept off the rounded corners
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const along = (c, start, size) => Math.max(22, Math.min(c - start, size - 22));
  if (p === 'right') {
    const top = clampY(cy - h / 2);
    return { left: rect.left + rect.width + GAP, top, arrow: 'left', offset: along(cy, top, h) };
  }
  const left = clampX(cx - w / 2);
  if (p === 'top') return { left, top: rect.top - GAP - h, arrow: 'bottom', offset: along(cx, left, w) };
  return { left, top: rect.top + rect.height + GAP, arrow: 'top', offset: along(cx, left, w) };
}

export default function Tour() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  const [rect, setRect] = useState(null);
  const [pos, setPos] = useState(null);
  const cardRef = useRef(null);
  const steps = phone ? PHONE_STEPS : DESKTOP_STEPS;
  const step = steps[Math.min(i, steps.length - 1)];
  const isIntro = step.id === 'welcome' || step.id === 'finish';
  const tourSteps = steps.length - 2;  // the pointed-at steps between welcome and finish

  // Start automatically for a new account, a moment after the app has drawn
  useEffect(() => {
    if (!user || user.tourDone) return;
    const t = setTimeout(() => { setI(0); setOpen(true); }, 700);
    return () => clearTimeout(t);
  }, [user]);

  // Replay from Settings
  useEffect(() => {
    const go = () => { setI(0); setOpen(true); };
    window.addEventListener(START_EVENT, go);
    return () => window.removeEventListener(START_EVENT, go);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const on = () => { setPhone(mq.matches); setI(0); };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const finish = useCallback(() => {
    setOpen(false);
    if (user && !user.tourDone) {
      setUser({ tourDone: true });
      authApi.setTour(true).catch(() => {});
    }
  }, [user, setUser]);

  // Measure the target and place the card; follow resizes and scrolling
  const measure = useCallback(() => {
    if (!open) return;
    const r = step.target ? targetRect(step.target) : null;
    setRect(r);
    setPos(cardPosition(r, step.place, cardRef.current));
  }, [open, step]);

  useLayoutEffect(() => { measure(); }, [measure, i]);
  useEffect(() => {
    if (!open) return;
    // A second pass once the card has its real size
    const raf = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [open, measure]);

  // Skip a step whose target isn't on screen (e.g. a hidden element)
  useEffect(() => {
    if (open && step.target && !targetRect(step.target)) setI(n => Math.min(n + 1, steps.length - 1));
  }, [open, step, steps.length]);

  const next = useCallback(() => (i >= steps.length - 1 ? finish() : setI(i + 1)), [i, steps.length, finish]);
  const back = useCallback(() => setI(n => Math.max(0, n - 1)), []);

  // Keyboard: arrows to move, Escape to close. Focus goes to the card for screen readers.
  useEffect(() => {
    if (!open) return;
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); finish(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, next, back, finish]);
  useEffect(() => { if (open) cardRef.current?.focus({ preventScroll: true }); }, [open, i]);

  if (!open) return null;

  const firstName = (user?.name || '').trim().split(/\s+/)[0];
  const n = i;  // pointed-at steps are numbered 1..tourSteps

  return createPortal(
    <div className="tour" role="presentation">
      {/* Dimmer with a lit-up hole around the target; clicks on it do nothing, so the tour isn't lost by accident */}
      {rect
        ? <div className="tour-spot" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />
        : <div className="tour-dim" />}
      <div className="tour-block" />

      <div
        ref={cardRef}
        className={`tour-card${isIntro ? ' is-intro' : ''}${pos?.arrow ? ` arrow-${pos.arrow}` : ''}`}
        style={pos ? { left: pos.left, top: pos.top, '--arrow': `${pos.offset ?? 0}px` } : { visibility: 'hidden' }}
        role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body" tabIndex={-1}
      >
        {step.id === 'welcome' && (
          <>
            <LogoMark size={44} />
            <div className="tour-eyebrow">Welcome{firstName ? `, ${firstName}` : ''}</div>
            <h2 id="tour-title" className="tour-title is-big">Let’s show you around</h2>
            <p id="tour-body" className="tour-body">A quick look at where everything lives in TruckFlow. It takes under a minute.</p>
            <div className="tour-actions">
              <button type="button" className="tour-skip" onClick={finish}>Skip for now</button>
              <button type="button" className="btn btn-primary" onClick={next}>Show me around <ArrowRight size={15} /></button>
            </div>
          </>
        )}

        {step.id === 'finish' && (
          <>
            <LogoMark size={44} />
            <div className="tour-eyebrow">You’re all set</div>
            <h2 id="tour-title" className="tour-title is-big">Start with your fleet</h2>
            <p id="tour-body" className="tour-body">Add a driver, truck, trailer and broker, then your first load. You can take this tour again any time from Settings.</p>
            <div className="tour-actions">
              <button type="button" className="tour-skip" onClick={finish}>Explore on my own</button>
              <button type="button" className="btn btn-primary" onClick={() => { finish(); navigate('/loads'); }}>Set up my fleet <ArrowRight size={15} /></button>
            </div>
          </>
        )}

        {!isIntro && (
          <>
            <div className="tour-top">
              <span className="tour-eyebrow">{n} of {tourSteps}</span>
              <button type="button" className="tour-close" onClick={finish} aria-label="Close tour"><X size={15} /></button>
            </div>
            <h2 id="tour-title" className="tour-title">{step.title}</h2>
            <p id="tour-body" className="tour-body">{step.body}</p>
            <div className="tour-progress" aria-hidden="true">
              {Array.from({ length: tourSteps }, (_, k) => <span key={k} className={k + 1 <= n ? 'on' : ''} />)}
            </div>
            <div className="tour-actions">
              <button type="button" className="tour-skip" onClick={finish}>Skip tour</button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={back} aria-label="Previous"><ArrowLeft size={14} /></button>
                <button type="button" className="btn btn-primary btn-sm" onClick={next}>{n === tourSteps ? 'Finish' : 'Next'} <ArrowRight size={14} /></button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
