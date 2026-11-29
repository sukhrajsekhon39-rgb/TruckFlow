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
  send: (id, { to, cc, message }) => api.post(`/invoices/send/${id}`, { to, cc, message, timeZone: tz() }).then(changed),
};

// The whole loads list is shared by everything that shows it (greeting, dashboard cards,
// reminders, calendar): one request even when several ask at once, reused for a few seconds,
// and dropped as soon as a load changes or the account changes.
const LOADS_TTL = 20 * 1000;
let allLoads = null; // { at, promise }
export const clearLoadsCache = () => { allLoads = null; bootFleet = null; if (window.__tfBoot) window.__tfBoot = null; };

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
const changed = res => { allLoads = null; return res; };

export const loadsApi = {
  getAll: (params) => api.get('/loads', { params }),
  list: ({ force = false } = {}) => {
    if (!force && allLoads && Date.now() - allLoads.at < LOADS_TTL) return allLoads.promise;
    const early = !force && !allLoads && takeBoot('loads');
    if (early) {
      // Use boot.js's copy; if it failed, ask again the normal way
      const promise = early.catch(() => api.get('/loads').then(r => r.data));
      promise.then(d => { if (allLoads?.promise === promise) allLoads.data = d; }).catch(() => {});
      allLoads = { at: Date.now(), promise };
      promise.catch(() => { if (allLoads?.promise === promise) allLoads = null; });
      return promise;
    }
    const promise = api.get('/loads').then(r => { if (allLoads?.promise === promise) allLoads.data = r.data; return r.data; });
    allLoads = { at: Date.now(), promise };
    promise.catch(() => { if (allLoads?.promise === promise) allLoads = null; });
    return promise;
  },
  // The shared list right now, if it's already downloaded (lets a page draw with it straight away)
  peek: () => (allLoads && Date.now() - allLoads.at < LOADS_TTL ? allLoads.data || null : null),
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
  // Read a rate confirmation PDF and get suggested load details (saves nothing)
  readRatecon: (file) => { const fd = new FormData(); fd.append('document', file); return api.post('/loads/ratecon', fd, { headers: { 'Content-Type': 'multipart/form-data' } }); },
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
