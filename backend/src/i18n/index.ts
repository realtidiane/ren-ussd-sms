import { fr } from './fr';
import { wo } from './wo';
import { Lang, Messages } from './types';

export { Lang, Messages } from './types';

const catalog: Record<Lang, Messages> = { FR: fr, WO: wo };

export function t(lang: Lang | string | undefined | null): Messages {
  return catalog[(lang as Lang) ?? 'FR'] ?? fr;
}

export const SUPPORTED_LANGS: Lang[] = ['FR', 'WO'];
