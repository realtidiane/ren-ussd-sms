# REN — Paiement des factures d'eau par USSD et SMS (DV04)

Plateforme complète et exécutable en local pour la **Régie des Eaux de Ndayane (REN)**, client fictif : paiement de factures par USSD `*123#` (français / wolof), SMS de confirmation, rapprochement journalier, signalement de fuites et back-office d'administration.

> **Tous les paiements, SMS et opérateurs (Orange Money, Wave, Free Money) sont simulés.** Aucune clé réelle, aucune donnée bancaire. Les données (abonnés, factures) sont fictives.

Priorité de conception : **aucun paiement perdu, aucun double paiement** (idempotence dans le code *et* dans la base).

## Démarrage rapide (Docker)

Prérequis : Docker Desktop. Depuis le dossier du projet (PowerShell) :

```powershell
powershell -ExecutionPolicy Bypass -File scripts/init-env.ps1   # crée .env avec des secrets aléatoires
docker compose up -d --build
```

| Service | URL |
|---|---|
| Back-office | <http://localhost:8088> |
| API + Swagger | <http://localhost:3000/api/docs> |
| PostgreSQL | `localhost:5434` (identifiants dans `.env`) |
| Redis | `localhost:6379` (mot de passe `REDIS_PASSWORD` dans `.env`) |

PostgreSQL, Redis et l'API ne sont publiés que sur la machine elle-même (`127.0.0.1`) ; seul le back-office (port 8088) est joignable depuis le réseau local.

> **Mise à jour d'un `.env` existant** : Redis exige désormais un mot de passe. Ajoutez une ligne `REDIS_PASSWORD=` (valeur aléatoire) à `.env`, puis `docker compose up -d --build`. Hors Docker, mettez aussi ce mot de passe dans `REDIS_URL` (`redis://:<mot de passe>@localhost:6379`).

Au premier démarrage la base est migrée et remplie de données fictives (20 abonnés `REN001`–`REN020`, 58 factures, 42 paiements, 3 signalements). Pour remettre les données à zéro :

```powershell
docker compose exec backend node dist/seed/cli.js --reset
```

### Comptes de démonstration

| Rôle | E-mail | Mot de passe |
|---|---|---|
| Administrateur | `admin@ren.sn` | `Ren@2026-demo` (ou `SEED_DEMO_PASSWORD` de votre `.env`) |
| Superviseur | `superviseur@ren.sn` | idem |
| Agent | `agent@ren.sn` | idem |

Mot de passe de **démonstration** pour des données fictives : à changer pour tout autre usage.

## Essayer le parcours USSD

Back-office → **Simulateur USSD** → choisir un abonné (ex. REN003) → composer `*123#` → `2` → `REN003` → `1` (Continuer) → `1` (Confirmer) → `2` (Wave). Le résultat apparaît en moins de 1 s ; le paiement, ses événements, la machine à états et le SMS sont visibles dans **Paiements**. Le **Centre de simulation** permet de provoquer pannes, timeouts, webhooks dupliqués / en retard / avant la réponse, et de rejouer 10 requêtes identiques en parallèle.

Appel direct de l'API USSD (passerelle opérateur) :

```powershell
$key = (Select-String -Path .env -Pattern '^USSD_GATEWAY_KEY=').Line.Split('=',2)[1]
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/ussd -ContentType 'application/json' `
  -Headers @{ 'x-gateway-key' = $key } `
  -Body '{"sessionId":"demo-1","phoneNumber":"221771000003","input":""}'
```

## Développement local (sans Docker pour l'application)

```powershell
docker compose up -d postgres redis
cd backend ; npm ci ; npm run build ; npx prisma migrate deploy ; npm run seed -- --reset ; node dist/main.js
cd ../frontend ; npm ci ; npm run dev      # http://127.0.0.1:5173 (proxy /api vers :3000)
```

`backend/.env` est lu au démarrage (copie de `.env` créée par `init-env.ps1`).

## Tests

```powershell
cd backend
npm test            # 15 tests unitaires
npm run test:e2e    # 42 tests end-to-end (API réelle + PostgreSQL + Redis ; base ren_test, Redis db 1)
```

Charge (k6 via Docker) : voir `docs/load-and-failure-report.md` §2.4. Résultats bruts : `load-tests/k6/result-*.txt`.

Dernier résultat mesuré : unitaires 15/15, e2e 42/42 ; k6 200 sessions simultanées (réflexion utilisateur 2 s) : 0 % d'erreur, écrans p99 = 552 ms, écran final de paiement p95 = 244 ms, **0 double paiement** (contrôle SQL). En rafale sans pause, l'écran final de paiement dépasse 1 s (p95 = 2,9 s) : voir le rapport.

## Documentation

| Fichier | Contenu |
|---|---|
| `docs/architecture.md` | architecture, flux de paiement, garanties anti-doublon, sécurité |
| `docs/ussd-menu-tree.md` | arbre des menus USSD, messages, contraintes mesurées |
| `docs/payment-state-machine.md` + `.png` | machine à états des paiements |
| `docs/test-report.md` | résultats des tests, défauts corrigés, limites |
| `docs/load-and-failure-report.md` | tests de panne et de charge |
| `docs/mission-report.md` | rapport de mission |
| `docs/demo-scenario.md` | scénario de démonstration (2–3 min) |
| `docs/pdf/` | trois PDF : arbre USSD + retour de tests ; rapport pannes/charge ; rapport de mission |
| `PROGRESS.md` | état d'avancement et décisions |

## Structure

```
backend/      API NestJS (src/<module>), Prisma (prisma/), tests (test/)
frontend/     back-office React + Vite + Tailwind + Recharts
load-tests/   scénario k6 et contrôles SQL
docs/         documentation et PDF
docker/       initialisation PostgreSQL (base ren_test)
scripts/      init-env.ps1 (génération des secrets)
```

## Configuration

Toutes les variables sont dans `.env.example` (aucun secret dans le code ; le serveur refuse de démarrer si un secret manque). Réglages utiles : `WEB_CONCURRENCY` (processus Node du backend), `USSD_PAYMENT_WAIT_MS` (attente du résultat dans l'écran USSD), `PROVIDER_SETTLE_DELAY_MS` (délai de règlement du fournisseur simulé), `THROTTLE_LIMIT` (requêtes/minute/IP), `TRUST_PROXY` (proxys de confiance devant l'API : l'adresse IP du client n'est lue dans `X-Forwarded-For` que derrière un proxy déclaré ; docker-compose fixe 1 pour nginx), `REDIS_PASSWORD` (obligatoire avec docker-compose).

## Limites connues

* Traductions wolof à faire valider par un locuteur natif.
* Vidéo de démonstration non enregistrée (scénario fourni).
* Tests de charge exécutés sur la même machine que le système testé (chiffres indicatifs).
* Pas de TLS, sauvegardes ni supervision : à prévoir avant tout usage au-delà de la démonstration.
