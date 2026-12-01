# 数据层：可替换的 mock client

目标：**业务组件永远不改。** 换真实接口时只动数据层配置，不动任何组件文件。

## 架构

```
src/
├── lib/api/
│   ├── client.ts          # 唯一出口，组件只 import 这个
│   ├── types.ts           # 契约类型（领域模型），后端无关
│   ├── adapter.ts         # DTO → 领域模型（后端字段变化只改这里）
│   └── endpoints.ts       # 路径与 HTTP 方法集中定义
└── mock/
    ├── browser.ts         # MSW worker 启动
    ├── handlers.ts        # 请求拦截 → 返回 mock 数据
    └── db.ts              # 假数据（种子数据）
```

组件里永远只有这一行：

```ts
import { api } from '@/lib/api/client';
```

## 三层职责

**`types.ts` —— 契约层。** 定义组件实际使用的领域模型。这是前后端的唯一约定面。

```ts
export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  plan: 'free' | 'pro';
}

export interface UserListQuery {
  page?: number;
  keyword?: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
}
```

**`adapter.ts` —— 适配层。** 后端 DTO 与领域模型的转换。这是"适配"二字的落点：后端字段叫 `user_name`、`avatar`、`plan_type=2`，都在这里翻译掉，组件感知不到。

```ts
import type { User } from './types';

// 后端真实 DTO —— 首次对接真实接口时按实际字段填写
interface UserDTO {
  user_id: string;
  user_name: string;
  email_address: string;
  avatar: string | null;
  plan_type: number;
}

export function toUser(dto: UserDTO): User {
  return {
    id: dto.user_id,
    name: dto.user_name,
    email: dto.email_address,
    avatarUrl: dto.avatar,
    plan: dto.plan_type === 2 ? 'pro' : 'free',
  };
}
```

**`client.ts` —— 出口层。** 决定走 mock 还是真实后端，并统一处理错误与加载态。

```ts
import { toUser } from './adapter';
import { endpoints } from './endpoints';
import type { User, Paged, UserListQuery } from './types';

const BASE = import.meta.env.VITE_API_BASE ?? '/api';
// Next.js: process.env.NEXT_PUBLIC_API_BASE ?? '/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init,
  });
  if (!res.ok) {
    throw new ApiError(res.status, await res.text().catch(() => ''));
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export class ApiError extends Error {
  constructor(public status: number, public body: string) {
    super(`API ${status}`);
  }
}

export const api = {
  async getUser(id: string): Promise<User> {
    const dto = await request<Parameters<typeof toUser>[0]>(endpoints.user(id));
    return toUser(dto);
  },

  async listUsers(q: UserListQuery = {}): Promise<Paged<User>> {
    const params = new URLSearchParams();
    if (q.page) params.set('page', String(q.page));
    if (q.keyword) params.set('keyword', q.keyword);
    const dto = await request<{ items: any[]; total: number; page: number }>(
      `${endpoints.users}?${params}`,
    );
    return { ...dto, items: dto.items.map(toUser) };
  },
};
```

**关键点：`request` 走的是真实 fetch。** mock 不在 client 里做分支判断，而是由 MSW 在网络层拦截。这样 mock 与真实的代码路径完全一致，切换零风险。

## 切换机制

**开发期（mock）**：MSW 拦截 `fetch`，返回 `db.ts` 的假数据。组件代码与生产完全一样。

**接真实后端**：只需两步，都不碰组件。

1. 配好环境变量指向真实后端
   ```
   VITE_API_BASE=https://api.example.com
   VITE_ENABLE_MOCK=false
   ```
2. 按后端实际字段，把 `adapter.ts` 里的 DTO 与映射改对

**逐步替换**（推荐，避免一次性全切）：MSW 支持按路径放行。已联调通的接口从 handlers 删掉即可，未联调的继续 mock，可以长期共存。

```ts
// mock/handlers.ts
import { http, HttpResponse } from 'msw';
import { db } from './db';

export const handlers = [
  http.get('/api/users', ({ request }) => {
    const url = new URL(request.url);
    const keyword = url.searchParams.get('keyword') ?? '';
    const page = Number(url.searchParams.get('page') ?? 1);
    const filtered = db.users.filter(u => u.name.includes(keyword));
    return HttpResponse.json({
      items: filtered.slice((page - 1) * 10, page * 10),
      total: filtered.length,
      page,
    });
  }),

  http.get('/api/users/:id', ({ params }) => {
    const user = db.users.find(u => u.id === params.id);
    if (!user) return new HttpResponse(null, { status: 404 });
    return HttpResponse.json(user);
  }),
];
```

## 三种必须 mock 的场景

只 mock happy path 是不够的，这三类要在 handlers 里显式提供：

- **空状态**：`keyword=__empty__` 返回空列表，用于验收组件的空态
- **错误态**：`id=__error__` 返回 500，用于验收错误提示
- **慢网络**：加 `await delay(1500)`，验收 loading 骨架

原型通常只画了 happy path，三态必须补全。这是 skill 允许超出原型结构的唯一例外。

## MSW 初始化

```ts
// src/mock/browser.ts
import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';

export const worker = setupWorker(...handlers);
```

```ts
// src/main.tsx —— 仅开发环境启用
async function bootstrap() {
  if (import.meta.env.DEV && import.meta.env.VITE_ENABLE_MOCK !== 'false') {
    const { worker } = await import('./mock/browser');
    await worker.start({ onUnhandledRequest: 'bypass' });
  }
  // ...render
}
```

`onUnhandledRequest: 'bypass'` 很重要：未 mock 的请求放行到真实网络，这样"部分真实 + 部分 mock"的渐进联调才成立。

## 禁止做的事

- 组件内直接 `fetch`、`axios`，或写死 URL
- 把 mock 数据以 `const mockUsers = [...]` 形式放在组件文件或组件同目录
- 在 client 里写 `if (USE_MOCK) return fakeData` —— 会把 mock 逻辑带进生产包，且两条代码路径不一致
- 让 adapter 承担业务逻辑（如过滤、排序），它只做字段映射与类型转换
