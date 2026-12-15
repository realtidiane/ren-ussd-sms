# Machine à états des paiements

Source unique de vérité : `backend/src/payments/payment-state-machine.ts`. Diagramme : `docs/payment-state-machine.png`.

![Machine à états](payment-state-machine.png)

## Transitions autorisées

| De \ Vers | CREATED | PENDING | SUCCESS | FAILED | EXPIRED |
|---|---|---|---|---|---|
| CREATED | — | ✅ appel fournisseur | ❌ | ✅ (jamais envoyé / rejeté) | ✅ |
| PENDING | ❌ | — | ✅ webhook ou vérification | ✅ | ✅ (délai dépassé) |
| SUCCESS | ❌ | ❌ | — | ❌ | ❌ |
| FAILED | ❌ | ❌ | ❌ | — | ❌ |
| EXPIRED | ❌ | ❌ | ✅ **uniquement** confirmation tardive vérifiée | ❌ | — |

## Règles

1. **SUCCESS est terminal** : un paiement réussi ne revient jamais en arrière (testé : SUCCESS → FAILED est ignoré, événement `ILLEGAL_TRANSITION` conservé).
2. **Atomicité** : `UPDATE payments SET status = :cible WHERE id = :id AND status IN (états sources autorisés)` après `SELECT … FOR UPDATE`. Si 0 ligne modifiée, la transition n'a pas lieu (doublon, course perdue) et aucun effet de bord (facture, SMS) n'est produit.
3. **Effets de bord dans la même transaction** : passage à SUCCESS ⇒ facture `PAID` + `paidAt` + SMS de reçu en file ; passage à FAILED ⇒ SMS d'échec en file.
4. **Un seul paiement actif par facture** : index UNIQUE partiel sur `invoiceId` pour CREATED / PENDING / SUCCESS. Un paiement FAILED ou EXPIRED libère la facture pour un nouvel essai.
5. **La réponse HTTP du fournisseur ne suffit jamais** : un timeout laisse PENDING ; la vérification auprès du fournisseur (source de vérité) tranche.
6. **EXPIRED → SUCCESS** : si un nouveau paiement a entre-temps été confirmé pour la même facture, l'index unique refuse ; l'événement `CONFLICT_DUPLICATE_PAYMENT` est journalisé et l'écart est à rapprocher / rembourser.

## Événements (`payment_events`)

`CREATED`, `PROVIDER_CALL` (ACCEPTED / TIMEOUT / UNAVAILABLE / REJECTED), `TRANSITION`, `WEBHOOK` (APPLIED, DUPLICATE_EVENT, DUPLICATE_STATE, ILLEGAL_TRANSITION, AMOUNT_MISMATCH, LATE_UNCONFIRMED, VERIFIED_WITH_PROVIDER…), `VERIFY` — chaque ligne conserve l'état avant/après, la source et le `providerEventId` (UNIQUE : déduplication des webhooks).
