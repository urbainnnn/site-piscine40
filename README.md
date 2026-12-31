# Maquettes de site pour un pisciniste

Propositions de maquettes visuelles (non fonctionnelles) pour le site d'un pisciniste (nom, logo et coordonnées provisoires).

- `maquettes/index.html` : page de présentation des 4 versions et questionnaire
- `maquettes/v1-vagues.html`, `v2-grand-bleu.html`, `v3-projet.html`, `v4-magazine.html` : les maquettes
- `maquettes/assets/` : logo, styles communs, photos d'exemple libres de droit (Unsplash)

En ligne : https://piscine40.triplerurban.fr/ (aussi https://piscine40.urbainnpro.workers.dev/)

Mise en ligne : `CF_ACCOUNT=<id du compte> python3 outils/deployer-cloudflare.py` (clé d'API Cloudflare dans `CLOUDFLARE_API_TOKEN`).

## Site du studio (triplerurban.fr)

Fichiers dans `triplerurban/`. Mise en ligne :

```bash
CF_ACCOUNT=<id> CF_WORKER=triplerurban-site CF_DIR=triplerurban CF_NOINDEX=0 CF_ZONE=<id zone> CF_DOMAINS=triplerurban.fr,www.triplerurban.fr python3 outils/deployer-cloudflare.py
```

Espace admin (`admin/`) : `CF_ACCOUNT=<id> CF_ZONE=<id zone> python3 outils/deployer-admin.py`, puis https://admin.triplerurban.fr/admin
