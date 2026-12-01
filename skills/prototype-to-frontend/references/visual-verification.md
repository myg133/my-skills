# 视觉验证：截图 diff

**这是唯一能证明"一致"的手段。** AI 自称一致、人工肉眼看，都不算证据。

## 原理

同一组件，在两个页面里以相同视口截图，逐像素比对：

- 原型页面：`proto/user-card.html` 的独立预览
- 落地页面：开发服务器里的组件预览路由

## 配置

```bash
pnpm add -D @playwright/test
pnpm exec playwright install chromium
```

```ts
// playwright.config.ts
import { defineConfig, devices } from '@playwright/test';

// DefineConfig 的 webServer 在 Windows 下经 cmd.exe 执行，
// 在 POSIX 下经 /bin/sh 执行，两种 shell 对 && 与引号的处理不同。
// 这里只用单条无管道命令，并让端口与目录通过参数显式传入，避免 shell 语法差异。
export default defineConfig({
  testDir: './tests/visual',
  fullyParallel: true,
  retries: 0,
  reporter: [['html', { open: 'never' }]],
  use: {
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,       // 高分辨率，浮点像素偏差更易暴露
    colorScheme: 'light',
    launchOptions: { args: ['--font-render-hinting=none'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  // 两个服务器同时起，供两个页面各自访问
  webServer: [
    {
      // serve 需提前安装：pnpm add -D serve
      // 不要写成 npx serve：npx 在离线或锁文件外的环境下行为不稳定
      command: 'serve proto -p 4321 -L',
      url: 'http://localhost:4321',
      reuseExistingServer: true,
    },
    {
      // 换成项目实际开发命令：npm run dev / yarn dev / bun dev 均可
      command: 'pnpm dev',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
    },
  ],
});
```

## 测试写法

```ts
// tests/visual/user-card.spec.ts
import { test, expect } from '@playwright/test';

const SELECTOR = '#user-card';

test('UserCard 与原型一致', async ({ page }) => {
  // 关掉动画，否则截图时动效停在中间帧，产生假失败
  const killAnim = () =>
    page.addStyleTag({
      content: `*,*::before,*::after{
        transition-duration:0s !important;
        animation-duration:0s !important;
        animation-delay:0s !important;
      }`,
    });

  await page.goto('http://localhost:4321/user-card.html');
  await page.waitForLoadState('networkidle');
  await killAnim();
  await expect(page.locator(SELECTOR)).toHaveScreenshot('user-card.proto.png', {
    maxDiffPixels: 0,
  });

  await page.goto('http://localhost:5173/dev/user-card');
  await page.waitForLoadState('networkidle');
  await killAnim();
  await expect(page.locator(SELECTOR)).toHaveScreenshot('user-card.app.png', {
    maxDiffPixels: 0,
  });
});
```

首次运行生成基线（`--update-snapshots`）。之后的每次落地都会与基线比。

## 阈值怎么定

- **`maxDiffPixels: 0`** —— 默认用这个。置零会暴露所有偏差，逼你修干净。
- 抗锯齿略有噪声时放宽到 `maxDiffPixels: 50` 或用 `threshold: 0.02`，但**放宽必须有理由并记录**，否则阈值会一路松到失去意义。
- 动态内容（时间、随机头像、图表）先固定：注入 `page.clock.setFixedTime()`，mock 层返回稳定数据。

## 字体：最常见的假失败源

字体没加载时，fallback 字体度量不同 → 行高、换行位、按钮宽度全变，diff 一片红但看着"差不多"。

在测试里显式等待字体就绪：

```ts
await page.evaluate(() => document.fonts.ready);
```

并确保两边的 `@font-face` 与 `font-family` 完全一致。若原型用 CDN 字体、落地用本地字体，先统一来源。

## 失败后怎么定位

1. 打开 `playwright-report/index.html`，看 diff 图（红块位置）
2. **按差异形态判断**（比逐个查 class 快得多）：
   - 整体位移 → 少了或多了包裹层
   - 边缘 1-2px → 任意值被规范化
   - 文字位置变但盒子不变 → 字体
   - 全部错位 → 根字号 / 容器宽度约束
3. 用浏览器 DevTools 的 computed 面板对照两边同一个属性的实际值

## 多组件批量验证

不要为每个组件写一份 spec。用数据驱动：

```ts
const COMPONENTS = [
  { name: 'user-card', selector: '#user-card' },
  { name: 'pricing-table', selector: '#pricing' },
  { name: 'nav', selector: '#nav' },
];

for (const c of COMPONENTS) {
  test(`${c.name} 与原型一致`, async ({ page }) => {
    // ...同上，用 c.selector 与 c.name
  });
}
```

## 基线不能跨平台使用

**截图基线强烈平台绑定。** 字体渲染、抗锯齿、subpixel 定位在不同操作系统上存在差异，
同一份代码在 macOS 上生成的基线，到 Windows 或 Linux 上跑几乎必然失败。

三个可行做法：

1. **只在 CI 生成基线**（推荐）。本地开发不跑截图门禁，或只跑 `--update-snapshots` 到本地临时对比，不提交。
   CI 环境固定后，基线永远由同一平台产出，结果稳定。
2. **固定容器**。用 `mcr.microsoft.com/playwright:v1.xx.x-jammy` 跑，本地与 CI 走同一个镜像。
3. **不要提交基线**。只在需要人工核对时本地生成临时截图，人眼看。

**不要为了本地通过而去改基线。** 那等于把门禁拆了。

## CI 接入

```yaml
- run: pnpm add -D @playwright/test serve
- run: pnpm exec playwright install --with-deps chromium
- run: pnpm exec playwright test tests/visual
- uses: actions/upload-artifact@v4
  if: failure()
  with:
    name: playwright-report
    path: playwright-report/
```

`--with-deps` 只在 Linux 需要，Windows 与 macOS 可省。

截图 diff 是硬门禁：不通过不合并。软门禁（只告警）会迅速被忽略。
