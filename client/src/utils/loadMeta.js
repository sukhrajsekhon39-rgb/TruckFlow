// Shared rules about a load's trip, timing and money, used across pages.

export const GRACE_MIN = 120;          // industry standard: within 2 hours of the appointment is on time
export const STAGES = ['Booked', 'At pickup', 'En route', 'At delivery', 'Delivered'];
export const EXTRA_TYPES = ['Detention', 'Lumper', 'Layover', 'TONU', 'Fuel surcharge', 'Other'];

// What each trip step means, in plain words
export const STAGE_INFO = {
  'Booked':      { short: 'Booked',        label: 'Booked',                     done: 'Booked' },
  'At pickup':   { short: 'At shipper',    label: 'At the shipper',             done: 'Arrived at shipper', action: 'Arrived at shipper' },
  'En route':    { short: 'Loaded',        label: 'Loaded, heading to delivery', done: 'Left shipper loaded', action: 'Loaded & rolling' },
  'At delivery': { short: 'At receiver',   label: 'At the receiver',            done: 'Arrived at receiver', action: 'Arrived at receiver' },
  'Delivered':   { short: 'Delivered',     label: 'Delivered',                  done: 'Delivered (empty)',   action: 'Delivered' },
};

export const stageOf = l => l?.stage || (l?.status === 'Pending' ? 'Booked' : l?.status === 'In Transit' ? 'En route' : 'Delivered');
export const nextStage = l => {
  const i = STAGES.indexOf(stageOf(l));
  return i >= 0 && i < STAGES.length - 1 ? STAGES[i + 1] : null;
};

// The time each step happened (arrive / leave at each stop)
export const stepTime = (l, stage) => {
  const t = {
    'At pickup': l?.pickup?.actualTime, 'En route': l?.pickup?.departedAt,
    'At delivery': l?.delivery?.actualTime, 'Delivered': l?.delivery?.departedAt,
  }[stage];
  return t ? new Date(t) : null;
};

// On time = arrived no later than 2 hours after the appointment
export function timing(scheduled, actual) {
  if (!scheduled || !actual) return null;
  const late = Math.round((new Date(actual) - new Date(scheduled)) / 60000);
  if (late <= GRACE_MIN) return { onTime: true, minutes: late, label: late <= 0 ? 'On time' : `On time · ${fmtDur(late)} after appointment` };
  return { onTime: false, minutes: late, label: `Late by ${fmtDur(late - GRACE_MIN)} (past the 2-hour grace)` };
}

// "2h 15m"
export function fmtDur(min) {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h}h${r ? ` ${r}m` : ''}` : `${r}m`;
}

// Time spent at a stop, counted from the later of arrival and appointment (an early truck isn't owed detention)
export function dwell(stop) {
  if (!stop?.actualTime || !stop?.departedAt) return null;
  const start = Math.max(new Date(stop.actualTime), stop.scheduledTime ? new Date(stop.scheduledTime) : 0);
  return Math.max(0, Math.round((new Date(stop.departedAt) - start) / 60000));
}

// Detention owed at a stop: hours past the free time, billed at the company's rate (rounded to 15 minutes)
export function detentionFor(stop, settings) {
  const minutes = dwell(stop);
  const free = (settings?.freeTimeHours ?? 2) * 60;
  if (minutes == null || minutes <= free) return null;
  const billable = Math.ceil((minutes - free) / 15) * 15;
  const rate = settings?.detentionRate || 0;
  return { minutes, billable, amount: rate ? Math.round((billable / 60) * rate * 100) / 100 : 0, rate };
}

export const extrasTotal = l => (l?.extras || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
// Linehaul + extras (the server stores it; fall back to adding it up for loads not saved since)
export const totalOf = l => (typeof l?.total === 'number' ? l.total : (Number(l?.rate) || 0) + extrasTotal(l));

export const money = n => `$${(Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: Number(n) % 1 ? 2 : 0 })}`;
