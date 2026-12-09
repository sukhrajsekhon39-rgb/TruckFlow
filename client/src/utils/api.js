import axios from 'axios';

// The session lives in an httpOnly cookie the browser sends automatically.
// The custom header proves the request came from our own pages (CSRF protection).
const api = axios.create({ baseURL: '/api', headers: { 'X-Requested-With': 'TruckFlow' } });

// When the session ends, tell the app so it can show the sign-in page
let onSessionEnded = () => {};
export const setSessionEndedHandler = fn => { onSessionEnded = fn; };

api.interceptors.response.use(
  res => res,
  err => {
    const url = err.config?.url || '';
    const isAuthCall = /^\/?auth\/(login|signup|forgot|reset|me)$/.test(url);
    if (err.response?.status === 401 && !isAuthCall) onSessionEnded();
    return Promise.reject(err);
  }
);

// Readable message from an API error
export const apiError = (err, fallback = 'Something went wrong. Please try again.') =>
  err?.response?.data?.error || (err?.response ? fallback : 'Can’t reach TruckFlow. Check your connection and try again.');

export const authApi = {
  me:             () => api.get('/auth/me'),
  signup:         (data) => api.post('/auth/signup', data),
  login:          (data) => api.post('/auth/login', data),
  logout:         () => api.post('/auth/logout'),
  logoutAll:      () => api.post('/auth/logout-all'),
  forgot:         (email) => api.post('/auth/forgot', { email }),
  reset:          (token, password) => api.post('/auth/reset', { token, password }),
  updateMe:       (data) => api.patch('/auth/me', data),
  setTour:        (done) => api.post('/auth/me/tour', { done }),
  changePassword: (currentPassword, newPassword) => api.post('/auth/password', { currentPassword, newPassword }),
  getCompany:     () => api.get('/auth/company'),
  updateCompany:  (data) => api.put('/auth/company', data),
  deleteAccount:  (password) => api.delete('/auth/account', { data: { password } }),
  verifyEmail:    (token) => api.post('/auth/verify', { token }),
  resendVerify:   () => api.post('/auth/verify/resend'),
  team:           () => api.get('/auth/team'),
  invite:         (email) => api.post('/auth/team/invites', { email }),
  cancelInvite:   (id) => api.delete(`/auth/team/invites/${id}`),
  removeMember:   (id) => api.delete(`/auth/team/members/${id}`),
  inviteInfo:     (token) => api.get('/auth/invite', { params: { token } }),
  join:           (data) => api.post('/auth/join', data),
};

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const invoicesApi = {
  emailStatus: () => api.get('/invoices/email-status'),
  // A sample invoice in one of the styles, with the company's own details (a PDF blob)
  preview: template => api.post('/invoices/preview', { template, timeZone: tz() }, { responseType: 'blob' }),
  send: (id, { to, cc, message }) => api.post(`/invoices/send/${id}`, { to, cc, message, timeZone: tz() }).then(changed),
};

// The whole loads list is shared by everything that shows it (greeting, dashboard cards,
// reminders, calendar, the loads page). Rules that keep it from ever showing old data:
//   • several asks at once share one request, and an answer is reused for a couple of seconds only;
//   • every change made here (a save, a trip step, an invoice) bumps `writes`, drops the shared copy
//     and tells every open page (LOADS_CHANGED) to ask again;
//   • an answer that was already on its way when a change finished may be from before it, so it is
//     never handed out: whoever asked gets a fresh request instead;
//   • coming back to the tab or window asks again, so changes made elsewhere show up too.
// A page that opens can draw with the last answer straight away (peek) while the fresh one loads.
export const LOADS_CHANGED = 'tf:loads-changed';
const REUSE_MS = 2000;
let allLoads = null;  // { at, writes, promise, data? }  the request in flight or just answered
let lastGood = null;  // { writes, data }  the newest answer, for drawing a page instantly
let writes = 0;
export const clearLoadsCache = () => { allLoads = null; lastGood = null; writes++; bootFleet = null; if (window.__tfBoot) window.__tfBoot = null; };

