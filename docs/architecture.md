# Architecture — Paiement des factures d'eau par USSD et SMS (REN)

Projet DV04 — client fictif : Régie des Eaux de Ndayane (REN). **Tous les paiements, SMS et appels opérateur sont simulés** : aucune clé réelle, aucune donnée bancaire.

## 1. Vue d'ensemble

```
 Téléphone (*123#)         Back-office REN (React)
       │                           │
       │ USSD (passerelle)         │ HTTPS/JSON + JWT
       ▼                           ▼
┌──────────────────────────────────────────────────────────┐
│                 API REST NestJS (Node 22)                │
│  auth · subscribers · invoices · payments · ussd · sms   │
│  webhooks · reconciliation · leak-reports · stats · audit│
│  simulator · provider (Mobile Money simulé, HTTP /api/provider)
└───────┬───────────────────────────┬──────────────────────┘
        │ Prisma                    │ ioredis
        ▼                           ▼
   PostgreSQL 16                  Redis 7
   (15 tables, contraintes)       (sessions USSD, verrous, sessions JWT,
                                   config du simulateur, pub/sub)
```

| Brique | Techno | Rôle |
|---|---|---|
| API | NestJS 11, TypeScript, Prisma 6 | Règles métier, REST, Swagger (`/api/docs`) |
| Base | PostgreSQL 16 | Vérité métier : contraintes UNIQUE, transactions, index unique partiel |
| Cache/état | Redis 7 | Sessions USSD (TTL 120 s), reprise, verrous distribués, sessions d'authentification révocables, mode du simulateur |
| Front | React 18, Vite, Tailwind, Recharts, Lucide | Back-office « REN Administration » |
| Tests | Jest, Supertest, k6 | Unitaires, e2e (scénarios 1–8), charge (scénario 9) |
| Déploiement | Docker Compose | postgres, redis, backend (cluster Node), frontend (nginx) |

## 2. Flux de paiement (idempotent)

