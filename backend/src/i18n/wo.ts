import { Messages } from './types';

/**
 * Traductions en wolof (orthographe CLAD simplifiée, adaptée aux écrans USSD).
 * NB : à faire relire par un locuteur natif avant tout déploiement réel.
 */
export const wo: Messages = {
  code: 'WO',
  mainMenu: `Dalal ak jàmm ci REN.\n\n1. Seetlu sama faktiir\n2. Fey sama faktiir\n3. Feyu yi ma def\n4. Yëgal ndox mu di tuuru\n5. Soppi làkk\n6. Génn`,
  askSubscriber: `Duggal sa numeró abone.\n(ex. REN001)`,
  invalidSubscriber: `Numeró abone bi gisunu ko.\nDuggalaat sa numeró abone (ex. REN001).`,
  tooManyAttempts: `Jéem nga lool. Ba benn yoon.`,
  noPayableInvoice: (name) => `Salaam ${name}, amul faktiir bu war a fey. Jërëjëf !`,
  invoiceViewPay: (p) =>
    `Faktiir REN\nAbone : ${p.name} (${p.number})\nRef. : ${p.reference}\nXaalis bi : ${p.amount} FCFA\nBés bi mu war a mujj : ${p.dueDate}${p.overdue ? ' (DAFA ÀNDDI)' : ''}${p.others ? `\n+${p.others} yeneen faktiir` : ''}\n\n1. Kontine\n2. Dellu`,
  invoiceViewInfo: (p) =>
    `Faktiir REN\nAbone : ${p.name} (${p.number})\nRef. : ${p.reference}\nXaalis bi : ${p.amount} FCFA\nBés bi mu war a mujj : ${p.dueDate}${p.overdue ? ' (DAFA ÀNDDI)' : ''}${p.others ? `\n+${p.others} yeneen faktiir` : ''}`,
  confirmPayment: (amount) =>
    `Dinga fey sa faktiir.\nXaalis bi : ${amount} FCFA.\n\n1. Wóor fey bi\n2. Neenal`,
  chooseOperator: `Ni nga bëgg a fey ?\n\n1. Orange Money (simulation)\n2. Wave (simulation)\n3. Free Money (simulation)`,
  paymentSuccess: (ref) => `Feyu bi jàll na !\nReferans : ${ref}\nDinaa la yónnee SMS ngir wóor ko.`,
  paymentFailed: `Feyu bi jàllul.\nAmul xaalis bu ñu jël.\nJéemaatal ci kanam.`,
  paymentPending: (ref) =>
    `Feyu bi mi ngi ci seet.\nReferans : ${ref}\nAmul xaalis bu ñu jël ba tey. Dinaa la yónnee SMS.`,
  paymentInProgress: (ref) =>
    `Am na feyu bu ngi ci jëf ci faktiir bii.\nReferans : ${ref}\nDinaa la yónnee SMS bu ñu ko wóorlée.`,
  alreadyPaid: `Faktiir bii feye nañu ko. Jërëjëf !`,
  paymentCancelled: `Feyu bi neenal nañu ko. Amul xaalis bu ñu jël.`,
  historyEmpty: `Amul feyu bu ñu gis ci abone bii.`,
  historyHeader: (name) => `Feyu yu mujj yi - ${name}`,
  historyLine: (date, amount, status) => `${date} ${amount}F ${status}`,
  statusLabels: { CREATED: 'Tambali', PENDING: 'Ci seet', SUCCESS: 'Feyu na', FAILED: 'Jàllul', EXPIRED: 'Jeex na' },
  leakType: `Lan mooy jafe-jafe bi ?\n\n1. Ndox mu di tuuru ci tuyo bi\n2. Kompteer\n3. Bornu-ndox\n4. Yeneen`,
  leakLocation: `Wax fu fi nekk (dëkk, ru).`,
  leakDescription: `Waxal ci kanam jafe-jafe bi.`,
  leakThanks: (ref) => `Yëgle bi dugg na.\nReferans : ${ref}\nSéttkat dina dikk. Jërëjëf.`,
  languageMenu: `Làkk / Langue\n\n1. Français\n2. Wolof`,
  languageChanged: `Làkk bi : Wolof.`,
  goodbye: `Jërëjëf ci REN. Ba benn yoon.`,
  invalidChoice: `Tànn bi baaxul. Jéemaatal.`,
  sessionExpired: `Seesiyoŋ bi jeex na. Bindaat *123#.`,
  systemError: `Servis bi amul léegi. Jéemaatal ci kanam.`,
  resumePrompt: `Am nga jëf ju nekk ci yoon.\n\n1. Kontine\n2. Tambali bu bees`,
  sms: {
    receipt: (firstName, amount, ref) =>
      `REN - Régie des Eaux de Ndayane\nSalaam ${firstName},\nFeyu bi (${amount} FCFA) jàll na.\nReferans : ${ref}.\nJërëjëf ci sa wóolu.`,
    failure: () =>
      `REN - Feyu bi jàllul.\nAmul xaalis bu ñu jël.\nJéemaatal ci kanam walla woo sunu servisu kliyaŋ.`,
  },
};
