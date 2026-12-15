// Test de charge k6 — 200 sessions USSD simultanées (test n°9 du cahier des charges).
//
//   docker run --rm -i -e BASE_URL=http://host.docker.internal:3000 -e GATEWAY_KEY=<USSD_GATEWAY_KEY> \
//     -v "$PWD/load-tests/k6:/scripts" grafana/k6 run /scripts/ussd-load.js
//
// Prérequis côté backend : THROTTLE_LIMIT élevé (la préparation émet ~1 500 requêtes authentifiées)
// et PROVIDER_SETTLE_DELAY_MS=100 (délai de règlement du fournisseur simulé).
//
// Préparation (setup) : crée POOL abonnés neufs, chacun avec UNE facture, pour que les paiements « propres »
// ne se disputent pas la même facture.
//
// Temps de réflexion : THINK (défaut 2 s) entre deux écrans, comme un vrai utilisateur ; THINK=0 = saturation.
// Scénario par session virtuelle (200 simultanées) :
//   - 55 % consulte une facture puis quitte,
//   - 25 % consulte l'historique,
//   - 15 % paie une facture NEUVE (abonné dédié)            -> métrique ussd_pay_final_ms (seuil < 1 s)
//   -  5 % paie sur REN001..REN020 : beaucoup de sessions se disputent les mêmes factures
//          (stress d'idempotence : une seule peut aboutir)  -> métrique ussd_pay_contended_ms (informative)
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:3000';
const KEY = __ENV.GATEWAY_KEY;
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@ren.sn';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'Ren@2026-demo';
const VUS = Number(__ENV.VUS || 200);
const DURATION = __ENV.DURATION || '45s';
const POOL = Number(__ENV.POOL || 900);
// Temps de réflexion moyen d'un utilisateur entre deux écrans (s). 0 = test de saturation (rafale sans pause).
const THINK = Number(__ENV.THINK ?? 2);

const screenLatency = new Trend('ussd_screen_ms', true);
const payFinalLatency = new Trend('ussd_pay_final_ms', true);
const payContendedLatency = new Trend('ussd_pay_contended_ms', true);
const screenOk = new Rate('ussd_screen_ok');
const freshAttempts = new Counter('fresh_payments_attempted');

export const options = {
  setupTimeout: '180s',
  scenarios: {
    ussd: { executor: 'constant-vus', vus: VUS, duration: DURATION, gracefulStop: '30s' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    ussd_screen_ms: ['p(95)<1000', 'p(99)<1000'],
    ussd_pay_final_ms: ['p(95)<1000'],
    ussd_screen_ok: ['rate>0.99'],
  },
};

const gw = { 'Content-Type': 'application/json', 'x-gateway-key': KEY };

export function setup() {
  const login = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }), { headers: { 'Content-Type': 'application/json' } });
  if (login.status !== 200) throw new Error(`login admin impossible (${login.status}) : ${login.body}`);
  const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${login.json('accessToken')}` };
  const due = new Date(Date.now() + 20 * 864e5).toISOString();
  const mk = [];
  for (let i = 0; i < POOL; i++) {
    const n = 100000 + i;
    mk.push(['POST', `${BASE}/api/subscribers`, JSON.stringify({ number: `REN${n}`, firstName: 'Charge', lastName: `K6-${i}`, phone: `221780${String(1000000 + i).slice(1)}`, address: 'Zone de test', neighborhood: 'Test', language: 'FR' }), { headers: h }]);
  }
  for (let i = 0; i < mk.length; i += 50) http.batch(mk.slice(i, i + 50));
  const inv = [];
  for (let i = 0; i < POOL; i++) {
    inv.push(['POST', `${BASE}/api/invoices`, JSON.stringify({ subscriberNumber: `REN${100000 + i}`, period: '2026-12', amount: 5000, dueDate: due }), { headers: h }]);
  }
  let created = 0;
  for (let i = 0; i < inv.length; i += 50) for (const r of http.batch(inv.slice(i, i + 50))) if (r.status === 201) created++;
  console.log(`setup : ${created}/${POOL} abonnés+factures neufs prêts`);
  return { created };
}

function step(sessionId, phone, input, trend) {
  const res = http.post(`${BASE}/api/ussd`, JSON.stringify({ sessionId, phoneNumber: phone, input }), { headers: gw, tags: { name: 'ussd' } });
  const ok = check(res, { 'HTTP 200': (r) => r.status === 200, 'écran reçu': (r) => !!r.json('message') });
  screenOk.add(ok);
  (trend || screenLatency).add(res.timings.duration);
  if (THINK > 0 && !res.json('end')) sleep(THINK * (0.5 + Math.random())); // l'utilisateur lit l'écran puis répond
  return res.status === 200 ? res.json() : { end: true, message: '' };
}

function payFlow(sid, phone, num, finalTrend) {
  let s = step(sid, phone, '2');
  if (!s.end) s = step(sid, phone, num); // consultation
  if (!s.end) s = step(sid, phone, '1'); // Continuer
  if (!s.end) s = step(sid, phone, '1'); // Confirmer
  if (!s.end) return step(sid, phone, String(1 + Math.floor(Math.random() * 3)), finalTrend); // opérateur -> résultat
  return s;
}

let myFresh = 0; // paiements « propres » déjà faits par CETTE session virtuelle (état propre à chaque VU)

export default function (data) {
  const r = Math.random();
  const sid = `k6-${__VU}-${__ITER}-${Date.now()}`;
  const seed = 1 + Math.floor(Math.random() * 20);
  const seedNum = `REN${String(seed).padStart(3, '0')}`;
  const seedPhone = `22177100${String(seed).padStart(4, '0')}`;
  const slots = Math.floor(data.created / VUS); // abonnés neufs réservés à chaque VU : jamais partagés

  if (r < 0.15 && myFresh < slots) {
    const idx = (__VU - 1) * slots + myFresh++;
    const num = `REN${100000 + idx}`;
    const phone = `221780${String(1000000 + idx).slice(1)}`;
    step(sid, phone, '');
    freshAttempts.add(1);
    payFlow(sid, phone, num, payFinalLatency);
  } else if (r < 0.2) {
    step(sid, seedPhone, '');
    payFlow(sid, seedPhone, seedNum, payContendedLatency);
  } else if (r < 0.75) {
    step(sid, seedPhone, '');
    let s = step(sid, seedPhone, '1'); // Consulter ma facture
    if (!s.end) s = step(sid, seedPhone, seedNum);
    if (!s.end) step(sid, seedPhone, '2');
  } else {
    step(sid, seedPhone, '');
    step(sid, seedPhone, '3'); // Historique
  }
  sleep(0.5 + Math.random());
}
