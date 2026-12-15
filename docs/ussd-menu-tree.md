# Arbre des menus USSD — `*123#`

Langues : français et wolof (option 5). Les textes ci-dessous sont ceux du français ; les écrans wolof ont exactement la même structure (parité contrôlée par un test unitaire : mêmes clés, longueur ≤ 182 caractères).
**Les traductions wolof sont à faire relire par un locuteur natif avant tout usage réel.**

## Menu principal

```
Bienvenue à la REN.

1. Consulter ma facture
2. Payer ma facture
3. Historique des paiements
4. Signaler une fuite
5. Changer de langue
6. Quitter
```

## Arbre

```
*123#
├─ (opération interrompue < 10 min ?) → « 1. Reprendre / 2. Nouvelle opération »
├─ 1  Consulter ma facture
│     └─ n° abonné (ex. REN001) ── inconnu : 3 essais puis fin
│           └─ [Facture : abonné, réf., montant, échéance, autres factures] ── FIN
├─ 2  Payer ma facture            ◄── parcours de paiement : 5 écrans maximum
│     ├─ Écran 1  n° abonné (identification)
│     ├─ Écran 2  consultation de la facture      1. Continuer / 2. Retour
│     ├─ Écran 3  confirmation du montant         1. Confirmer / 2. Annuler
│     ├─ Écran 4  mode de paiement                1. Orange Money  2. Wave  3. Free Money (simulation)
│     └─ Écran 5  résultat :  succès (réf. + SMS) | échec | en cours de vérification | déjà payée | paiement déjà en cours
├─ 3  Historique des paiements
│     └─ n° abonné → derniers paiements (date, montant, statut) ── FIN
├─ 4  Signaler une fuite
│     └─ n° abonné → type (1 conduite, 2 compteur, 3 borne-fontaine, 4 autre)
│           → localisation → description → « Signalement enregistré. Référence : FUI-2026-00001 » ── FIN
├─ 5  Changer de langue → 1. Français / 2. Wolof (mémorisée par numéro de téléphone)
└─ 6  Quitter → « Merci d'avoir utilisé la REN. À bientôt. » ── FIN
```

## Contraintes mesurées

| Exigence | Résultat |
|---|---|
| Paiement en 5 écrans maximum | Test 1 : identification, consultation, confirmation, opérateur, résultat = 5 écrans |
| Réponse USSD < 1 s | Test e2e (chaque requête) ; k6 200 sessions : p95 = 23 ms, p99 = 552 ms (réflexion utilisateur 2 s) |
| Paiement complet < 60 s | Parcours de test : < 3 s de bout en bout |
| Session | TTL 120 s dans Redis ; reprise 10 min ; rejeu d'une session terminée = même réponse |
| Message USSD | ≤ 182 caractères (limite classique d'un écran) — contrôlé par test |

## Messages d'erreur

| Cas | Message (FR) |
|---|---|
| Saisie invalide | « Choix invalide. Veuillez réessayer. » |
| Abonné inconnu (3 fois) | « Trop de tentatives. Au revoir. » |
| Session expirée | « Session expirée. Recomposez *123#. » |
| Facture déjà payée | « Cette facture est déjà payée. Merci ! » |
| Paiement déjà en cours | « Un paiement est déjà en cours pour cette facture… vous recevrez un SMS dès confirmation. » |
| Fournisseur en échec | « Votre paiement n'a pas abouti. Aucun paiement n'a été confirmé… » |
| Résultat incertain | « Votre paiement est en cours de vérification… Vous recevrez un SMS. » |
| Panne interne | « Service momentanément indisponible. Réessayez plus tard. » |

## SMS (simulés, stockés en base)

* Reçu : « REN - Régie des Eaux de Ndayane / Bonjour {prénom}, / Votre paiement de {montant} FCFA a été effectué avec succès. / Référence : {réf}. / Merci de votre confiance. » — un seul par paiement réussi.
* Échec : « REN - Votre paiement n'a pas abouti. Aucun paiement n'a été confirmé. … »