1. **Initiation** (`PaymentsService.initiate`) — une transaction SQL : verrou de ligne sur la facture (`SELECT … FOR UPDATE`), insertion de la clé d'idempotence (`ON CONFLICT DO NOTHING`), refus si facture non payable, refus si un paiement actif existe, création du paiement `CREATED` + événement. Rejouer la même clé retourne le même paiement (HTTP 200 au lieu de 201) sans nouvel appel fournisseur ; même clé avec une requête différente → 422.
2. **Appel du fournisseur** — passage atomique `CREATED → PENDING` (un seul appelant gagne), puis `POST /api/provider/transactions` avec timeout réel. La réponse HTTP **ne conclut jamais** : un timeout ou une indisponibilité laisse le paiement `PENDING` et déclenche une vérification auprès du fournisseur.
3. **Webhook** (`POST /api/webhooks/mobile-money`) — signature HMAC-SHA256 `t=<ts>,v1=<hmac(secret, "<ts>.<corps brut>")>` avec tolérance d'horloge, transaction connue, déduplication par `providerEventId` (UNIQUE), contrôle du montant, validité de la transition, événement stocké, mise à jour atomique du paiement **et** de la facture **et** mise en file du SMS dans la même transaction.
4. **SMS** — « outbox » : la ligne `sms_notifications` est créée dans la transaction du paiement (clé `dedupKey` UNIQUE : un seul reçu par paiement), puis envoyée (simulation) ; un balayeur reprend les SMS en file.
5. **Filets de sécurité** — webhook perdu : vérification auprès du fournisseur (USSD pendant l'attente, balayeur toutes les 30 s, bouton « Vérifier le statut »). Webhook tardif sur un paiement `EXPIRED` : accepté uniquement si le fournisseur confirme le succès.

### Garanties anti-doublon (défense en profondeur)

| Couche | Mécanisme |
|---|---|
| Base | `payments.idempotencyKey` UNIQUE ; index UNIQUE **partiel** `payments_one_active_per_invoice` sur `invoiceId` (statuts CREATED/PENDING/SUCCESS) ; `payment_events.providerEventId` UNIQUE ; `sms_notifications.dedupKey` UNIQUE ; CHECK (montant > 0, SUCCESS ⇒ date de confirmation) |
| Transactions | verrous de ligne `FOR UPDATE`, `UPDATE … WHERE status IN (états sources autorisés)` : une transition illégale ou répétée ne modifie rien |
| Applicatif | table `idempotency_keys` (hash de la requête), machine à états centralisée (`payment-state-machine.ts`) |
| USSD | clé d'idempotence figée à l'écran de confirmation ; rejeu d'une session terminée = même écran |

## 3. USSD

* Session `ussd:session:{id}` dans Redis (TTL 120 s ; session terminée conservée 60 s pour rejouer la même réponse), verrou Redis par session (requêtes concurrentes sérialisées).
* Reprise après coupure : instantané `ussd:resume:{téléphone}` (10 min) pour les écrans facture / confirmation / opérateur — « 1. Reprendre / 2. Nouvelle opération ».
* Langue mémorisée `ussd:lang:{téléphone}` (français / wolof).
* Miroir PostgreSQL (`ussd_sessions`, `ussd_logs`) pour l'historique et l'audit, écrit en tâche de fond.
* Attente du résultat du paiement bornée à `USSD_PAYMENT_WAIT_MS` (800 ms) ; au-delà, l'écran « paiement en cours de vérification — SMS à suivre » est renvoyé (jamais de faux succès). L'attente est réveillée par notification Redis (pub/sub) dès que le paiement atteint un état final, quel que soit le processus qui reçoit le webhook.
* Accès : clé passerelle (`x-gateway-key`) ou jeton agent (simulateur du back-office).

## 4. Fournisseur Mobile Money simulé

Service HTTP interne (`/api/provider/*`, en-tête `x-provider-key`) : création / consultation / confirmation / rejet / relevé. Modes pilotés depuis le Centre de simulation (stockés dans Redis `sim:config`) :

| Dimension | Valeurs |
|---|---|
| Résultat | succès, échec |
| API | normale, timeout, indisponible (503), lente |
| Webhook | normal, retardé, dupliqué, **avant** la réponse initiale, perdu |
| Scénarios temporaires | expirent seuls après 60 s |

## 5. Rapprochement journalier

Compare, pour une journée, les paiements REN aux transactions du relevé fournisseur. Écarts détectés : `MISSING_AT_PROVIDER`, `MISSING_AT_REN`, `AMOUNT_MISMATCH`, `REFERENCE_MISMATCH`, `STATUS_MISMATCH`, `STALE_PENDING`, `DUPLICATE_TRANSACTION`, avec gravité (LOW → CRITICAL) et statut (OPEN → IN_REVIEW → RESOLVED/IGNORED). Exécution automatique à 23 h 55 (tâche planifiée) ou manuelle depuis le back-office.

## 6. Sécurité

JWT à durée limitée **et** session serveur Redis (déconnexion = révocation immédiate), mots de passe bcrypt (coût 10), verrouillage après 5 échecs (15 min), rôles Administrateur / Superviseur / Agent avec permissions fines, limitation de débit (`@nestjs/throttler`), CORS en liste blanche, Helmet, validation stricte (`whitelist` + `forbidNonWhitelisted`), journal d'audit de toute écriture, secrets uniquement par variables d'environnement (`.env.example` ne contient que des valeurs `CHANGE_ME_*`), le serveur refuse de démarrer sans secrets.

## 7. Montée en charge

`backend/src/cluster.ts` lance `WEB_CONCURRENCY` processus Node (4 dans Docker) derrière le même port. Tout l'état est partagé (Redis, PostgreSQL) : n'importe quel processus traite n'importe quelle requête. Seul le processus n°0 exécute les tâches planifiées. Résultats mesurés : voir `docs/load-and-failure-report.md`.

## 8. Schéma de données (15 tables)

`users`, `roles`, `subscribers`, `invoices`, `payments`, `payment_events`, `idempotency_keys`, `provider_transactions`, `sms_notifications`, `ussd_sessions`, `ussd_logs`, `reconciliation_runs`, `reconciliation_discrepancies`, `leak_reports`, `audit_logs`. Montants en FCFA, **entiers** (aucun flottant). Migration : `backend/prisma/migrations/20261215103509_init` (inclut index partiel et contraintes CHECK).
