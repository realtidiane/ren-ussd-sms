# Rapport de tests

Environnement : Windows 11 (8 cœurs), Node 22, PostgreSQL 16 et Redis 7 en conteneurs Docker, base dédiée `ren_test` et Redis db 1 pour les tests. Toutes les valeurs ci-dessous proviennent d'exécutions réelles (dernière exécution : 15/12/2026, après les dernières modifications du code).

| Suite | Commande | Résultat |
|---|---|---|
| Unitaires (2 suites) | `cd backend && npm test` | **15 / 15 réussis** |
| End-to-end Jest + Supertest (3 suites, API réelle, PostgreSQL + Redis réels, fournisseur simulé réel) | `cd backend && npm run test:e2e` | **34 / 34 réussis** |
| Charge k6, 200 sessions USSD | voir `docs/load-and-failure-report.md` | seuils respectés (réflexion utilisateur 2 s) ; limite de saturation mesurée et documentée |
| Compilation TypeScript backend / frontend | `npm run build` | sans erreur |
| Vérification manuelle du back-office (navigateur) | — | connexion, tableau de bord, abonnés, factures, paiements + détail (machine à états), rapprochement, simulateur USSD (paiement complet en wolof), centre de simulation : fonctionnent contre l'API réelle |

## Scénarios obligatoires du cahier des charges

| N° | Scénario | Tests automatisés | Statut |
|---|---|---|---|
| 1 | Paiement normal | consultation → Wave → confirmation en 5 écrans : 1 paiement SUCCESS, facture payée, 1 SMS ; facture déjà payée refusée (USSD et API) | ✅ |
| 2 | Webhook reçu deux fois | un seul paiement, une seule confirmation, un seul SMS ; SUCCESS → FAILED ignoré | ✅ |
| 3 | Coupure de session USSD | perte avant confirmation (reprise proposée, un seul paiement) ; réponse finale perdue (rejeu = même écran, pas de second débit) ; coupure pendant un fournisseur lent | ✅ |
| 4 | Fournisseur indisponible / en échec | PENDING jamais présenté comme un succès puis EXPIRED après vérification ; échec : message + SMS d'échec unique + nouvel essai possible | ✅ |
| 5 | Webhook avant la réponse initiale | transaction identifiée, événement traité une fois, aucun état incohérent | ✅ |
| 6 | Paiement rejoué | 201 puis 200 ; même clé + requête différente → 422 ; **10 requêtes concurrentes même clé → 1 paiement** ; 10 clés différentes → 1 seul gagnant ; l'index unique partiel interdit en base un second paiement actif | ✅ |
| 7 | Webhook tardif | confirmation vérifiée après expiration ; webhook « succès » non confirmé par le fournisseur ignoré ; webhook perdu retrouvé par vérification | ✅ |
| 8 | Rapprochement | les 7 types d'écarts injectés sont tous détectés, aucun faux positif sur les paiements sains ; traitement par un agent ; jour sans écart | ✅ |
| 9 | Charge 200 sessions USSD | k6 : voir rapport de charge | ✅ (conditions précisées) |

## Sécurité et autres

| Contrôle | Résultat |
|---|---|
| Connexion / profil / déconnexion avec révocation immédiate de la session | ✅ |
| Mots de passe hachés (bcrypt), jamais en clair | ✅ |
| 401 sans jeton, 403 sans permission, 200 avec le bon rôle | ✅ |
| Journal d'audit (utilisateur, action, résultat, IP) | ✅ |
| Champs inconnus refusés ; chaîne d'injection SQL sans effet | ✅ |
| Webhook : signature absente/falsifiée/corps modifié/horodatage périmé rejetés ; transaction inconnue 404 ; montant incohérent 422 | ✅ |
| API fournisseur exige sa clé ; passerelle USSD exige sa clé ou un jeton agent | ✅ |
| Wolof : changement de langue persistant, paiement et SMS en wolof ; abonné inconnu 3 fois → fin | ✅ |
| Signalement de fuite par USSD visible et modifiable au back-office | ✅ |
| Chaque requête USSD < 1 s (hors attente du fournisseur) | ✅ |
| Parité FR/WO des traductions, SMS conforme au modèle | ✅ |

## Défauts trouvés et corrigés pendant les tests

| Défaut | Correction |
|---|---|
| Une origine CORS non autorisée provoquait une erreur 500 côté serveur | refus silencieux (pas d'en-tête CORS) ; origines locales ajoutées |
| Build incrémental TypeScript obsolète : `dist/` incomplet après nettoyage | `incremental: false` |
| Reprise USSD avec une clé d'idempotence déjà utilisée pour un autre opérateur → échec du paiement | nouvelle clé et une relance (le garde-fou « un paiement actif par facture » reste en base) |
| Attente du résultat par sondage de la base toutes les 80 ms par session | notification Redis (pub/sub) avec sondage de secours |
| Attente USSD de 4 s > 1 s exigée | réduite à 800 ms ; au-delà : « paiement en cours de vérification — SMS à suivre » |

## Limites connues (non cachées)

* Les journaux d'erreur « Transaction inconnue » / « Audit impossible » vus pendant les tests e2e proviennent du nettoyage de la base entre deux tests (minuteur de règlement tardif) : sans effet sur les résultats.
* Les tests de charge ont tourné sur la **même machine** que le système testé (k6, Docker Desktop, base, backend) : les chiffres sont indicatifs, pas ceux d'un serveur dédié.
* Aucune vérification avec un vrai opérateur ni de vrais SMS (hors périmètre : tout est simulé).
