import axios, { AxiosError } from 'axios';

export const TOKEN_KEY = 'ren_token';

export const api = axios.create({ baseURL: '/api', timeout: 30_000 });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

api.interceptors.response.use(
  (r) => r,
  (err: AxiosError) => {
    if (err.response?.status === 401 && !err.config?.url?.includes('/auth/login')) onUnauthorized?.();
    return Promise.reject(err);
  },
);

/** Message d'erreur lisible depuis une réponse API. */
export function errMsg(e: unknown): string {
  const ax = e as AxiosError<{ message?: string | string[]; code?: string }>;
  const m = ax?.response?.data?.message;
  if (Array.isArray(m)) return m.join(' · ');
  if (m) return m;
  if (ax?.code === 'ECONNABORTED') return 'Délai dépassé : le serveur ne répond pas.';
  if (ax?.message === 'Network Error') return 'Serveur injoignable. Vérifiez que le backend est démarré.';
  return (e as Error)?.message ?? 'Erreur inconnue';
}

export const get = async <T,>(url: string, params?: Record<string, unknown>) => (await api.get<T>(url, { params: clean(params) })).data;
export const post = async <T,>(url: string, body?: unknown, headers?: Record<string, string>) => (await api.post<T>(url, body, { headers })).data;
export const put = async <T,>(url: string, body?: unknown) => (await api.put<T>(url, body)).data;
export const patch = async <T,>(url: string, body?: unknown) => (await api.patch<T>(url, body)).data;

function clean(p?: Record<string, unknown>) {
  if (!p) return p;
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v !== undefined && v !== null));
}
