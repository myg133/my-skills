/**
 * MSW handlers。
 *
 * 渐进联调：已联调通的接口从这里删掉，MSW 会自动放行到真实后端
 * （依赖 browser.ts 里的 onUnhandledRequest: 'bypass'）。
 *
 * 三个特殊参数用于验收非 happy path：
 *   ?keyword=__empty__   返回空列表
 *   /users/__error__     返回 500
 *   ?slow=1              延迟 1.5s，验收 loading
 */
import { http, HttpResponse, delay } from 'msw';
import { db } from './db';

const BASE = '/api';

export const handlers = [
  http.get(`${BASE}/users`, async ({ request }) => {
    const url = new URL(request.url);
    const keyword = url.searchParams.get('keyword') ?? '';
    const page = Number(url.searchParams.get('page') ?? 1);
    const pageSize = Number(url.searchParams.get('page_size') ?? 10);

    if (url.searchParams.get('slow')) await delay(1500);

    if (keyword === '__empty__') {
      return HttpResponse.json({ items: [], total: 0, page, page_size: pageSize });
    }

    const filtered = keyword
      ? db.users.filter(u => u.user_name.toLowerCase().includes(keyword.toLowerCase()))
      : db.users;

    return HttpResponse.json({
      items: filtered.slice((page - 1) * pageSize, page * pageSize),
      total: filtered.length,
      page,
      page_size: pageSize,
    });
  }),

  http.get(`${BASE}/users/:id`, async ({ params }) => {
    if (params.id === '__error__') {
      return HttpResponse.json({ message: 'internal error' }, { status: 500 });
    }
    const user = db.users.find(u => u.user_id === params.id);
    if (!user) return HttpResponse.json({ message: 'not found' }, { status: 404 });
    return HttpResponse.json(user);
  }),

  http.patch(`${BASE}/users/:id`, async ({ params, request }) => {
    const idx = db.users.findIndex(u => u.user_id === params.id);
    if (idx === -1) return HttpResponse.json({ message: 'not found' }, { status: 404 });
    const patch = (await request.json()) as Record<string, unknown>;
    db.users[idx] = { ...db.users[idx], ...patch } as typeof db.users[number];
    return HttpResponse.json(db.users[idx]);
  }),
];
