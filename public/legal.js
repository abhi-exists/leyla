fetch('/api/config')
  .then((r) => (r.ok ? r.json() : null))
  .then((cfg) => {
    const el = document.getElementById('contactEmail');
    if (el && cfg && cfg.contactEmail) el.textContent = cfg.contactEmail;
  })
  .catch(() => {});