// Started at app start-up, alongside the sign-in check, so the dashboard's data is already on its way
// when the page first draws (instead of waiting for the first paint to finish)
let bootFleet = null;
// Requests public/boot.js started before this script arrived (each can be taken once)
const takeBoot = key => {
  const b = window.__tfBoot;
  const p = b && b[key];
  if (p) b[key] = null;
  return p || null;
};
export const takeBootMe = () => takeBoot('me');
export const takeBootFleet = () => {
  const early = takeBoot('fleet');
  if (early) return early.then(([d, t, tr]) => [{ data: d }, { data: t }, { data: tr }]);
  const p = bootFleet; bootFleet = null; return p;
};
export function prefetchForApp(pathname) {
  if (!/^\/(dashboard|loads|calendar|drivers|trucks|trailers|brokers|analytics|settings)\b/.test(pathname)) return;
  if (window.__tfBoot) return; // boot.js already started them
  loadsApi.list().catch(() => {});
  if (pathname.startsWith('/dashboard')) {
    bootFleet = Promise.all([api.get('/drivers'), api.get('/trucks'), api.get('/trailers')]);
    bootFleet.catch(() => {});
  }
}
// A load (or a name loads show) changed here: drop the shared list and tell open pages
export const loadsChanged = () => {
  writes++;
  allLoads = null;
  if (window.__tfBoot) window.__tfBoot.loads = null;  // boot.js's copy is from before the change
  window.dispatchEvent(new Event(LOADS_CHANGED));
};
const changed = res => { loadsChanged(); return res; };

// Ask again when the person comes back to the app, if the list is more than a few seconds old
const revalidate = () => {
  if (document.visibilityState === 'hidden' || !lastGood) return;
  if (allLoads && Date.now() - allLoads.at < 5000) return;
  allLoads = null;
  window.dispatchEvent(new Event(LOADS_CHANGED));
};
window.addEventListener('focus', revalidate);
document.addEventListener('visibilitychange', revalidate);

export const loadsApi = {
  getAll: (params) => api.get('/loads', { params }),
  list: ({ force = false } = {}) => {
    if (!force && allLoads && allLoads.writes === writes && Date.now() - allLoads.at < REUSE_MS) return allLoads.promise;
    const startedAt = writes;
    // boot.js's request, started while the app was loading, if nothing has changed since
    const early = !force && writes === 0 && takeBoot('loads');
    const raw = early ? early.catch(() => api.get('/loads').then(r => r.data)) : api.get('/loads').then(r => r.data);
    const promise = raw.then(data => {
      // A change finished while this was on its way: this answer may be from before it
      if (writes !== startedAt) return loadsApi.list();
      if (allLoads?.promise === promise) allLoads.data = data;
      lastGood = { writes, data };
      return data;
    });
    allLoads = { at: Date.now(), writes, promise };
    promise.catch(() => { if (allLoads?.promise === promise) allLoads = null; });
    return promise;
  },
  // The newest list already downloaded (lets a page draw straight away), unless a change was made since
  peek: () => (lastGood && lastGood.writes === writes ? lastGood.data : null),
  getById: (id) => api.get(`/loads/${id}`),
  create: (data) => api.post('/loads', data).then(changed),
  update: (id, data) => api.put(`/loads/${id}`, data).then(changed),
  delete: (id) => api.delete(`/loads/${id}`).then(changed),
  uploadDoc: (id, formData) => api.post(`/loads/${id}/documents`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  deleteDoc: (id, docId) => api.delete(`/loads/${id}/documents/${docId}`),
  // The trip moves on: { stage, at? } or exact { times, stage?, status? }
  progress: (id, data) => api.post(`/loads/${id}/progress`, data).then(changed),
};

export const driversApi = {
  getAll: () => api.get('/drivers'),
  getById: (id) => api.get(`/drivers/${id}`),
  create: (data) => api.post('/drivers', data),
  update: (id, data) => api.put(`/drivers/${id}`, data).then(changed), // loads show these names
  delete: (id) => api.delete(`/drivers/${id}`).then(changed),
};

export const trucksApi = {
  getAll: () => api.get('/trucks'),
  getById: (id) => api.get(`/trucks/${id}`),
  create: (data) => api.post('/trucks', data),
  update: (id, data) => api.put(`/trucks/${id}`, data).then(changed), // loads show these names
  delete: (id) => api.delete(`/trucks/${id}`).then(changed),
};

export const trailersApi = {
  getAll: () => api.get('/trailers'),
  getById: (id) => api.get(`/trailers/${id}`),
  create: (data) => api.post('/trailers', data),
  update: (id, data) => api.put(`/trailers/${id}`, data).then(changed), // loads show these names
  delete: (id) => api.delete(`/trailers/${id}`).then(changed),
};

export const brokersApi = {
  getAll: () => api.get('/brokers'),
  getById: (id) => api.get(`/brokers/${id}`),
  create: (data) => api.post('/brokers', data),
  update: (id, data) => api.put(`/brokers/${id}`, data).then(changed), // loads show these names
  delete: (id) => api.delete(`/brokers/${id}`).then(changed),
};

export const analyticsApi = {
  getRange: (params) => api.get('/analytics/range', { params }),
};

export const milesApi = {
  calculate: (data) => api.post('/miles/calculate', data),
};

export const placesApi = {
  autocomplete: (q) => api.get('/places/autocomplete', { params: { q } }),
};

export default api;
