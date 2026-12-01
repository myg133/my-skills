/**
 * 契约层：前端领域模型。
 * 与后端字段无关 —— 后端字段差异全部在 adapter.ts 消化。
 * 组件只认这里的类型。
 */

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  plan: 'free' | 'pro';
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ListQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
}

/** 请求三态 —— 组件必须显式处理 */
export type AsyncState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: Error }
  | { status: 'empty' }
  | { status: 'ready'; data: T };
