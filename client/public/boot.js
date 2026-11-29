// Starts the first requests while the main app script is still downloading, so a signed-in
// page has its data sooner. The app picks these up (see utils/api.js and auth/AuthContext.js);
// if anything here fails, the app simply asks again. Read-only GET requests only.
(function () {
  var path = location.pathname;
  if (!/^\/(dashboard|loads|calendar|drivers|trucks|trailers|brokers|analytics|settings)(\/|$)/.test(path)) return;
  function get(url) {
    var p = fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'TruckFlow' } })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
    p.catch(function () {}); // the app handles failures; don't log unhandled rejections
    return p;
  }
  var boot = { me: get('/api/auth/me'), loads: get('/api/loads') };
  if (path.indexOf('/dashboard') === 0) {
    boot.fleet = Promise.all([get('/api/drivers'), get('/api/trucks'), get('/api/trailers')]);
    boot.fleet.catch(function () {});
  }
  window.__tfBoot = boot;
})();
