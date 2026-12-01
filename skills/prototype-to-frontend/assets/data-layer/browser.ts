/**
 * MSW 浏览器端启动。
 *
 * 必须在 render 之前 await worker.start()，
 * 否则首屏请求会漏出到真实网络。
 *
 * 需要一个 public/mockServiceWorker.js：
 *   pnpm exec msw init public/
 */
import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';

export const worker = setupWorker(...handlers);

export async function startMock() {
  await worker.start({
    // 关键：未 mock 的请求放行到真实网络，
    // 这样"部分真实 + 部分 mock"的渐进联调才成立
    onUnhandledRequest: 'bypass',
    serviceWorker: { url: '/mockServiceWorker.js' },
  });
}
