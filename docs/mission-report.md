# Rapport de mission — DV04 « Paiement des factures d'eau par USSD et SMS »

Client fictif : Régie des Eaux de Ndayane (REN). Date : 15/12/2026.

## 1. Objectif

Livrer une plateforme complète et exécutable en local : paiement de factures d'eau par USSD (`*123#`, français et wolof) avec confirmations SMS, fournisseur Mobile Money entièrement simulé, rapprochement journalier, signalement de fuites et back-office. Priorité absolue : **aucun paiement perdu, aucun double paiement**.

## 2. Ce qui a été réalisé

| Livrable | État |
|---|---|
| API NestJS/TypeScript/Prisma/PostgreSQL + Redis (15 tables, migration, seed) | ✅ réalisé et testé |
| USSD `*123#` FR + WO, paiement en 5 écrans, sessions Redis, reprise après coupure | ✅ |
| Fournisseur Mobile Money simulé (création, confirmation, rejet, statut, webhooks signés ; modes succès, échec, timeout, indisponible, lent, webhook retardé / dupliqué / avant la réponse / perdu) | ✅ |
| Idempotence multicouche, machine à états, SMS « outbox » | ✅ |
| Rapprochement journalier (7 types d'écarts, gravité, statuts, interface agent) | ✅ |
| Signalement de fuites (USSD + back-office) | ✅ |
| Back-office React « REN Administration » (tableau de bord à graphiques, abonnés, factures, paiements + détail, rapprochement, fuites, simulateur USSD, centre de simulation, SMS, audit, utilisateurs) | ✅ vérifié dans un navigateur |
| Authentification JWT + rôles Administrateur / Superviseur / Agent, audit, limitation de débit, CORS, validation | ✅ |
| Tests : 15 unitaires + 34 e2e (scénarios 1 à 8) + k6 (scénario 9) | ✅ exécutés |
| Docker Compose (postgres, redis, backend, frontend/nginx) | ✅ construit et démarré |
| Documentation (architecture, arbre USSD, machine à états + PNG, rapports) et PDF | ✅ |
| Vidéo de démonstration | ⚠️ **non enregistrée** : scénario détaillé dans `docs/demo-scenario.md` |

## 3. Décisions techniques clés

1. **L'idempotence est dans la base**, pas seulement dans le code : clés UNIQUE, index UNIQUE partiel « un seul paiement actif par facture », verrous de ligne, UPDATE conditionnels. Une race entre deux requêtes ou deux webhooks est tranchée par PostgreSQL.
2. **On ne croit jamais la seule réponse du fournisseur** : timeout = PENDING + vérification ; un webhook tardif n'est accepté qu'après confirmation auprès du fournisseur.
3. **Effets de bord atomiques** : facture et SMS sont modifiés dans la transaction qui passe le paiement à SUCCESS.
4. **Fournisseur simulé en HTTP réel** (timeouts, signatures HMAC, reprises) pour que les pannes soient de vraies pannes réseau, pas des simulations en mémoire.
5. **Scalabilité simple** : backend multiprocessus avec état partagé (Redis, PostgreSQL), réveil des sessions USSD par pub/sub Redis.

## 4. Difficultés rencontrées et résolution

| Difficulté | Résolution |
|---|---|
| Ports 5432/5433/8080 déjà occupés sur la machine (un Apache écoutait sur 8080) | PostgreSQL sur 5434, interface sur 8088 |
| Résolution IPv6 de `localhost` : ~2 s par appel sous PowerShell | adresses internes en `127.0.0.1` |
| Latence du paiement sous 200 sessions : le thread Node était saturé à 98 % (profil CPU) | notification Redis, attente bornée à 800 ms, backend en 4 processus |
| Faux échec USSD à la reprise avec un autre opérateur | nouvelle clé d'idempotence, une relance |
| Build incrémental obsolète | `incremental: false` |
| Erreur 500 sur origine CORS refusée | refus silencieux |

## 5. Limites et risques restants

* **Charge** : l'exigence « < 1 s » pour l'écran final de paiement est tenue avec une charge réaliste (réflexion utilisateur ≈ 2 s : p95 = 244 ms) mais **pas** en rafale sans pause (p95 = 2,9 s sur la machine de test, qui héberge aussi k6, Docker et la base). Les écrans de navigation restent < 1 s dans les deux cas. Aucune perte ni doublon dans aucun essai.
* **Wolof** : traductions à faire valider par un locuteur natif.
* **Simulations** : aucun opérateur ni SMS réel ; l'intégration réelle devra reprendre le contrat du fournisseur simulé (signature, événements, vérification).
* **Production** : secrets à gérer dans un coffre, sauvegardes PostgreSQL, supervision et TLS à prévoir ; la base de démonstration est fictive.

## 6. Pour aller plus loin

Remboursement des doubles paiements détectés par le rapprochement, files de messages (SMS, webhooks sortants) plutôt que reprise en base, observabilité (traces, métriques), tests de charge sur machine dédiée.
