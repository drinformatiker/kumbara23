// Prüft beim Laden, ob der Server antwortet
(async () => {
  const el = document.getElementById('status');
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error(res.status);
    el.textContent = 'erreichbar';
    el.className = 'ok';
  } catch {
    el.textContent = 'nicht erreichbar';
    el.className = 'fehler';
  }
})();
