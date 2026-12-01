# prototype-to-frontend

把 HTML 原型无损搬进前端框架的 skill，附带可替换真实接口的 mock 数据层。

## 它解决什么

原型效果好，落地到框架后样式、布局、动效、间距跑偏；mock 数据散在组件里，接真接口要逐个文件改。

根因不是 AI 翻得不准，而是**落地时把 CSS 重写了一遍**。本 skill 的纪律是：只搬运，不重写。

## 安装

框架无关，把整个 `prototype-to-frontend` 目录复制到以下任一位置即可：

| 作用域 | 路径 |
|---|---|
| 项目内（推荐，随仓库走） | `<项目>/.agents/skills/` |
| 全局（所有项目可用） | `~/.agents/skills/` |

macOS / Linux：

```bash
mkdir -p .agents/skills && cp -r prototype-to-frontend .agents/skills/
```

Windows PowerShell：

```powershell
New-Item -ItemType Directory -Force .agents\skills | Out-Null
Copy-Item -Recurse -Force prototype-to-frontend .agents\skills\
```

不依赖任何构建步骤或包管理。唯一可执行文件 `scripts/token-scan.mjs` 是零依赖脚本，需要 Node 18+。

装好后在会话里问「原型怎么落地到 React」「html 转前端样式不一致怎么办」应能触发。

## 目录结构

```
prototype-to-frontend/
├── SKILL.md                          主流程：三规则、两阶段、偏差对照表
├── MAINTAINING.md                    维护指南（给改这个 skill 的 agent 看）
├── references/
│   ├── framework-agnostic.md         通用规则（含样式/行为的区别）
│   ├── react.md                      React / Next 专属禁令
│   ├── vue.md                        Vue 3 专属，含 scoped 陷阱
│   ├── svelte.md                     Svelte / SvelteKit
│   ├── data-layer.md                 适配层 + MSW 完整设计
│   ├── visual-verification.md        Playwright 截图 diff
│   └── report.md                     落地报告模板
├── assets/
│   ├── data-layer/                   可直接复制的数据层骨架
│   │   ├── types.ts                  契约层（领域模型）
│   │   ├── adapter.ts                适配层（DTO → 模型）
│   │   ├── client.ts                 出口层（唯一 import）
│   │   ├── endpoints.ts              路径集中定义
│   │   ├── db.ts                     种子数据（DTO 形状）
│   │   ├── handlers.ts               MSW handlers
│   │   ├── browser.ts                MSW 启动
│   │   └── main.example.tsx          入口接线示例
│   └── example/                      对照样例
│       ├── proto/user-card.html      原型
│       ├── good/UserCard.tsx         正确搬运（校验通过）
│       └── bad/UserCard.tsx          被规范化的反面教材
└── scripts/
    └── token-scan.mjs                零依赖，Node 18+
```

## 脚本用法

先设好 `$SKILL` 指向安装目录（装全局则用 `~/.agents/skills/prototype-to-frontend`）。

```bash
# macOS / Linux
SKILL=.agents/skills/prototype-to-frontend

# 1. 扫描原型，把硬编码值归拢成 token 建议
node "$SKILL/scripts/token-scan.mjs" proto/
node "$SKILL/scripts/token-scan.mjs" proto/ --out tokens.suggested.css   # 同时产出 CSS 变量
node "$SKILL/scripts/token-scan.mjs" proto/ --min 3                      # 只建议出现 ≥3 次的

# 2. 校验搬运保真（落地后跑，秒级）
node "$SKILL/scripts/token-scan.mjs" --classes proto/user-card.html src/components/UserCard.tsx
node "$SKILL/scripts/token-scan.mjs" --classes proto/card.html src/UserCard.tsx --ignore p-10,bg-white
```

Windows PowerShell 把 `$SKILL` 设成 `".agents\skills\prototype-to-frontend"` 即可，命令其余部分相同（引号内用反斜杠）。

退出码：`0` 通过，`2` 有差异（可直接接入 CI 或 pre-commit）。

`--classes` 按**多重集**比对而非按位置：只看出现了哪些 class、各多少次，不关心顺序（顺序不影响渲染）。这避免了 `body` 包裹层造成的整体错位误判。

两条命令都已在 Node 22 上实测，见下方「实测结果」。

## 两条门禁

| 门禁 | 命令 | 覆盖 | 成本 |
|---|---|---|---|
| A. class 保真 | `token-scan.mjs --classes` | 静态字面量、任意值被改 | 秒级 |
| B. 截图 diff | `playwright test` | 像素级真实渲染，权威 | 分钟级 |

A 快但只看静态字面量，条件类名和变量拼接看不到。B 是唯一能证明"一致"的手段。**两道都过才算落地完成。**

## mock 层的切换机制

组件永远只 `import { api } from '@/lib/api/client'`，走真实 `fetch`。mock 由 MSW 在网络层拦截，所以 mock 与生产的代码路径完全一致。

接真实后端时**只动两处，不碰组件**：

1. 环境变量指向真实后端
   ```
   VITE_API_BASE=https://api.example.com
   VITE_ENABLE_MOCK=false
   ```
2. 按后端实际字段修改 `adapter.ts`

渐进联调：已联调通的接口从 `handlers.ts` 删掉即可，MSW 的 `onUnhandledRequest: 'bypass'` 会让它放行到真实网络，未联调的继续 mock，可长期共存。

## 实测结果

示例原型 `assets/example/proto/user-card.html`，Node v22.22.2：

- token 扫描：正确识别 22 个任意值，归并 17 组，`13px` 在 p/gap/mt/px 中出现 4 次被正确合并建议提取
- 正确搬运 `good/UserCard.tsx`：`✓ class 完全一致`，退出码 0
- 反面教材 `bad/UserCard.tsx`：抓出 22 个被规范化的任意值（`p-[13px]`→`p-3`、`w-[347px]`→`w-80` 等）+ 22 个新增 class，退出码 2

## 已知限制

- `--classes` 只比对静态字符串字面量。`className={cn(base, active && 'x')}` 或模板拼接不会被检测，必须靠截图 diff 兜底。
- 截图 diff 需要原型和开发服务器同时可访问，CI 里要配 `webServer`。字体未加载是最常见的假失败源，测试里已加 `document.fonts.ready` 等待。
- 本 skill 是"两套代码"前提下的最优解。若技术栈尚可重选，直接选 Astro / SvelteKit 让原型即产品，则不需要这套约束。
