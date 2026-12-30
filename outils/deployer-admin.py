#!/usr/bin/env python3
"""Met en ligne l'espace admin (admin/worker.js) sur Cloudflare, à l'adresse admin.triplerurban.fr.
Usage : CF_ACCOUNT=<id> CF_ZONE=<id de la zone triplerurban.fr> python3 outils/deployer-admin.py
La clé d'API est lue dans CLOUDFLARE_API_TOKEN (ou ajoutée par le proxy).
Le mot de passe (secret ADMIN_PASSWORD) n'est jamais touché par ce script : il se règle dans Cloudflare."""
import json, os, sys, urllib.request, uuid

ACC, ZONE = os.environ["CF_ACCOUNT"], os.environ["CF_ZONE"]
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "proxy-injected")
NAME, HOST = "triplerurban-admin", "admin.triplerurban.fr"
API = f"https://api.cloudflare.com/client/v4/accounts/{ACC}"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def call(method, path, body=None, ctype="application/json", raw=False):
    data = body if raw or body is None else json.dumps(body).encode()
    req = urllib.request.Request(API + path, data=data, method=method,
                                 headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": ctype})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} {path} -> {e.code} {e.read().decode()[:600]}")

ns = next((n["id"] for n in call("GET", "/storage/kv/namespaces?per_page=100")["result"]
           if n["title"] == "triplerurban-admin-data"), None)
if not ns:
    ns = call("POST", "/storage/kv/namespaces", {"title": "triplerurban-admin-data"})["result"]["id"]

code = open(os.path.join(ROOT, "admin", "worker.js"), encoding="utf-8").read()
meta = {"main_module": "worker.js", "compatibility_date": "2025-09-01",
        "bindings": [{"type": "kv_namespace", "name": "DATA", "namespace_id": ns}],
        "keep_bindings": ["secret_text"]}
bd = uuid.uuid4().hex
body = (f"--{bd}\r\nContent-Disposition: form-data; name=\"metadata\"\r\nContent-Type: application/json\r\n\r\n"
        f"{json.dumps(meta)}\r\n--{bd}\r\nContent-Disposition: form-data; name=\"worker.js\"; filename=\"worker.js\"\r\n"
        f"Content-Type: application/javascript+module\r\n\r\n{code}\r\n--{bd}--\r\n").encode()
call("PUT", f"/workers/scripts/{NAME}", body, f"multipart/form-data; boundary={bd}", raw=True)
call("PUT", "/workers/domains", {"hostname": HOST, "service": NAME, "zone_id": ZONE, "environment": "production"})
print(f"Espace admin en ligne : https://{HOST}/admin")
