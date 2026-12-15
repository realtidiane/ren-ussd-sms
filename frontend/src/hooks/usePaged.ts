import { useEffect, useState } from 'react';
import { get } from '../services/api';
import type { Page } from '../services/types';
import { useApi, useDebounced } from './useApi';

/** Liste paginée + recherche + filtres, branchée sur un endpoint `Page<T>`. */
export function usePaged<T>(path: string, filters: Record<string, unknown> = {}, opts: { pageSize?: number; refreshMs?: number } = {}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const fkey = JSON.stringify(filters);
  useEffect(() => setPage(1), [q, fkey]);
  const pageSize = opts.pageSize ?? 15;
  const r = useApi(() => get<Page<T>>(path, { ...filters, search: q, page, pageSize }), [path, q, fkey, page], { refreshMs: opts.refreshMs });
  return { ...r, page, setPage, search, setSearch, pageSize };
}
