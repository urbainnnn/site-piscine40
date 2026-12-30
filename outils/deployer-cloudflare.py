#!/usr/bin/env python3
"""Met le site en ligne sur Cloudflare (Worker + stockage KV), sans passer par l'envoi
de fichiers de wrangler. Usage : CF_ACCOUNT=<id> python3 outils/deployer-cloudflare.py
La clé d'API est lue dans CLOUDFLARE_API_TOKEN (ou ajoutée par le proxy)."""
import base64, json, mimetypes, os, subprocess, sys, urllib.request, uuid

ACC = os.environ["CF_ACCOUNT"]
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "proxy-injected")
NAME = os.environ.get("CF_WORKER", "piscine40")
API = f"https://api.cloudflare.com/client/v4/accounts/{ACC}"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = ("README", "wrangler.jsonc", ".assetsignore", ".nojekyll", "outils/", ".gitignore", "admin/", "triplerurban/")
# Pour un site rangé dans un sous-dossier (ex. CF_DIR=triplerurban), seul ce dossier est envoyé, servi à la racine.
DIR = os.environ.get("CF_DIR", "").strip("/")
NOINDEX = os.environ.get("CF_NOINDEX", "1") == "1"
DOMAINS = [d for d in os.environ.get("CF_DOMAINS", "").split(",") if d]
ZONE = os.environ.get("CF_ZONE", "")

def call(method, path, body=None, ctype="application/json", raw=False):
    data = body if raw or body is None else json.dumps(body).encode()
    req = urllib.request.Request(API + path, data=data, method=method,
                                 headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": ctype})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} {path} -> {e.code} {e.read().decode()[:500]}")

tracked = [f for f in subprocess.check_output(["git", "ls-files"], cwd=ROOT, text=True).split("\n") if f]
if DIR:
    src = {f[len(DIR) + 1:]: f for f in tracked if f.startswith(DIR + "/")}
else:
    src = {f: f for f in tracked if not f.startswith(SKIP)}
files = list(src)

# 1. Espace de stockage KV du site
ns = next((n["id"] for n in call("GET", "/storage/kv/namespaces?per_page=100")["result"]
           if n["title"] == f"{NAME}-site"), None)
if not ns:
    ns = call("POST", "/storage/kv/namespaces", {"title": f"{NAME}-site"})["result"]["id"]

# 2. Envoi des fichiers (par lots)
batch, size = [], 0
def flush():
    global batch, size
    if batch:
        call("PUT", f"/storage/kv/namespaces/{ns}/bulk", batch)
        print(f"  {len(batch)} fichiers envoyés")
    batch, size = [], 0
for f in files:
    b = open(os.path.join(ROOT, src[f]), "rb").read()
    item = {"key": f, "value": base64.b64encode(b).decode(), "base64": True}
    if size + len(item["value"]) > 40_000_000:
        flush()
    batch.append(item); size += len(item["value"])
flush()

# 3. Le Worker qui sert les fichiers
types = {f: (mimetypes.guess_type(f)[0] or "application/octet-stream") for f in files}
for f in types:
    if f.endswith((".html", ".css", ".svg", ".txt")) and "charset" not in types[f]:
        types[f] += "; charset=utf-8"
script = """
const TYPES = %s;
const NOINDEX = %s;
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    let key = decodeURIComponent(url.pathname).replace(/^\\/+/, "");
    if (key === "" || key.endsWith("/")) key += "index.html";
    if (!(key in TYPES) && (key + "/index.html") in TYPES) {
      return Response.redirect(url.origin + url.pathname + "/" + url.search, 301);
    }
    const body = key in TYPES ? await env.SITE.get(key, "arrayBuffer") : null;
    if (!body) return new Response("Page introuvable", {status: 404, headers: {"content-type": "text/plain; charset=utf-8"}});
    const html = TYPES[key].startsWith("text/html");
    return new Response(body, {headers: {
      "content-type": TYPES[key],
      "cache-control": html ? "no-cache" : "public, max-age=3600",
      ...(NOINDEX ? {"x-robots-tag": "noindex, nofollow"} : {})
    }});
  }
};
""" % (json.dumps(types), "true" if NOINDEX else "false")
meta = {"main_module": "worker.js", "compatibility_date": "2025-09-01",
        "bindings": [{"type": "kv_namespace", "name": "SITE", "namespace_id": ns}]}
bd = uuid.uuid4().hex
body = (f"--{bd}\r\nContent-Disposition: form-data; name=\"metadata\"\r\nContent-Type: application/json\r\n\r\n"
        f"{json.dumps(meta)}\r\n--{bd}\r\nContent-Disposition: form-data; name=\"worker.js\"; filename=\"worker.js\"\r\n"
        f"Content-Type: application/javascript+module\r\n\r\n{script}\r\n--{bd}--\r\n").encode()
call("PUT", f"/workers/scripts/{NAME}", body, f"multipart/form-data; boundary={bd}", raw=True)

# 4. Adresse workers.dev
call("POST", f"/workers/scripts/{NAME}/subdomain", {"enabled": True, "previews_enabled": False})
sub = call("GET", "/workers/subdomain")["result"]["subdomain"]
print(f"En ligne : https://{NAME}.{sub}.workers.dev/")

# 5. Noms de domaine (ex. CF_DOMAINS=triplerurban.fr,www.triplerurban.fr avec CF_ZONE)
for d in DOMAINS:
    call("PUT", "/workers/domains", {"hostname": d, "service": NAME, "zone_id": ZONE,
                                     "environment": "production", "override_existing_dns_record": True})
    print(f"En ligne : https://{d}/")
