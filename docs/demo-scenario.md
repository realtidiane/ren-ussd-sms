# Scénario de démonstration (2 à 3 minutes)

> La vidéo n'a **pas** été enregistrée dans cette livraison ; ce scénario est conçu pour être filmé tel quel (OBS, enregistreur Windows `Win+G`…).

Prérequis : `docker compose up -d --build`, puis ouvrir <http://localhost:8088>. Connexion : `admin@ren.sn` / mot de passe démo du README.

| Temps | Action | Ce que le jury doit voir |
|---|---|---|
| 0:00 | Tableau de bord | indicateurs et graphiques issus de la base ; compteurs de paiements |
| 0:20 | **Simulateur USSD** : numéro REN003 (ou REN004), composer `*123#` | menu principal ; langue du client (wolof pour REN003) |
| 0:35 | `2` → `REN003` → `1` (Continuer) → `1` (Confirmer) → `2` (Wave) | **5 écrans**, latence affichée par écran, écran final « Paiement effectué… Référence REN-2026-000xx » |
| 1:00 | **Paiements** → ouvrir la référence | état SUCCESS, machine à états (chemin CREATED → PENDING → SUCCESS), événements, clé d'idempotence, SMS de reçu, transaction fournisseur |
| 1:20 | **Centre de simulation** → section fournisseur : transaction réussie → **« Rejouer webhook ×3 »** | 3 webhooks envoyés |
| 1:40 | Retour sur le détail du paiement | toujours **un seul** paiement SUCCESS, **un seul** SMS ; événements `DUPLICATE_EVENT` / `DUPLICATE_STATE` conservés, aucun double paiement |
| 2:00 | Centre de simulation → « Requêtes identiques en parallèle » = 10 sur un autre abonné | « 10 requêtes → 1 paiement distinct » |
| 2:20 | Scénario `UNAVAILABLE` puis un paiement | paiement PENDING (jamais de faux succès), puis « Vérifier le statut » |
| 2:40 | **Rapprochement** → Lancer | écarts détectés, gravité, traitement par un agent |

Astuce : « Tout réinitialiser » dans le centre de simulation remet le fournisseur en mode normal.
