// Espace admin du Studio Tripler Urban (Cloudflare Worker + stockage KV "DATA").
// - POST /api/demande                 : demande de devis envoyée par le site du studio
// - POST /api/questionnaire/<slug>    : réponses d'un client à un questionnaire (renvoie l'id de la réponse)
// - POST /api/fichier/<slug>/<id>     : image ou PDF joint à une réponse (corps brut, ?nom=)
// - /admin                            : tableau de bord protégé par le secret ADMIN_PASSWORD

const SEED = [{
  slug: "piscine40",
  client: "Piscine 40",
  url: "https://piscine40.triplerurban.fr/maquettes/#questionnaire",
  envoye_le: "2026-12-30",
  note: "Choix entre les maquettes V1 à V4 et questions pour la suite du site.",
}, {
  slug: "projet-piscine",
  client: "Projet piscine (nouveau client)",
  url: "https://piscine40.triplerurban.fr/maquettes/#questionnaire",
  envoye_le: "2026-12-31",
  note: "Choix des maquettes, style et couleurs, images jointes.",
}];
const MAX_FILE = 10 * 1024 * 1024, MAX_FILES = 12;
const FILE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/heic", "image/heif", "image/svg+xml", "application/pdf"];

const SESSION_HOURS = 12;
const enc = new TextEncoder();

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (p.startsWith("/api/")) return await api(req, env, p);
      if (p === "/" ) return Response.redirect(url.origin + "/admin", 302);
      if (p.startsWith("/admin")) return await admin(req, env, url, p);
      return text("Page introuvable", 404);
    } catch (e) {
      return text("Erreur : " + (e && e.message || e), 500);
    }
  },
};

/* ---------------- API publique ---------------- */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

async function api(req, env, p) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, erreur: "Méthode non autorisée" }, 405);
  const ip = req.headers.get("CF-Connecting-IP") || "?";
  const mf = p.match(/^\/api\/fichier\/([a-z0-9-]{1,60})\/([\w-]{10,80})$/);
  if (mf) {
    if (!(await allow(env, "up:" + ip, 40, 3600))) return json({ ok: false, erreur: "Trop d'envois, réessayez plus tard." }, 429);
    return upload(req, env, mf[1], mf[2]);
  }
  if (!(await allow(env, "api:" + ip, 30, 600))) return json({ ok: false, erreur: "Trop de demandes, réessayez plus tard." }, 429);
  let body;
  try {
    const raw = await req.text();
    if (raw.length > 150000) return json({ ok: false, erreur: "Message trop long" }, 413);
    body = JSON.parse(raw);
  } catch { return json({ ok: false, erreur: "Format invalide" }, 400); }
  if (body.site) return json({ ok: true }); // champ piège rempli : robot, on ignore sans le dire

  const now = new Date().toISOString();
  const id = now.replace(/[:.]/g, "-") + "-" + rand(4);

  if (p === "/api/demande") {
    const d = {
      date: now,
      nom: cut(body.nom, 120),
      activite: cut(body.activite, 120),
      contact: cut(body.contact, 200),
      besoins: Array.isArray(body.besoins) ? body.besoins.slice(0, 6).map(b => cut(b, 40)) : [],
      message: cut(body.message, 4000),
      source: cut(body.source, 120),
      statut: "nouvelle",
    };
    if (!d.nom || !d.contact) return json({ ok: false, erreur: "Nom et contact obligatoires" }, 400);
    await env.DATA.put("demande:" + id, JSON.stringify(d), { metadata: meta(d) });
    return json({ ok: true });
  }

  const m = p.match(/^\/api\/questionnaire\/([a-z0-9-]{1,60})$/);
  if (m) {
    await seed(env);
    const q = await env.DATA.get("questionnaire:" + m[1], "json");
    if (!q) return json({ ok: false, erreur: "Questionnaire inconnu" }, 404);
    const sections = (Array.isArray(body.reponses) ? body.reponses : []).slice(0, 20).map(x => ({
      titre: cut(x && x.titre, 120),
      items: (Array.isArray(x && x.items) ? x.items : []).slice(0, 80).map(it => ({ q: cut(it && it.q, 300), r: cut(it && it.r, 4000) })).filter(it => it.r),
    })).filter(x => x.items.length);
    const r = { date: now, nom: cut(body.nom, 120), texte: cut(body.texte, 50000), sections, source: cut(body.source, 120), fichiers_annonces: Math.min(MAX_FILES, Math.max(0, parseInt(body.fichiers, 10) || 0)) };
    if (!r.texte && !sections.length) return json({ ok: false, erreur: "Réponses vides" }, 400);
    await env.DATA.put(`reponse:${m[1]}:${id}`, JSON.stringify(r), { metadata: { date: now, nom: r.nom } });
    return json({ ok: true, id });
  }
  return json({ ok: false, erreur: "Adresse inconnue" }, 404);
}

