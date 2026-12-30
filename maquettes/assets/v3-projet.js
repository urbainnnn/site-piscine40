/* Maquette V3 : comparatif avant / après et demande de devis en 3 étapes */
(() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Avant / après */
  const sl = document.querySelector('[data-ba]');
  if (sl) {
    let v = 50, drag = false, user = false;
    const set = (x) => { v = Math.max(3, Math.min(97, x)); sl.style.setProperty('--x', v + '%'); sl.setAttribute('aria-valuenow', Math.round(v)); };
    const pos = (e) => { const r = sl.getBoundingClientRect(); set((e.clientX - r.left) / r.width * 100); };
    sl.addEventListener('pointerdown', (e) => { drag = user = true; sl.setPointerCapture(e.pointerId); pos(e); });
    sl.addEventListener('pointermove', (e) => { if (drag) pos(e); });
    sl.addEventListener('pointerup', () => { drag = false; });
    sl.addEventListener('pointercancel', () => { drag = false; });
    sl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { user = true; set(v - 5); e.preventDefault(); }
      if (e.key === 'ArrowRight') { user = true; set(v + 5); e.preventDefault(); }
    });
    // Petit mouvement de démonstration quand le comparatif apparaît
    sl.addEventListener('mq-seen', () => {
      if (calm) return;
      setTimeout(() => {
        const t0 = performance.now();
        const a = (t) => {
          if (user) return;
          const k = (t - t0) / 2800;
          if (k > 1) { set(50); return; }
          set(50 + Math.sin(k * Math.PI * 2) * 30 * (1 - k));
          requestAnimationFrame(a);
        };
        requestAnimationFrame(a);
      }, 400);
    });
  }

  /* Devis en 3 étapes */
  const f = document.getElementById('devis-form');
  if (!f) return;
  const labels = { lagon: 'Piscine lagon', trad: 'Piscine traditionnelle', reno: 'Rénovation / liner', entretien: 'Entretien', maconnerie: 'Maçonnerie / autre' };
  const info = ['Ensuite : votre commune, puis vos coordonnées.', 'Dernière étape ensuite : vos coordonnées.', 'On vous rappelle pour organiser la visite.'];
  const keep = f.innerHTML;
  let step = 1, choice = 'lagon', when = 'Dès que possible';
  const q = (s) => f.querySelector(s), qa = (s) => [...f.querySelectorAll(s)];
  const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const pickOpt = (v) => { choice = v; qa('.opt').forEach((o) => o.classList.toggle('on', o.dataset.v === v)); };
  function go(n) {
    step = n;
    qa('.st').forEach((x) => x.classList.toggle('on', +x.dataset.st === n));
    qa('.prog span').forEach((x, i) => x.classList.toggle('on', i < n));
    q('.stepn b').textContent = n;
    q('.back').classList.toggle('on', n > 1);
    q('.info').textContent = info[n - 1];
    q('.go').textContent = n < 3 ? 'Continuer →' : 'Envoyer ma demande';
    if (n === 3) q('.recap').innerHTML = 'Votre demande : <b>' + labels[choice] + '</b> à <b>' + esc(q('[name=commune]').value || '—') + '</b> · ' + when.toLowerCase();
    const first = q('.st.on input');
    if (first && n > 1) setTimeout(() => first.focus({ preventScroll: true }), 300);
  }
  function init() {
    pickOpt(choice);
    qa('.opt').forEach((o) => { o.onclick = () => { pickOpt(o.dataset.v); setTimeout(() => go(2), 280); }; });
    qa('.chip').forEach((c) => { c.onclick = () => { qa('.chip').forEach((x) => x.classList.toggle('on', x === c)); when = c.textContent; }; });
    q('.back').onclick = () => go(step - 1);
  }
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!q('.st')) return;
    const bad = qa('.st.on [required]').filter((x) => !x.value.trim() || (x.type === 'tel' && x.value.replace(/\D/g, '').length < 10));
    qa('.err').forEach((x) => x.classList.remove('err'));
    if (bad.length) {
      bad.forEach((x) => { void x.offsetWidth; x.classList.add('err'); });
      bad[0].focus();
      window.mqSay && window.mqSay(bad.some((x) => x.type === 'tel' && x.value.trim()) ? 'Le numéro de téléphone doit compter 10 chiffres.' : 'Merci de remplir les champs indiqués.');
      return;
    }
    if (step < 3) { go(step + 1); return; }
    f.style.minHeight = f.offsetHeight + 'px';
    f.innerHTML = '<div class="mq-ok" role="status"><svg viewBox="0 0 74 74" fill="none" stroke="#548ab3" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><circle cx="37" cy="37" r="30"/><path d="M24 38l9 9 17-19"/></svg><h3>Demande envoyée\u00a0!</h3><p>Merci, Piscine 40 vous rappelle rapidement pour organiser la visite de votre terrain.</p><small>Démonstration\u00a0: sur le vrai site, la demande arrivera directement par e-mail chez Piscine 40.</small><button type="button">Faire une autre demande</button></div>';
    q('.mq-ok button').onclick = () => { f.innerHTML = keep; f.style.minHeight = ''; step = 1; when = 'Dès que possible'; init(); go(1); };
  });
  f.addEventListener('input', (e) => e.target.classList.remove('err'));
  init();

  /* Les grandes photos du haut choisissent directement le projet */
  document.querySelectorAll('[data-pick]').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tile').forEach((x) => x.classList.toggle('on', x === t));
    if (!q('.st')) { f.innerHTML = keep; f.style.minHeight = ''; init(); }
    pickOpt(t.dataset.pick); go(1);
  }));
})();
