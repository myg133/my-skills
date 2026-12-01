/**
 * 出口层：组件唯一的 import 来源。
 *
 * 走的是真实 fetch —— mock 由 MSW 在网络层拦截，
 * 所以 mock 与生产的代码路径完全一致，切换零风险。
 */
import { toUser, toPagedUser, toUserDTO } from './adapter';
import type { UserDTO } from './adapter';
import { endpoints } from './endpoints';
import type { User, Paged, ListQuery } from './types';

/**
 * Vite:      import.meta.env.VITE_API_BASE
 * Next.js:   process.env.NEXT_PUBLIC_API_BASE
 * 其他:      按构建工具调整
 */
const BASE =
  (import.meta as any).env?.VITE_API_BASE ??
  (typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_API_BASE : undefined) ??
  '/api';

const TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: string,
  ) {
    super(`API ${status}: ${body.slice(0, 200)}`);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      signal: ac.signal,
      headers: {
        'Content-Type': 'application/json',
        ...init?.headers,
      },
    });
    if (!res.ok) {
      throw new ApiError(res.status, await res.text().catch(() => ''));
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  async getUser(id: string): Promise<User> {
    const dto = await request<UserDTO>(endpoints.user(id));
    return toUser(dto);
  },

  async listUsers(q: ListQuery = {}): Promise<Paged<User>> {
    const p = new URLSearchParams();
    if (q.page) p.set('page', String(q.page));
    if (q.pageSize) p.set('page_size', String(q.pageSize));
    if (q.keyword) p.set('keyword', q.keyword);
    const dto = await request<any>(`${endpoints.users}?${p}`);
    return toPagedUser(dto) as Paged<User>;
  },

  async updateUser(id: string, patch: Partial<User>): Promise<User> {
    const dto = await request<UserDTO>(endpoints.user(id), {
      method: 'PATCH',
      body: JSON.stringify(toUserDTO(patch)),
    });
    return toUser(dto);
  },
};

export type Api = typeof api;