async function upload(req, env, slug, rid) {
  const type = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!FILE_TYPES.includes(type)) return json({ ok: false, erreur: "Format non accepté (images ou PDF)." }, 415);
  if (!(await env.DATA.get(`reponse:${slug}:${rid}`))) return json({ ok: false, erreur: "Réponse inconnue" }, 404);
  if ((+req.headers.get("Content-Length") || 0) > MAX_FILE) return json({ ok: false, erreur: "Fichier trop lourd (10 Mo maximum)." }, 413);
  const deja = await listAll(env, `fichier:${slug}:${rid}:`);
  if (deja.length >= MAX_FILES) return json({ ok: false, erreur: "Trop de fichiers pour une même réponse." }, 413);
  const buf = await req.arrayBuffer();
  if (!buf.byteLength) return json({ ok: false, erreur: "Fichier vide" }, 400);
  if (buf.byteLength > MAX_FILE) return json({ ok: false, erreur: "Fichier trop lourd (10 Mo maximum)." }, 413);
  const nom = cut(new URL(req.url).searchParams.get("nom"), 120).replace(/[\\/:*?"<>|]+/g, "_") || "fichier";
  const fid = String(Date.now()).slice(-8) + rand(3);
  await env.DATA.put(`fichier:${slug}:${rid}:${fid}`, buf, { metadata: { type, nom, taille: buf.byteLength } });
  return json({ ok: true });
}

/* ---------------- Admin ---------------- */
async function admin(req, env, url, p) {
  if (!env.ADMIN_PASSWORD) return page("Configuration", `<div class="card narrow"><h1>Presque prêt</h1>
    <p>Le mot de passe de l'espace admin n'est pas encore défini.</p>
    <ol><li>Sur dash.cloudflare.com, ouvrez <b>Workers &amp; Pages</b>, puis le Worker <b>triplerurban-admin</b>.</li>
    <li>Allez dans <b>Settings</b>, puis <b>Variables and Secrets</b>, et cliquez sur <b>Add</b>.</li>
    <li>Type <b>Secret</b>, nom <code>ADMIN_PASSWORD</code>, et votre mot de passe en valeur. Enregistrez.</li></ol></div>`);

  if (req.method === "POST" && !sameOrigin(req, url)) return text("Requête refusée", 403);

  if (p === "/admin/login" && req.method === "POST") {
    const ip = req.headers.get("CF-Connecting-IP") || "?";
    if (!(await allow(env, "login:" + ip, 8, 900))) return loginPage("Trop d'essais. Réessayez dans un quart d'heure.", 429);
    const f = await req.formData();
    const ok = await same(String(f.get("password") || ""), env.ADMIN_PASSWORD);
    if (!ok) { await sleep(800); return loginPage("Mot de passe incorrect.", 401); }
    const exp = Date.now() + SESSION_HOURS * 3600e3;
    const tok = exp + "." + (await sign(env, String(exp)));
    return new Response(null, { status: 303, headers: { Location: "/admin", "Set-Cookie": `tu_admin=${tok}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}` } });
  }
  if (p === "/admin/logout") {
    return new Response(null, { status: 303, headers: { Location: "/admin", "Set-Cookie": "tu_admin=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" } });
  }
  if (!(await logged(req, env))) return loginPage("");

  await seed(env);

  // actions
  let m;
  if (req.method === "POST" && (m = p.match(/^\/admin\/demande\/([\w-]+)\/(statut|supprimer)$/))) {
    const k = "demande:" + m[1];
    if (m[2] === "supprimer") await env.DATA.delete(k);
    else {
      const d = await env.DATA.get(k, "json");
      if (d) { d.statut = d.statut === "traitée" ? "nouvelle" : "traitée"; await env.DATA.put(k, JSON.stringify(d), { metadata: meta(d) }); }
    }
    return back("/admin");
  }
  if (req.method === "POST" && p === "/admin/questionnaires") {
    const f = await req.formData();
    const client = cut(f.get("client"), 120);
    const slug = (cut(f.get("slug"), 60) || client).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!client || !slug) return back("/admin?v=questionnaires");
    const q = { slug, client, url: cut(f.get("url"), 400), envoye_le: cut(f.get("envoye_le"), 20) || new Date().toISOString().slice(0, 10), note: cut(f.get("note"), 400) };
    await env.DATA.put("questionnaire:" + slug, JSON.stringify(q));
    return back("/admin?v=questionnaires");
  }
  if (req.method === "POST" && (m = p.match(/^\/admin\/q\/([a-z0-9-]+)\/reponse\/([\w-]+)\/supprimer$/))) {
    await env.DATA.delete(`reponse:${m[1]}:${m[2]}`);
    for (const k of await listAll(env, `fichier:${m[1]}:${m[2]}:`)) await env.DATA.delete(k.name);
    return back("/admin/q/" + m[1]);
  }
  if (req.method === "POST" && (m = p.match(/^\/admin\/questionnaire\/([a-z0-9-]+)\/supprimer$/))) {
    await env.DATA.delete("questionnaire:" + m[1]);
    await env.DATA.put("seeded:" + m[1], "1");
    return back("/admin?v=questionnaires");
  }

  // pages
  if ((m = p.match(/^\/admin\/fichier\/([a-z0-9-]+)\/([\w-]+)\/([\w-]+)$/))) return fichier(env, m[1], m[2], m[3], url.searchParams.has("dl"));
  if ((m = p.match(/^\/admin\/q\/([a-z0-9-]+)$/))) return questionnairePage(env, m[1]);
  if ((m = p.match(/^\/admin\/demande\/([\w-]+)$/))) return demandePage(env, m[1]);
  return dashboard(env, url.searchParams.get("v") === "questionnaires" ? "questionnaires" : "demandes");
}

