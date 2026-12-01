/**
 * 入口接线示例（Vite）。
 * Next.js 放到 app/layout.tsx 的 client 边界组件里，或 middleware。
 */
async function bootstrap() {
  if (import.meta.env.DEV && import.meta.env.VITE_ENABLE_MOCK !== 'false') {
    const { startMock } = await import('./mock/browser');
    await startMock();
  }
  const { createRoot } = await import('react-dom/client');
  const { App } = await import('./App');
  createRoot(document.getElementById('root')!).render(<App />);
}

void bootstrap();
