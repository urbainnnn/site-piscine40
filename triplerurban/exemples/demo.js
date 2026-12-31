(()=>{
const bar=document.querySelector('.tu-bar');const setBar=()=>document.documentElement.style.setProperty('--tubar',(bar?bar.offsetHeight:0)+'px');setBar();addEventListener('resize',setBar);
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target);}}),{threshold:.12,rootMargin:'0px 0px -30px'});
document.querySelectorAll('.rv').forEach(el=>io.observe(el));
// Menu téléphone
const b=document.querySelector('.tu-burger');
if(b){b.addEventListener('click',()=>{const o=document.body.classList.toggle('tu-open');b.setAttribute('aria-expanded',o);});
  document.querySelectorAll('.menu a').forEach(a=>a.addEventListener('click',()=>{document.body.classList.remove('tu-open');b.setAttribute('aria-expanded','false');}));}
// En-tête au défilement
const h=document.querySelector('[data-sticky]');if(h){const f=()=>h.classList.toggle('scrolled',scrollY>30);addEventListener('scroll',f,{passive:true});f();}
// Formulaires de démonstration
document.querySelectorAll('form[data-demo]').forEach(f=>f.addEventListener('submit',e=>{e.preventDefault();
  let ok=true;f.querySelectorAll('[required]').forEach(i=>{i.classList.remove('tu-err');if(!i.value.trim()){ok=false;void i.offsetWidth;i.classList.add('tu-err');}});
  if(!ok)return;
  f.innerHTML=`<div class="tu-ok"><div class="ck">✓</div><h3>${f.dataset.title||'Demande envoyée\u00a0!'}</h3><p>${f.dataset.text||'Merci, nous vous rappelons rapidement.'}</p><small>Site de démonstration\u00a0: aucune demande n'est réellement envoyée.</small></div>`;}));
// Lien vers le Studio
const t=document.createElement('div');t.className='tu-toast';document.body.appendChild(t);let tt;
document.querySelectorAll('a[href^="tel:"]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();t.textContent='Site de démonstration\u00a0: ce numéro est fictif.';t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),2600);}));
})();
