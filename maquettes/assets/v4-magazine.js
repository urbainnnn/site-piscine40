/* Maquette V4 : galerie qui défile (flèches, glisser, défilement automatique) */
(() => {
  const sc = document.querySelector('.scroller');
  if (!sc) return;
  const prev = document.querySelector('.arrows .prev'), next = document.querySelector('.arrows .next');
  const bar = document.querySelector('.prog4 i');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stepW = () => { const f = sc.querySelector('figure:nth-child(2)'); return f ? f.offsetWidth + 18 : 360; };
  const max = () => sc.scrollWidth - sc.clientWidth;
  const go = (dir) => {
    if (dir > 0 && sc.scrollLeft >= max() - 4) sc.scrollTo({ left: 0, behavior: 'smooth' });
    else sc.scrollBy({ left: dir * stepW(), behavior: 'smooth' });
  };
  const upd = () => {
    const k = max() > 0 ? sc.scrollLeft / max() : 0;
    bar.style.width = (12 + k * 88) + '%';
    prev.classList.toggle('on', sc.scrollLeft > 4);
    next.classList.toggle('on', sc.scrollLeft < max() - 4);
  };
  prev.onclick = () => { pause(); go(-1); };
  next.onclick = () => { pause(); go(1); };
  sc.addEventListener('scroll', upd, { passive: true });
  upd();

  // Glisser à la souris
  let down = false, x0 = 0, l0 = 0, moved = 0;
  sc.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    down = true; moved = 0; x0 = e.clientX; l0 = sc.scrollLeft; sc.dataset.dragged = '0'; pause();
  });
  addEventListener('pointermove', (e) => {
    if (!down) return;
    const d = e.clientX - x0; moved = Math.max(moved, Math.abs(d));
    if (moved > 6) { sc.classList.add('drag'); sc.dataset.dragged = '1'; }
    sc.scrollLeft = l0 - d;
  });
  addEventListener('pointerup', () => {
    if (!down) return;
    down = false; sc.classList.remove('drag');
    setTimeout(() => { sc.dataset.dragged = '0'; }, 50);
  });

  // Défilement automatique, en pause au survol ou après une action
  let timer = null, until = 0;
  const pause = () => { until = Date.now() + 8000; };
  sc.addEventListener('mouseenter', () => { until = Infinity; });
  sc.addEventListener('mouseleave', () => { until = Date.now() + 1500; });
  sc.addEventListener('touchstart', pause, { passive: true });
  if (!calm) {
    new IntersectionObserver((es) => es.forEach((e) => {
      clearInterval(timer);
      if (e.isIntersecting) timer = setInterval(() => { if (Date.now() > until && !document.hidden) go(1); }, 3800);
    }), { threshold: 0.4 }).observe(sc);
  }
})();