async function dashboard(env, v) {
  const dem = (await listAll(env, "demande:")).sort((a, b) => b.name.localeCompare(a.name));
  const qs = await Promise.all((await listAll(env, "questionnaire:")).map(k => env.DATA.get(k.name, "json")));
  const counts = {};
  const last = {}, nf = {};
  for (const r of await listAll(env, "reponse:")) { const s = r.name.split(":")[1]; counts[s] = (counts[s] || 0) + 1; const d = (r.metadata || {}).date || ""; if (d > (last[s] || "")) last[s] = d; }
  for (const f of await listAll(env, "fichier:")) { const s = f.name.split(":")[1]; nf[s] = (nf[s] || 0) + 1; }
  const nouv = dem.filter(d => (d.metadata || {}).statut !== "traitée").length;

  const dList = dem.length ? dem.map(k => {
    const d = k.metadata || {}; const id = k.name.slice(8);
    return `<a class="row ${d.statut === "traitée" ? "done" : ""}" href="/admin/demande/${id}">
      <span class="av">${ICON.mail}</span>
      <span><b>${esc(d.nom || "Sans nom")}</b><small>${esc([d.activite, (d.besoins || []).join(", ")].filter(Boolean).join(" · ") || "—")}</small><small class="ex">${esc(d.extrait || "")}</small></span>
      <span class="r"><span class="st ${d.statut === "traitée" ? "ok" : ""}">${d.statut === "traitée" ? "Traitée" : "Nouvelle"}</span><small>${esc(fmt(d.date))}</small></span></a>`;
  }).join("") : `<p class="empty">Aucune demande pour l'instant. Elles arriveront ici dès qu'un visiteur remplit le formulaire du site.</p>`;

  const qList = qs.filter(Boolean).sort((a, b) => (b.envoye_le || "").localeCompare(a.envoye_le || "")).map(q => `
    <a class="row" href="/admin/q/${q.slug}"><span class="av q">${ICON.quest}</span>
      <span><b>${esc(q.client)}</b><small>Envoyé le ${esc(fmtDay(q.envoye_le))}${q.note ? " · " + esc(q.note) : ""}</small>${last[q.slug] ? `<small class="ex">Dernière réponse le ${esc(fmt(last[q.slug]))}${nf[q.slug] ? " · " + nf[q.slug] + " fichier" + (nf[q.slug] > 1 ? "s" : "") : ""}</small>` : ""}</span>
      <span class="r"><span class="st ${counts[q.slug] ? "ok" : "wait"}">${counts[q.slug] ? counts[q.slug] + " réponse" + (counts[q.slug] > 1 ? "s" : "") : "En attente"}</span></span></a>`).join("")
    || `<p class="empty">Aucun questionnaire enregistré.</p>`;

  const body = `
  <div class="tabs"><a href="/admin" class="${v === "demandes" ? "on" : ""}">Demandes de devis <span class="n">${nouv}</span></a><a href="/admin?v=questionnaires" class="${v === "questionnaires" ? "on" : ""}">Questionnaires <span class="n">${qs.filter(Boolean).length}</span></a></div>
  ${v === "demandes" ? `<div class="card"><h2>Demandes de devis</h2><p class="sub">Envoyées depuis le formulaire du site du studio.</p><div class="list">${dList}</div></div>` : `
  <div class="card"><h2>Questionnaires envoyés</h2><p class="sub">Les questionnaires envoyés aux clients, et leurs réponses.</p><div class="list">${qList}</div></div>
  <details class="card add"><summary>Ajouter un questionnaire envoyé</summary>
    <form method="post" action="/admin/questionnaires" class="grid">
      <label>Client<input name="client" required placeholder="Ex. Boulangerie Dupont"></label>
      <label>Identifiant (facultatif)<input name="slug" placeholder="boulangerie-dupont"></label>
      <label>Lien envoyé<input name="url" placeholder="https://…"></label>
      <label>Envoyé le<input name="envoye_le" type="date"></label>
      <label class="full">Note<input name="note" placeholder="Ce que contient le questionnaire"></label>
      <button class="btn full">Enregistrer</button>
    </form>
    <p class="hint">Pour recevoir les réponses ici, la page du questionnaire doit les envoyer à <code>/api/questionnaire/&lt;identifiant&gt;</code>.</p>
  </details>`}`;
  return page("Tableau de bord", body, true);
}

