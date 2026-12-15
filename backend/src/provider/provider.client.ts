import { Injectable } from '@nestjs/common';
import { cfg } from '../common/config';

export class ProviderTimeoutError extends Error {
  constructor() { super('Délai dépassé en contactant le fournisseur Mobile Money'); }
}
export class ProviderUnavailableError extends Error {
  constructor(detail?: string) { super(`Fournisseur Mobile Money indisponible${detail ? ` (${detail})` : ''}`); }
}
export class ProviderRejectedError extends Error {
  constructor(public readonly status: number, detail?: string) { super(`Requête refusée par le fournisseur (${status})${detail ? `: ${detail}` : ''}`); }
}

export interface ProviderTxView {
  txId: string;
  merchantRef: string;
  operator: string;
  amount: number;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  createdAt: string;
  settledAt: string | null;
}

export interface CreateProviderTx {
  merchantRef: string;
  amount: number;
  operator: string;
  phone: string;
  callbackUrl: string;
}

/**
 * Client HTTP du fournisseur Mobile Money (simulé, mais appelé comme un vrai service distant :
 * timeout, indisponibilité et réponses ambiguës sont gérés côté REN).
 */
@Injectable()
export class ProviderClient {
  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = cfg.providerTimeoutMs): Promise<{ status: number; json: T }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${cfg.providerBaseUrl}${path}`, {
        method,
        headers: { 'content-type': 'application/json', 'x-provider-key': cfg.providerApiKey },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const json = (await res.json().catch(() => ({}))) as T;
      if (res.status >= 500) throw new ProviderUnavailableError(`HTTP ${res.status}`);
      return { status: res.status, json };
    } catch (e) {
      if (e instanceof ProviderUnavailableError) throw e;
      if ((e as Error).name === 'AbortError') throw new ProviderTimeoutError();
      throw new ProviderUnavailableError((e as Error).message);
    } finally {
      clearTimeout(timer);
    }
  }

  /** La réponse n'est JAMAIS une preuve de paiement : seule la vérification/le webhook signé l'est. */
  async create(req: CreateProviderTx): Promise<{ txId: string; accepted: true }> {
    const { status, json } = await this.call<any>('POST', '/transactions', req);
    if (status >= 400) throw new ProviderRejectedError(status, json?.message);
    return { txId: json.txId, accepted: true };
  }

  async getByRef(merchantRef: string): Promise<ProviderTxView | null> {
    const { status, json } = await this.call<any>('GET', `/transactions/by-ref/${encodeURIComponent(merchantRef)}`);
    if (status === 404) return null;
    if (status >= 400) throw new ProviderRejectedError(status, json?.message);
    return json as ProviderTxView;
  }

  async getByTxId(txId: string): Promise<ProviderTxView | null> {
    const { status, json } = await this.call<any>('GET', `/transactions/${encodeURIComponent(txId)}`);
    if (status === 404) return null;
    if (status >= 400) throw new ProviderRejectedError(status, json?.message);
    return json as ProviderTxView;
  }
}
