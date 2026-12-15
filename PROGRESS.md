# PROGRESS — REN USSD/SMS (DV04)

> Fichier de reprise de contexte. Dernière mise à jour : 2026-12-15. Livraison terminée sauf points « Reste à faire ».

## État

| Zone | État |
|---|---|
| Backend NestJS 11 + Prisma 6 + PostgreSQL 16 + Redis 7 (15 tables, migration, index unique partiel, seed) | ✅ |
| USSD FR/WO, fournisseur simulé, webhooks signés, SMS outbox, rapprochement, fuites, audit, JWT/rôles | ✅ |
| Tests : 15 unitaires + 34 e2e | ✅ verts (15/12/2026, après les dernières modifications) |
| Frontend React/Vite/Tailwind/Recharts (toutes les pages branchées sur l'API) | ✅ build OK ; pages principales vérifiées au navigateur |
| k6 200 sessions USSD | ✅ exécuté — voir `docs/load-and-failure-report.md` (résultats bruts : `load-tests/k6/result-*`) |
| Docker Compose complet (postgres, redis, backend cluster, frontend nginx) | ✅ démarré et testé |
| Docs, PNG de la machine à états, 3 PDF (`docs/pdf/`), README, scénario de démo | ✅ |
| Vidéo de démo | ❌ non enregistrée (scénario : `docs/demo-scenario.md`) |

## Commandes
- Démarrer : `powershell -File scripts/init-env.ps1` puis `docker compose up -d --build` → UI :8088, API/Swagger :3000/api/docs
- Reseed : `docker compose exec backend node dist/seed/cli.js --reset`
- Tests : `cd backend && npm test && npm run test:e2e`
- PDF : `python scripts/build-pdf.py` (Chrome headless + module `markdown`)
- Comptes démo : admin@ren.sn / superviseur@ren.sn / agent@ren.sn — mot de passe `Ren@2026-demo`

## Décisions clés
- Idempotence dans la base : `payments.idempotencyKey` UNIQUE, `idempotency_keys`, index UNIQUE partiel un-paiement-actif-par-facture, `FOR UPDATE`, UPDATE conditionnels, `providerEventId` et SMS `dedupKey` UNIQUE.
- Réponse HTTP du fournisseur jamais concluante ; webhook tardif accepté seulement après vérification.
- USSD : sessions Redis TTL 120 s, reprise 10 min, verrou par session, attente du résultat 800 ms réveillée par pub/sub Redis.
- Backend en cluster Node (`WEB_CONCURRENCY`), cron/seed sur le processus 0.

## Reste à faire / réserves
- Latence de l'écran final de paiement en rafale sans temps de réflexion : p95 ≈ 2,9 s (> 1 s) ; avec réflexion 2 s : p95 = 244 ms. Piste : réduire les requêtes SQL et appels HTTP internes sur le chemin de paiement (fournisseur appelé en direct au lieu de HTTP).
- Traductions wolof à valider par un locuteur natif.
- Vidéo de démo à enregistrer.
- Pas de TLS, sauvegarde, supervision.