async function demandePage(env, id) {
  const d = await env.DATA.get("demande:" + id, "json");
  if (!d) return page("Introuvable", `<div class="card"><p>Cette demande n'existe plus. <a href="/admin">Retour</a></p></div>`, true);
  const isMail = /@/.test(d.contact), tel = (d.contact || "").replace(/[^\d+]/g, "");
  const body = `<a class="backl" href="/admin">← Toutes les demandes</a>
  <div class="card"><div class="dh"><div><h2>${esc(d.nom)}</h2><p class="sub">${esc(d.activite || "Activité non précisée")} · reçue le ${esc(fmt(d.date))}</p></div><span class="st big ${d.statut === "traitée" ? "ok" : ""}">${d.statut === "traitée" ? "Traitée" : "Nouvelle"}</span></div>
    <dl><dt>Contact</dt><dd>${esc(d.contact)} ${isMail ? `<a class="mini" href="mailto:${esc(d.contact)}">Écrire</a>` : tel.length >= 9 ? `<a class="mini" href="tel:${esc(tel)}">Appeler</a>` : ""}</dd>
    <dt>Besoin</dt><dd>${esc((d.besoins || []).join(", ") || "Non précisé")}</dd>
    <dt>Message</dt><dd class="msg">${esc(d.message || "—")}</dd>
    <dt>Envoyée depuis</dt><dd>${esc(d.source || "—")}</dd></dl>
    <div class="actions"><form method="post" action="/admin/demande/${id}/statut"><button class="btn">${d.statut === "traitée" ? "Remettre en nouvelle" : "Marquer comme traitée"}</button></form>
    <form method="post" action="/admin/demande/${id}/supprimer" onsubmit="return confirm('Supprimer cette demande ?')"><button class="btn ghost">Supprimer</button></form></div></div>`;
  return page(d.nom || "Demande", body, true);
}

