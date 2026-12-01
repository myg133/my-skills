/**
 * 路径集中定义。禁止在组件或 client 里写字符串路径。
 * 后端改动路径时只改这里。
 */
export const endpoints = {
  users: '/users',
  user: (id: string) => `/users/${encodeURIComponent(id)}`,
} as const;
