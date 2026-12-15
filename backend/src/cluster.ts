/**
 * Point d'entrée de production : plusieurs processus Node (un par cœur utile) derrière le même port.
 * L'état partagé est dans Redis (sessions USSD, verrous, sessions d'authentification) et PostgreSQL
 * (transitions atomiques, contraintes d'unicité) : n'importe quel processus peut traiter n'importe quelle requête.
 *
 * WEB_CONCURRENCY=1 (défaut) => un seul processus, comme `node dist/main.js`.
 * Seul le processus n°0 exécute les tâches planifiées (rapprochement, balayage des paiements, SMS…) et le seed.
 */
import cluster from 'node:cluster';

const workers = Math.max(1, Number(process.env.WEB_CONCURRENCY ?? 1));

if (workers === 1 || !cluster.isPrimary) {
  if (cluster.isWorker && process.env.WORKER_INDEX !== '0') process.env.DISABLE_JOBS = 'true';
  require('./main');
} else {
  let stopping = false;
  const spawn = (index: number) => {
    const w = cluster.fork({ WORKER_INDEX: String(index), ...(index === 0 ? {} : { SEED_ON_START: 'false' }) });
    w.on('exit', (code) => {
      if (!stopping) {
        // eslint-disable-next-line no-console
        console.error(`Processus ${index} arrêté (code ${code}) : redémarrage`);
        setTimeout(() => spawn(index), 1000);
      }
    });
    return w;
  };
  // Le processus 0 démarre d'abord (migrations déjà appliquées, seed éventuel) ; les autres le suivent.
  const first = spawn(0);
  first.once('listening', () => { for (let i = 1; i < workers; i++) spawn(i); });
  for (const sig of ['SIGTERM', 'SIGINT'] as const) {
    process.on(sig, () => { stopping = true; for (const w of Object.values(cluster.workers ?? {})) w?.process.kill(sig); setTimeout(() => process.exit(0), 3000); });
  }
}