async function questionnairePage(env, slug) {
  const q = await env.DATA.get("questionnaire:" + slug, "json");
  if (!q) return page("Introuvable", `<div class="card"><p>Questionnaire introuvable. <a href="/admin?v=questionnaires">Retour</a></p></div>`, true);
  const keys = (await listAll(env, `reponse:${slug}:`)).sort((a, b) => b.name.localeCompare(a.name));
  const reps = await Promise.all(keys.map(k => env.DATA.get(k.name, "json")));
  const files = await listAll(env, `fichier:${slug}:`);
  const byRep = {};
  for (const k of files) { const [, , rid, fid] = k.name.split(":"); (byRep[rid] = byRep[rid] || []).push({ fid, ...(k.metadata || {}) }); }

  const block = (r, i) => {
    const rid = keys[i].name.split(":")[2];
    const fs = (byRep[rid] || []).sort((a, b) => a.fid.localeCompare(b.fid));
    const manque = (r.fichiers_annonces || 0) - fs.length;
    const gal = fs.length ? `<div class="files">${fs.map(f => {
      const u = `/admin/fichier/${slug}/${rid}/${f.fid}`, img = /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(f.type || "");
      return `<figure class="file">${img ? `<a href="${u}" target="_blank" rel="noopener" class="th"><img src="${u}" alt="" loading="lazy"></a>` : `<a href="${u}" target="_blank" rel="noopener" class="th doc">${ICON.doc}<span>${esc((f.type || "").split("/")[1] || "fichier").toUpperCase()}</span></a>`}
        <figcaption><span title="${esc(f.nom)}">${esc(f.nom)}</span><small>${esc(size(f.taille))} · <a href="${u}?dl">Télécharger</a></small></figcaption></figure>`;
    }).join("")}</div>` : "";
    const secs = (r.sections || []).length ? (r.sections || []).map(x => `<section class="sec"><h4>${esc(x.titre)}</h4><dl class="qa">${x.items.map(it => `<dt>${esc(it.q)}</dt><dd>${fmtAnswer(it.r)}</dd>`).join("")}</dl></section>`).join("")
      : `<pre>${esc(r.texte)}</pre>`;
    return `<article class="rep" id="r-${rid}">
      <header class="rh"><div><b>${esc(r.nom || "Sans prénom")}</b><small>Reçue le ${esc(fmt(r.date))}${r.source ? " · depuis " + esc(r.source) : ""}</small></div>
        <div class="actions sm"><span class="st ${fs.length ? "ok" : "wait"}">${fs.length} fichier${fs.length > 1 ? "s" : ""}</span><button class="btn ghost cp" type="button">Copier le texte</button>
        <form method="post" action="/admin/q/${slug}/reponse/${rid}/supprimer" onsubmit="return confirm('Supprimer cette réponse et ses fichiers ? C\'est définitif.')"><button class="btn ghost del">Supprimer</button></form></div></header>
      ${manque > 0 ? `<p class="warn">${manque} fichier${manque > 1 ? "s" : ""} annoncé${manque > 1 ? "s" : ""} n'${manque > 1 ? "ont" : "a"} pas pu être reçu${manque > 1 ? "s" : ""} (trop lourd ou connexion coupée).</p>` : ""}
      ${gal ? `<h3>Images et fichiers envoyés</h3>${gal}` : ""}
      <div class="secs">${secs}</div>
      <textarea class="raw" hidden>${esc(r.texte || "")}</textarea>
    </article>`;
  };
  const ok = reps.map((r, i) => r && block(r, i)).filter(Boolean);
  const nav = ok.length > 1 ? `<nav class="repnav">${reps.map((r, i) => r && `<a href="#r-${keys[i].name.split(":")[2]}">${esc(r.nom || "Sans prénom")} <small>${esc(fmt(r.date))}</small></a>`).filter(Boolean).join("")}</nav>` : "";
  const body = `<a class="backl" href="/admin?v=questionnaires">← Tous les questionnaires</a>
  <div class="card"><div class="dh"><div><h2>${esc(q.client)}</h2><p class="sub">Envoyé le ${esc(fmtDay(q.envoye_le))}${q.note ? " · " + esc(q.note) : ""}</p></div>${q.url ? `<a class="btn" href="${esc(q.url)}" target="_blank" rel="noopener">Ouvrir le questionnaire</a>` : ""}</div>
  <div class="stats"><div><b>${ok.length}</b><span>réponse${ok.length > 1 ? "s" : ""}</span></div><div><b>${files.length}</b><span>fichier${files.length > 1 ? "s" : ""}</span></div><div><b>${ok.length ? esc(fmt(reps.find(Boolean).date)) : "—"}</b><span>dernière réponse</span></div></div>
  ${nav}</div>
  ${ok.join("") || `<div class="card"><p class="empty">Pas encore de réponse. Elles s'afficheront ici dès que le client aura cliqué sur « Envoyer mes réponses ».</p></div>`}
  <form method="post" action="/admin/questionnaire/${slug}/supprimer" onsubmit="return confirm('Retirer ce questionnaire de la liste ? Les réponses restent enregistrées.')" class="actions"><button class="btn ghost">Retirer de la liste</button></form>
  <script>document.querySelectorAll('.cp').forEach(b=>b.addEventListener('click',async()=>{const a=b.closest('.rep');const t=a.querySelector('.raw').value||a.querySelector('.secs').innerText;try{await navigator.clipboard.writeText(t);b.textContent='Copié';}catch(e){b.textContent='Copie impossible';}}));</script>`;
  return page(q.client, body, true);
}

async function fichier(env, slug, rid, fid, dl) {
  const { value, metadata } = await env.DATA.getWithMetadata(`fichier:${slug}:${rid}:${fid}`, "arrayBuffer");
  if (!value) return text("Fichier introuvable", 404);
  const m = metadata || {}, nom = m.nom || "fichier";
  return new Response(value, { headers: {
    "Content-Type": FILE_TYPES.includes(m.type) ? m.type : "application/octet-stream",
    "Content-Disposition": `${dl ? "attachment" : "inline"}; filename="${nom.replace(/[^\w.-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(nom)}`,
    "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600", "X-Robots-Tag": "noindex",
  } });
}

