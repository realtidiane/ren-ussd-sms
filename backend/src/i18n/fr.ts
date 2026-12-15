import { Messages } from './types';

export const fr: Messages = {
  code: 'FR',
  mainMenu: `Bienvenue à la REN.\n\n1. Consulter ma facture\n2. Payer ma facture\n3. Historique des paiements\n4. Signaler une fuite\n5. Changer de langue\n6. Quitter`,
  askSubscriber: `Saisissez votre numéro d'abonné.\n(ex. REN001)`,
  invalidSubscriber: `Numéro d'abonné introuvable.\nSaisissez votre numéro d'abonné (ex. REN001).`,
  tooManyAttempts: `Trop de tentatives. Au revoir.`,
  noPayableInvoice: (name) => `Bonjour ${name}, vous n'avez aucune facture à payer. Merci !`,
  invoiceViewPay: (p) =>
    `Facture REN\nAbonné : ${p.name} (${p.number})\nRéf. : ${p.reference}\nMontant : ${p.amount} FCFA\nÉchéance : ${p.dueDate}${p.overdue ? ' (EN RETARD)' : ''}${p.others ? `\n+${p.others} autre(s) facture(s)` : ''}\n\n1. Continuer\n2. Retour`,
  invoiceViewInfo: (p) =>
    `Facture REN\nAbonné : ${p.name} (${p.number})\nRéf. : ${p.reference}\nMontant : ${p.amount} FCFA\nÉchéance : ${p.dueDate}${p.overdue ? ' (EN RETARD)' : ''}${p.others ? `\n+${p.others} autre(s) facture(s)` : ''}`,
  confirmPayment: (amount) =>
    `Vous êtes sur le point de payer votre facture.\nMontant : ${amount} FCFA.\n\n1. Confirmer le paiement\n2. Annuler`,
  chooseOperator: `Mode de paiement\n\n1. Orange Money (simulation)\n2. Wave (simulation)\n3. Free Money (simulation)`,
  paymentSuccess: (ref) => `Paiement effectué avec succès !\nRéférence : ${ref}\nUn SMS de confirmation vous sera envoyé.`,
  paymentFailed: `Votre paiement n'a pas abouti.\nAucun paiement n'a été confirmé.\nVeuillez réessayer ultérieurement.`,
  paymentPending: (ref) =>
    `Votre paiement est en cours de vérification.\nRéférence : ${ref}\nAucun paiement n'est confirmé pour l'instant. Vous recevrez un SMS.`,
  paymentInProgress: (ref) =>
    `Un paiement est déjà en cours pour cette facture.\nRéférence : ${ref}\nVous recevrez un SMS dès confirmation.`,
  alreadyPaid: `Cette facture est déjà payée. Merci !`,
  paymentCancelled: `Paiement annulé. Aucun débit effectué.`,
  historyEmpty: `Aucun paiement trouvé pour cet abonné.`,
  historyHeader: (name) => `Derniers paiements - ${name}`,
  historyLine: (date, amount, status) => `${date} ${amount}F ${status}`,
  statusLabels: { CREATED: 'Initié', PENDING: 'En cours', SUCCESS: 'Payé', FAILED: 'Échec', EXPIRED: 'Expiré' },
  leakType: `Type de problème\n\n1. Fuite sur conduite\n2. Compteur\n3. Borne-fontaine\n4. Autre`,
  leakLocation: `Indiquez la localisation (quartier, rue).`,
  leakDescription: `Décrivez brièvement le problème.`,
  leakThanks: (ref) => `Signalement enregistré.\nRéférence : ${ref}\nUne équipe va intervenir. Merci.`,
  languageMenu: `Langue / Làkk\n\n1. Français\n2. Wolof`,
  languageChanged: `Langue choisie : Français.`,
  goodbye: `Merci d'avoir utilisé la REN. À bientôt.`,
  invalidChoice: `Choix invalide. Veuillez réessayer.`,
  sessionExpired: `Session expirée. Recomposez *123#.`,
  systemError: `Service momentanément indisponible. Réessayez plus tard.`,
  resumePrompt: `Vous avez une opération en cours.\n\n1. Reprendre\n2. Nouvelle opération`,
  sms: {
    receipt: (firstName, amount, ref) =>
      `REN - Régie des Eaux de Ndayane\nBonjour ${firstName},\nVotre paiement de ${amount} FCFA a été effectué avec succès.\nRéférence : ${ref}.\nMerci de votre confiance.`,
    failure: () =>
      `REN - Votre paiement n'a pas abouti.\nAucun paiement n'a été confirmé.\nVeuillez réessayer ultérieurement ou contacter notre service client.`,
  },
};
