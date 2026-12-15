# Rapport des tests de panne et de charge

## 1. Tests de panne (Jest + Supertest, exécutés)

| Panne injectée (centre de simulation) | Comportement observé | Test |
|---|---|---|
| Fournisseur indisponible (503) / timeout | le paiement reste **PENDING** (aucun faux succès), l'USSD affiche « en cours de vérification », la vérification auprès du fournisseur puis l'expiration le clôturent ; aucun SMS de succès | Test 4 |
| Paiement refusé par le fournisseur | message d'échec, **un seul** SMS d'échec, facture inchangée, nouvel essai possible | Test 4 |
| Webhook dupliqué | un seul changement d'état, une seule mise à jour de facture, un seul SMS ; l'événement dupliqué est conservé (`DUPLICATE_EVENT`) | Test 2 |
| Webhook avant la réponse de création | `providerTxId` non écrasé, événement traité une fois | Test 5 |
| Webhook perdu | retrouvé par vérification (USSD en attente, balayeur 30 s, bouton « Vérifier le statut ») | Test 7 |
| Webhook tardif après expiration | accepté **uniquement** si le fournisseur confirme ; sinon ignoré | Test 7 |
| Coupure de session USSD (avant/pendant/après le paiement) | état Redis conservé, reprise proposée, rejeu = même écran, jamais deux débits | Test 3 |
| Requêtes concurrentes (même clé / clés différentes) | 1 seul paiement ; l'index unique partiel refuse le second en base | Test 6 |
| Signature de webhook falsifiée, corps modifié, horodatage périmé | 401, aucun effet | Sécurité |

## 2. Test de charge k6 — 200 sessions USSD simultanées

Script : `load-tests/k6/ussd-load.js`. Cible : conteneurs Docker Compose (backend en 4 processus Node, PostgreSQL, Redis). Préparation : 900 abonnés neufs avec une facture chacune (pour que les paiements « propres » ne se disputent pas la même facture). Fournisseur simulé : délai de règlement 100 ms. Limitation de débit relevée pour le test (`THROTTLE_LIMIT=1000000`, la préparation émet ~1 800 requêtes authentifiées).

Scénario par session : 55 % consultation de facture, 25 % historique, 15 % **paiement complet d'une facture neuve** (5 écrans), 5 % paiement sur les 20 abonnés partagés (beaucoup de sessions se disputent les mêmes factures : stress d'idempotence).

### 2.1 Run officiel — 200 sessions simultanées, 60 s, réflexion utilisateur ≈ 2 s entre écrans

| Mesure | Résultat | Seuil |
|---|---|---|
| Sessions USSD menées | 2 024 (8 529 requêtes HTTP, 110 req/s) | — |
| Erreurs HTTP | **0 %** | < 1 % ✅ |
| Écrans de navigation : p95 / p99 | **22,5 ms / 552 ms** | < 1 000 ms ✅ |
| Écran final du paiement (333 paiements neufs) : moyenne / p95 / max | **181 ms / 244 ms / 355 ms** | p95 < 1 000 ms ✅ |
| Paiements disputés (5 %) : p95 | 230 ms | informatif |
| Écrans valides reçus | 100 % | > 99 % ✅ |

Contrôles en base après le run (`load-tests/k6/verify.sql`, résultat : `result-200-sessions.db-check.txt`) :

| Contrôle | Résultat |
|---|---|
| Factures avec plus d'un paiement actif ou réussi | **0** |
| Paiements SUCCESS dont la facture n'est pas PAID | **0** |
| Paiements SUCCESS avec un nombre de SMS de reçu ≠ 1 | **0** |
| Clés d'idempotence en double | **0** |
| Paiements SUCCESS / FAILED | 389 / 2 (les 2 FAILED viennent du jeu de données) |

**Aucun double paiement, aucune perte.**

### 2.2 Essai de saturation — 200 sessions SANS temps de réflexion (rafale), 45 s

Chaque session enchaîne ses écrans sans pause : c'est bien plus exigeant qu'une charge réelle (un humain met plusieurs secondes à répondre).

| Mesure | Résultat | Seuil |
|---|---|---|
| Écrans de navigation : p95 / p99 | 438 ms / 820 ms | < 1 000 ms ✅ |
| Écran final du paiement : p95 | **2,87 s** | < 1 000 ms ❌ |
| Erreurs HTTP | 0 % | ✅ |
| Contrôles d'intégrité en base | 0 violation (691 SUCCESS, 2 FAILED) | ✅ |

Lecture : à saturation, la machine (qui héberge aussi k6, Docker et PostgreSQL) est entièrement occupée (backend à ~410 % de CPU) et le chemin de paiement, bien plus coûteux qu'un écran de navigation (plusieurs transactions SQL, un appel HTTP au fournisseur simulé et un webhook en retour), s'allonge. Les écrans restent sous la seconde ; **aucune donnée n'est perdue ni dupliquée**, mais l'exigence « < 1 s » n'est tenue pour le paiement que jusqu'à cette charge.

### 2.3 Optimisations effectuées grâce aux mesures

1. Attente du résultat par sondage de la base (80 ms) → notification Redis pub/sub (+ sondage de secours).
2. Attente USSD du résultat réduite de 4 s à 800 ms, puis message « en cours de vérification, SMS à suivre ».
3. Backend multiprocessus (`WEB_CONCURRENCY`, cluster Node) : le profil CPU montrait le thread principal saturé à 98 %.
4. Reprise USSD : nouvelle clé d'idempotence si l'opérateur change (évite un faux échec).

### 2.4 Reproduire

```powershell
$env:THROTTLE_LIMIT="1000000"; $env:PROVIDER_SETTLE_DELAY_MS="100"; docker compose up -d --build
docker compose exec backend node dist/seed/cli.js --reset
$key = (Select-String -Path .env -Pattern '^USSD_GATEWAY_KEY=').Line.Split('=',2)[1]
docker run --rm -i -e BASE_URL=http://host.docker.internal:3000 -e GATEWAY_KEY=$key -e DURATION=60s -v "${PWD}/load-tests/k6:/scripts" grafana/k6 run /scripts/ussd-load.js
# saturation : ajouter  -e THINK=0
```

### 2.5 Réserves

* k6, Docker Desktop (Windows), PostgreSQL, Redis et le backend partagent les mêmes 8 cœurs : les chiffres de latence sont pessimistes par rapport à une machine de test dédiée.
* La charge d'un opérateur réel (passerelle USSD, débit de pointe) n'est pas modélisée au-delà de ce scénario.