const ICON = {
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  quest: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12l2 2 4-4M9 17h6"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>',
};
const size = n => !n ? "" : n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + " Ko" : (n / 1048576).toFixed(1).replace(".", ",") + " Mo";
function fmtAnswer(t) {
  let h = esc(t);
  h = h.replace(/#([0-9a-fA-F]{6})\b/g, (x, c) => `<span class="sw" style="background:#${c}"></span>${x}`);
  return h;
}

/* ---------------- outils ---------------- */
async function seed(env) {
  const ancien = await env.DATA.get("seeded"); // ancienne version : seul piscine40 était créé
  for (const q of SEED) {
    if (await env.DATA.get("seeded:" + q.slug)) continue;
    if (!(ancien && q.slug === "piscine40") && !(await env.DATA.get("questionnaire:" + q.slug))) await env.DATA.put("questionnaire:" + q.slug, JSON.stringify(q));
    await env.DATA.put("seeded:" + q.slug, "1");
  }
}
async function listAll(env, prefix) {
  const out = []; let cursor;
  do { const r = await env.DATA.list({ prefix, cursor }); out.push(...r.keys); cursor = r.list_complete ? null : r.cursor; } while (cursor);
  return out;
}
async function allow(env, key, max, ttl) {
  const k = "rl:" + key; const n = parseInt(await env.DATA.get(k) || "0", 10);
  if (n >= max) return false;
  await env.DATA.put(k, String(n + 1), { expirationTtl: Math.max(60, ttl) });
  return true;
}
async function hmacKey(env) { return crypto.subtle.importKey("raw", enc.encode("tu-session:" + env.ADMIN_PASSWORD), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); }
async function sign(env, s) { const b = await crypto.subtle.sign("HMAC", await hmacKey(env), enc.encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y); let d = 0; for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i]; return d === 0;
}
async function logged(req, env) {
  const c = (req.headers.get("Cookie") || "").match(/(?:^|;\s*)tu_admin=([^;]+)/); if (!c) return false;
  const [exp, sig] = c[1].split("."); if (!exp || !sig || Date.now() > +exp) return false;
  return same(sig, await sign(env, exp));
}
function sameOrigin(req, url) { const o = req.headers.get("Origin"); return !o || o === url.origin; }
function meta(d) { return { date: d.date, nom: d.nom, activite: d.activite, besoins: d.besoins, statut: d.statut, extrait: (d.message || "").slice(0, 140) }; }
const cut = (v, n) => String(v ?? "").trim().slice(0, n);
const rand = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, "0")).join("");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = s => (String(s || "?").trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2) || "?").toUpperCase();
const fmt = iso => { try { return new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return iso || ""; } };
const fmtDay = d => { try { return new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }); } catch { return d || ""; } };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json; charset=utf-8", ...CORS } });
const text = (t, s = 200) => new Response(t, { status: s, headers: { "Content-Type": "text/plain; charset=utf-8" } });
const back = to => new Response(null, { status: 303, headers: { Location: to } });

function loginPage(err, status = 200) {
  return page("Connexion", `<form class="card narrow login" method="post" action="/admin/login">
    <h1>Espace admin</h1><p class="sub">Studio Tripler Urban</p>
    <label>Mot de passe<input type="password" name="password" autocomplete="current-password" required autofocus></label>
    ${err ? `<p class="err">${esc(err)}</p>` : ""}<button class="btn">Se connecter</button></form>`, false, status);
}

