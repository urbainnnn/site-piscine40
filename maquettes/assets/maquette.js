/* Animations et interactions communes aux maquettes Piscine 40 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const body = document.body;
  const TEL = body.dataset.tel || '0665671412';
  const TEL_TXT = TEL.replace(/(\d{2})(?=\d)/g, '$1 ');

  /* Message pour les boutons qui n'ont pas de destination dans la maquette */
  const toast = $('#mq-toast');
  let th;
  const say = (msg) => {
    if (!toast) return;
    toast.textContent = msg;
    toast.style.opacity = 1; toast.style.transform = 'translate(-50%,0)';
    clearTimeout(th);
    th = setTimeout(() => { toast.style.opacity = 0; toast.style.transform = 'translate(-50%,20px)'; }, 2800);
  };
  window.mqSay = say;
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a || a.hasAttribute('href') || a.dataset.open || a.dataset.pick) return;
    e.preventDefault();
    say('C\'est une maquette : ce bouton fonctionnera sur le vrai site.');
  });

  /* Liens téléphone */
  $$('a').forEach((a) => {
    if (!a.hasAttribute('href') && a.textContent.replace(/\D/g, '') === TEL) a.href = 'tel:' + TEL;
  });

  /* Apparition au défilement */
  const sel = body.dataset.rv || '';
  if (sel) $$(sel).forEach((el) => el.classList.add('mq-rv'));
  // Décalage en cascade pour les éléments voisins
  $$('[data-stagger]').forEach((g) => [...g.children].forEach((c, i) => {
    c.classList.add('mq-rv'); c.style.setProperty('--d', (i * 0.09).toFixed(2) + 's');
  }));
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('mq-in');
    if (e.target.matches('[data-count]')) count(e.target);
    if (e.target.matches('[data-draw]')) e.target.classList.add('drawn');
    if (e.target.matches('[data-ba]')) e.target.dispatchEvent(new Event('mq-seen'));
    io.unobserve(e.target);
  }), { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  $$('.mq-rv,[data-count],[data-draw],[data-ba]').forEach((el) => io.observe(el));

  /* Lettres une par une */
  $$('[data-letters]').forEach((el) => {
    const t = el.textContent; el.textContent = ''; el.classList.add('mq-letters');
    [...t].forEach((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch; s.style.animationDelay = (0.25 + i * 0.08) + 's';
      el.appendChild(s);
    });
    el.setAttribute('aria-label', t);
  });

  /* Compteurs */
  function count(el) {
    const m = el.textContent.match(/^(\D*)(\d+)(.*)$/s);
    if (!m || calm) return;
    const end = +m[2], t0 = performance.now(), dur = 1400;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), v = Math.round(end * (1 - Math.pow(1 - k, 3)));
      el.textContent = m[1] + v + m[3];
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* Diaporama (photos qui se remplacent en fondu) */
  $$('[data-slides]').forEach((box) => {
    const imgs = $$('img', box); let i = 0;
    imgs[0].classList.add('on');
    if (calm || imgs.length < 2) return;
    setInterval(() => { imgs[i].classList.remove('on'); i = (i + 1) % imgs.length; imgs[i].classList.add('on'); }, +box.dataset.slides || 4000);
  });

  /* Visionneuse photos */
  const lb = document.createElement('div');
  lb.className = 'mq-lb'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-label', 'Photos');
  lb.innerHTML = '<img alt=""><button class="x" aria-label="Fermer">✕</button><button class="p" aria-label="Photo précédente">←</button><button class="n" aria-label="Photo suivante">→</button><div class="c"></div>';
  body.appendChild(lb);
  let list = [], cur = 0, lastFocus;
  const lbImg = $('img', lb);
  const show = (k) => {
    cur = (k + list.length) % list.length;
    lbImg.classList.add('out');
    setTimeout(() => {
      lbImg.src = list[cur].src;
      lbImg.onload = () => lbImg.classList.remove('out');
      $('.c', lb).textContent = (list[cur].cap ? list[cur].cap + ' · ' : '') + (cur + 1) + ' / ' + list.length;
    }, 160);
  };
  const openLb = (group, k = 0) => {
    const seen = new Set();
    list = $$('img', group).filter((im) => !im.closest('[aria-hidden="true"]')).map((im) => ({
      src: im.currentSrc || im.src,
      cap: (im.closest('figure') && $('figcaption b', im.closest('figure')) || {}).textContent || im.alt || '',
    })).filter((x) => !seen.has(x.src) && seen.add(x.src));
    if (!list.length) return;
    lastFocus = document.activeElement;
    lb.classList.add('on'); body.style.overflow = 'hidden';
    show(k); $('.x', lb).focus();
  };
  const closeLb = () => { lb.classList.remove('on'); body.style.overflow = ''; lastFocus && lastFocus.focus(); };
  $('.x', lb).onclick = closeLb;
  $('.p', lb).onclick = () => show(cur - 1);
  $('.n', lb).onclick = () => show(cur + 1);
  lb.addEventListener('click', (e) => { if (e.target === lb) closeLb(); });
  let sx = null;
  lb.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', (e) => { if (sx === null) return; const d = e.changedTouches[0].clientX - sx; if (Math.abs(d) > 50) show(cur + (d < 0 ? 1 : -1)); sx = null; });
  document.addEventListener('keydown', (e) => {
    if (lb.classList.contains('on')) {
      if (e.key === 'Escape') closeLb();
      if (e.key === 'ArrowRight') show(cur + 1);
      if (e.key === 'ArrowLeft') show(cur - 1);
    }
  });
  $$('[data-lightbox]').forEach((group) => {
    group.addEventListener('click', (e) => {
      const im = e.target.closest('img'); if (!im || group.dataset.dragged === '1') return;
      const srcs = [...new Set($$('img', group).map((x) => x.currentSrc || x.src))];
      openLb(group, Math.max(0, srcs.indexOf(im.currentSrc || im.src)));
    });
  });
  $$('[data-open-lightbox]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); const g = $(b.dataset.openLightbox); g && openLb(g, 0); }));

  /* Formulaires de démonstration */
  const okHTML = (dark, title, text, again) => `<div class="mq-ok" role="status"><svg viewBox="0 0 74 74" fill="none" stroke="${dark ? '#bdd0eb' : '#548ab3'}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><circle cx="37" cy="37" r="30"/><path d="M24 38l9 9 17-19"/></svg><h3>${title || 'Demande envoyée\u00a0!'}</h3><p>${text || 'Merci, Piscine 40 vous rappelle rapidement pour organiser la visite.'}</p><small>Démonstration\u00a0: sur le vrai site, le message arrivera directement par e-mail chez Piscine 40.</small><button type="button">${again || 'Faire une autre demande'}</button></div>`;
  window.mqDemoForm = (form, onReset) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const bad = $$('[required]', form).filter((f) => !f.value.trim() || (f.type === 'tel' && f.value.replace(/\D/g, '').length < 10));
      $$('.err', form).forEach((f) => f.classList.remove('err'));
      if (bad.length) {
        bad.forEach((f) => { void f.offsetWidth; f.classList.add('err'); });
        bad[0].focus();
        say(bad.some((f) => f.type === 'tel' && f.value.trim()) ? 'Le numéro de téléphone doit compter 10 chiffres.' : 'Merci de remplir les champs indiqués.');
        return;
      }
      const keep = form.innerHTML, h = form.offsetHeight;
      form.style.minHeight = h + 'px';
      form.innerHTML = okHTML(form.dataset.dark === '1', form.dataset.title, form.dataset.text, form.dataset.again);
      $('.mq-ok button', form).onclick = () => { form.innerHTML = keep; form.style.minHeight = ''; $$('input,textarea', form).forEach((f) => { f.value = ''; }); onReset && onReset(); };
    });
    form.addEventListener('input', (e) => e.target.classList.remove('err'));
  };
  $$('form.mq-form[data-demo]').forEach((f) => window.mqDemoForm(f));

  /* Fenêtres */
  $$('[data-open]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    const m = $(b.dataset.open); if (!m) return;
    m.classList.add('on'); body.style.overflow = 'hidden';
    setTimeout(() => { const f = $('input,textarea', m); f && f.focus(); }, 350);
  }));
  $$('.mq-modal').forEach((m) => {
    const close = () => { m.classList.remove('on'); body.style.overflow = ''; };
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('.close')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && m.classList.contains('on')) close(); });
  });

  /* Menu sur téléphone */
  const nav = $('[data-nav]');
  if (nav) {
    const links = $$('a[href^="#"]', nav).filter((a) => !a.classList.contains('btn'));
    const menu = document.createElement('div');
    menu.className = 'mq-menu'; menu.setAttribute('aria-hidden', 'true');
    menu.innerHTML = '<button class="close" aria-label="Fermer le menu">✕</button>' +
      links.map((a, i) => `<a href="${a.getAttribute('href')}" style="transition-delay:${0.15 + i * 0.06}s">${a.textContent}</a>`).join('') +
      `<a class="tel" href="tel:${TEL}" style="transition-delay:${0.15 + links.length * 0.06}s">Appeler le ${TEL_TXT}</a>`;
    body.appendChild(menu);
    const burger = document.createElement('button');
    burger.className = 'mq-burger' + (nav.dataset.nav === 'light' ? ' light' : '');
    burger.setAttribute('aria-label', 'Ouvrir le menu'); burger.innerHTML = '<i></i>';
    (nav.closest('nav') || nav.parentElement).appendChild(burger);
    const set = (on) => { menu.classList.toggle('on', on); menu.setAttribute('aria-hidden', on ? 'false' : 'true'); body.style.overflow = on ? 'hidden' : ''; };
    burger.onclick = () => set(true);
    menu.addEventListener('click', (e) => { if (e.target.closest('a,.close')) set(false); });
  }

  /* Barre d'appel sur téléphone et bouton retour en haut */
  const cta = document.createElement('div');
  cta.className = 'mq-cta';
  cta.innerHTML = `<a href="tel:${TEL}">Appeler</a><a class="main" href="${body.dataset.cta || '#contact'}" ${body.dataset.ctaOpen ? `data-open="${body.dataset.ctaOpen}"` : ''}>Devis gratuit</a>`;
  body.appendChild(cta);
  if (body.dataset.ctaOpen) $('a.main', cta).addEventListener('click', (e) => { e.preventDefault(); $(body.dataset.ctaOpen).classList.add('on'); body.style.overflow = 'hidden'; });
  const top = document.createElement('button');
  top.className = 'mq-top'; top.setAttribute('aria-label', 'Revenir en haut'); top.textContent = '↑';
  top.onclick = () => scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  body.appendChild(top);
  const onScroll = () => {
    const y = scrollY, end = document.documentElement.scrollHeight - innerHeight - 260;
    cta.classList.toggle('on', y > 500 && y < end);
    top.classList.toggle('on', y > 900);
    if (!calm) $$('[data-parallax]').forEach((el) => {
      const r = el.parentElement.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      el.style.transform = `translateY(${((r.top + r.height / 2 - innerHeight / 2) * -(+el.dataset.parallax || 0.12)).toFixed(1)}px) scale(1.15)`;
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();
