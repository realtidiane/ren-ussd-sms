-- Invariants à vérifier après un test de charge (0 ligne = OK pour les 5 premières requêtes).
SELECT 'factures avec >1 paiement actif/réussi' AS controle, "invoiceId", COUNT(*) FROM payments WHERE status IN ('CREATED','PENDING','SUCCESS') GROUP BY "invoiceId" HAVING COUNT(*) > 1;
SELECT 'paiements SUCCESS sans facture PAID' AS controle, p.id FROM payments p JOIN invoices i ON i.id = p."invoiceId" WHERE p.status = 'SUCCESS' AND i.status <> 'PAID';
SELECT 'factures PAID sans paiement SUCCESS' AS controle, i.id FROM invoices i WHERE i.status = 'PAID' AND NOT EXISTS (SELECT 1 FROM payments p WHERE p."invoiceId" = i.id AND p.status = 'SUCCESS') AND i."paidAt" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payments p2 WHERE p2."invoiceId" = i.id);
SELECT 'paiements SUCCESS avec <>1 SMS reçu' AS controle, p.id, COUNT(s.id) FROM payments p LEFT JOIN sms_notifications s ON s."paymentId" = p.id AND s.type = 'RECEIPT' WHERE p.status = 'SUCCESS' GROUP BY p.id HAVING COUNT(s.id) <> 1;
SELECT 'clés d''idempotence en double' AS controle, "idempotencyKey", COUNT(*) FROM payments GROUP BY "idempotencyKey" HAVING COUNT(*) > 1;
SELECT 'paiements par statut' AS controle, status, COUNT(*) FROM payments GROUP BY status ORDER BY status;
SELECT 'sessions USSD' AS controle, COUNT(*) FROM ussd_sessions;