function page(title, body, nav = false, status = 200) {
  return new Response(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>${esc(title)} · Admin Tripler Urban</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'%3E%3Crect x='6' y='28' width='9' height='14' rx='4.5' fill='%23e8a87c'/%3E%3Crect x='19.5' y='18' width='9' height='24' rx='4.5' fill='%23d9653b'/%3E%3Crect x='33' y='6' width='9' height='36' rx='4.5' fill='%232b2320'/%3E%3C/svg%3E">
<style>
@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=DM+Sans:wght@400;500;700&display=swap');
:root{--cream:#fbf6ee;--peach:#f6d5bd;--terra:#d9653b;--terra-d:#b84f2a;--ink:#2b2320;--brown:#6b5a50;--sage-l:#e3ebdf;--white:#fffdf9;--line:#eadfce}
*{box-sizing:border-box;margin:0;padding:0}body{font-family:"DM Sans",system-ui,sans-serif;background:var(--cream);color:var(--ink);font-size:16px;line-height:1.55}
h1,h2,h3{font-family:"Bricolage Grotesque",sans-serif;letter-spacing:-.03em;line-height:1.05}
a{color:inherit}
.top{background:var(--white);border-bottom:1px solid var(--line)}.top div{max-width:980px;margin:0 auto;padding:16px 22px;display:flex;justify-content:space-between;align-items:center}
.logo{display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:700}.logo small{display:block;font-size:10px;letter-spacing:.28em;text-transform:uppercase;color:var(--brown);font-weight:500}
main{max-width:980px;margin:0 auto;padding:30px 22px 60px}
.card{background:var(--white);border-radius:22px;padding:28px;box-shadow:0 10px 30px -20px rgba(43,35,32,.35);margin-bottom:18px}
.narrow{max-width:440px;margin:10vh auto 0}
.card h1{font-size:36px}.card h2{font-size:30px}.card h3{font-size:20px;margin:24px 0 10px}
.sub{color:var(--brown);margin-top:4px;margin-bottom:18px}
.login{display:grid;gap:14px}.login .sub{margin-bottom:6px}
label{display:grid;gap:6px;font-weight:500;font-size:14.5px}
input{font:inherit;font-size:16px;padding:12px 14px;border-radius:12px;border:1.5px solid #e4d6c3;background:#fff;color:var(--ink);width:100%}
input:focus{outline:none;border-color:var(--terra)}
.btn{display:inline-flex;justify-content:center;align-items:center;gap:6px;font:inherit;font-weight:700;padding:12px 20px;border-radius:999px;border:0;background:var(--terra);color:#fff;cursor:pointer;text-decoration:none;min-height:44px}
.btn:hover{background:var(--terra-d)}.btn.ghost{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1.5px #d8c8b4}.btn.ghost:hover{background:var(--cream)}
.err{color:var(--terra-d);font-weight:500}
.tabs{display:flex;gap:8px;margin-bottom:18px;flex-wrap:wrap}.tabs a{text-decoration:none;font-weight:700;padding:10px 16px;border-radius:999px;background:var(--white);box-shadow:inset 0 0 0 1.5px var(--line)}
.tabs a.on{background:var(--ink);color:#fff;box-shadow:none}.tabs .n{display:inline-block;min-width:22px;text-align:center;font-size:12.5px;padding:1px 7px;border-radius:999px;background:var(--peach);color:var(--ink);margin-left:4px}
.list{display:grid;gap:8px}
.row{display:grid;grid-template-columns:auto 1fr auto;gap:14px;align-items:center;padding:14px 16px;border-radius:16px;background:var(--cream);text-decoration:none;transition:background .15s}
.row:hover{background:#f6ead9}.row.done{opacity:.6}
.av{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--peach);color:var(--terra-d)}.av svg{width:20px;height:20px}.av.q{background:var(--sage-l);color:#3f5a3b}
.row small{display:block;color:var(--brown);font-size:13.5px}.row small.ex{color:#8a786c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:520px}
.r{text-align:right;display:grid;gap:4px;justify-items:end}
.st{font-size:12.5px;font-weight:700;padding:4px 10px;border-radius:999px;background:var(--terra);color:#fff;white-space:nowrap}.st.ok{background:var(--sage-l);color:#3f5a3b}.st.wait{background:#efe6da;color:var(--brown)}.st.big{font-size:14px;padding:6px 14px}
.empty{color:var(--brown);padding:18px;background:var(--cream);border-radius:14px}
.dh{display:flex;justify-content:space-between;gap:16px;align-items:start;flex-wrap:wrap}
dl{display:grid;grid-template-columns:150px 1fr;gap:12px 20px;margin-top:10px}dt{color:var(--brown);font-size:14px;font-weight:500}dd.msg{white-space:pre-wrap}
.mini{margin-left:8px;font-size:13px;font-weight:700;color:var(--terra-d)}
.actions{display:flex;gap:10px;margin-top:24px;flex-wrap:wrap}.actions.sm{margin-top:0}.btn.del{color:var(--terra-d)}
.backl{display:inline-block;margin-bottom:14px;text-decoration:none;color:var(--brown);font-weight:500}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:6px}.stats div{background:var(--cream);border-radius:16px;padding:14px 16px}.stats b{display:block;font-family:"Bricolage Grotesque";font-size:24px;letter-spacing:-.02em}.stats span{color:var(--brown);font-size:13.5px}
.repnav{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}.repnav a{text-decoration:none;font-weight:700;font-size:14px;padding:8px 14px;border-radius:999px;background:var(--cream)}.repnav small{font-weight:400;color:var(--brown)}
.rep{background:var(--white);border-radius:22px;padding:26px 28px;box-shadow:0 10px 30px -20px rgba(43,35,32,.35);margin-bottom:18px;scroll-margin-top:20px}
.rh{display:flex;justify-content:space-between;gap:14px;align-items:center;flex-wrap:wrap;padding-bottom:16px;border-bottom:1px solid var(--line)}.rh b{font-family:"Bricolage Grotesque";font-size:24px;letter-spacing:-.02em;display:block}.rh small{color:var(--brown)}.rh .actions{align-items:center}
.rep h3{font-size:18px;margin:22px 0 12px}.warn{margin-top:14px;background:#fdebe3;color:var(--terra-d);border-radius:12px;padding:10px 14px;font-weight:500}
.files{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.file{background:var(--cream);border-radius:14px;overflow:hidden}.file .th{display:grid;place-items:center;aspect-ratio:4/3;background:#f1e7da repeating-conic-gradient(#efe3d3 0 25%,#f6eee3 0 50%) 0 0/16px 16px}.file img{width:100%;height:100%;object-fit:contain}
.file .doc{color:var(--terra-d);gap:4px;text-decoration:none;font-weight:700;font-size:13px}.file .doc svg{width:40px;height:40px}
.file figcaption{padding:8px 10px;font-size:13px}.file figcaption span{display:block;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.file figcaption small{color:var(--brown)}.file figcaption a{color:var(--terra-d);font-weight:700}
.secs{display:grid;gap:14px;margin-top:20px}.sec{background:var(--cream);border-radius:16px;padding:18px 20px}.sec h4{font-family:"Bricolage Grotesque";font-size:19px;letter-spacing:-.02em;margin-bottom:10px}
dl.qa{grid-template-columns:minmax(180px,38%) 1fr;gap:0;margin:0}dl.qa dt,dl.qa dd{padding:10px 0;border-top:1px solid var(--line)}dl.qa dt:first-of-type,dl.qa dt:first-of-type+dd{border-top:0}dl.qa dt{padding-right:18px;font-size:14px}dl.qa dd{white-space:pre-wrap;font-weight:500}
.sw{display:inline-block;width:16px;height:16px;border-radius:5px;vertical-align:-3px;margin-right:6px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}
.rep pre{white-space:pre-wrap;font:inherit;font-size:15px;background:var(--cream);border-radius:12px;padding:16px;margin:16px 0 0}
.add summary{cursor:pointer;font-family:"Bricolage Grotesque";font-weight:700;font-size:20px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px}.grid .full{grid-column:1/-1}
.hint{color:var(--brown);font-size:14px;margin-top:12px}code{background:var(--cream);padding:1px 6px;border-radius:6px;font-size:13.5px}
ol{margin:10px 0 0 20px;display:grid;gap:8px}
@media(max-width:640px){.stats{grid-template-columns:1fr 1fr}.rep{padding:20px}dl.qa{grid-template-columns:1fr}dl.qa dd{border-top:0;padding-top:0}dl{grid-template-columns:1fr;gap:2px 0}dd{margin-bottom:10px}.grid{grid-template-columns:1fr}.row{grid-template-columns:auto 1fr}.r{grid-column:2;justify-items:start;text-align:left}.card{padding:20px}}
</style></head><body>
${nav ? `<div class="top"><div><a class="logo" href="/admin"><svg width="30" height="30" viewBox="0 0 48 48"><rect x="6" y="28" width="9" height="14" rx="4.5" fill="#e8a87c"/><rect x="19.5" y="18" width="9" height="24" rx="4.5" fill="#d9653b"/><rect x="33" y="6" width="9" height="36" rx="4.5" fill="#2b2320"/></svg><span>Tripler Urban<small>Espace admin</small></span></a><a class="btn ghost" href="/admin/logout">Se déconnecter</a></div></div>` : ""}
<main>${body}</main></body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin", "X-Robots-Tag": "noindex, nofollow" } });
}
