---
name: prototype-to-frontend
description: Use when moving an HTML prototype into a frontend framework (React, Next, Vue, Svelte, etc.) and it must stay visually identical, or when mock data must be swappable for a real backend. Covers per-component lossless migration discipline, design token extraction so prototype and app share one source, a swappable mock data layer (api adapter + MSW), and verification with class-fidelity check plus per-component screenshot diff. Triggers on 原型落地 / 原型转前端 / 原型转代码 / html 转 React / html 转 Vue / html 转前端 / 原型即前端 / 原型转框架 / 样式不一致 / 效果不一致 / 动效不一致 / 原型和实现不一样 / 组件库覆盖样式 / mock 接口 / mock 替换真实接口 / 假数据抽离 / 前端脚手架对接后端 / design token / 设计稿还原.
---

# Prototype → Frontend

## 这个 skill 解决的问题

原型效果很好，落地到框架后样式、布局、动效、间距出现偏差；以及 mock 数据散落在组件里，真实接口接入时要逐个文件改。

根因不是 AI 翻得不准，而是**落地时把 CSS 重写了一遍**。任何重写都会偏离。本 skill 的纪律是：**只搬运，不重写**。

## 三条不可违背的规则

1. **原型是视觉真值，冻结不修改。** 落地代码是待验收副本。两者冲突时，永远改落地代码。
2. **禁止规范化。** `p-[13px]` 不得改成 `p-3`，`w-[347px]` 不得改成 `w-80`。任意值是刻意的，改一个字符即视为违规。
3. **一次只搬一个组件。** 批量搬运时约束必然被稀释，第 5 个组件开始 AI 会滑向"顺手优化"。

## 完成标准

不是"看起来像"，而是同时满足：

- 该组件在相同视口下与原型截图 diff 通过（阈值见 `references/visual-verification.md`）
- 组件内无写死的 fetch/URL/假数据，全部经由数据层
- 落地报告列出全部偏离项及其理由，无未说明的偏离

## 工作流

### 阶段 0：一次性准备（每个项目做一次）

1. **冻结原型**：确认原型在 `proto/` 或类似目录，写入项目指令文件（`AGENTS.md` / `CLAUDE.md`）声明该目录只读。
2. **建立 token**：运行扫描脚本，把原型里的硬编码值归拢成变量。
   
   下文命令中的 `$SKILL` 指本 skill 的安装目录，先按实际情况设好（Windows PowerShell 用 `$env:SKILL`）。
   装在项目内就是 `.agents/skills/prototype-to-frontend`，装全局则是 `~/.agents/skills/prototype-to-frontend`。
   
   ```bash
   # macOS / Linux
   SKILL=.agents/skills/prototype-to-frontend
   node "$SKILL/scripts/token-scan.mjs" proto/index.html --out tokens.suggested.css
   ```
   
   ```powershell
   # Windows PowerShell
   $SKILL = ".agents\skills\prototype-to-frontend"
   node "$SKILL\scripts\token-scan.mjs" proto/index.html --out tokens.suggested.css
   ```
   
   审核输出，删掉一次性数值，留下真正复用的间距/圆角/字号/颜色。把它放进项目已有的 token 位置（Tailwind theme、CSS 变量、design-tokens 文件），**原型与落地代码必须引用同一份**。这一步做完，规则 2 在机制上就无法违反。
3. **建数据层**：按 `assets/data-layer/` 的文件落地适配层与 MSW，读完 `references/data-layer.md` 再动手。关键点：业务代码只 import `api`，永不直接 fetch。
4. **截图基线**：按 `references/visual-verification.md` 配置 Playwright，对原型页面逐组件截图并提交为基线。
5. **写仓库指令**：把下面这段放进 `AGENTS.md` / `CLAUDE.md`，让约束常驻，而不是每次靠人贴。

```markdown
## 原型落地规则

`proto/` 是视觉真值，已冻结，不得修改。落地代码是待验收副本。

- 搬单个组件时，先读原型源码全文，逐行对照，禁止凭印象重写
- className 原样复制，一个字符都不改。禁止规范化任意值：p-[13px] 不得改成 p-3
- 不得替换为组件库组件，即使有现成的 Card/Button
- 不得增删包裹层，不得"改进"语义化或 a11y
- 动效原样保留为 CSS，不得换成动画库
- 只做四件事：模板语法转换、提取 props、接数据层、保留动效
- 一次只搬一个组件，搬完停下等验收
- 收尾必须输出落地报告（见 references/report.md），列出所有主动改动及理由
```

### 阶段 1：搬一个组件

先读框架对应的规则（**必读，不要凭记忆**）：

- React / Next.js → `references/react.md`
- Vue 3 → `references/vue.md`
- Svelte / SvelteKit → `references/svelte.md`
- 其他框架 → 先读 `references/framework-agnostic.md`

然后按顺序执行：

1. **读原型源码全文**。不要凭上一轮的印象，原型可能已改。定位到具体元素的起止行。
2. **产出两份清单，停下来等确认**：
   - 你打算改动的每一处（class→className 之类的机械转换不算改动）
   - 组件内的硬编码值：固定尺寸、颜色、文案、假数据、内联事件
3. **确认后写代码**，只做四件事：模板语法转换、提取 props、接数据层、保留动效。
4. **禁止做的事**：换成组件库组件（即便有现成 Card/Button）、调整 DOM 层级、改进语义化或 a11y、把 CSS 动效换成动画库、引入未在原型中出现的样式。
5. **跑两道门禁**，任何一道不过都不算完成。`$SKILL` 含义同阶段 0 第 2 步：

   ```bash
   # 门禁 A：class 保真（秒级，静态）
   node "$SKILL/scripts/token-scan.mjs" --classes proto/user-card.html src/components/UserCard.tsx \
     --ignore p-10,bg-white

   # 门禁 B：截图 diff（像素级，权威）
   pnpm exec playwright test tests/visual
   ```

   门禁 A 的 `--ignore` 用于排除页面级装饰类（`body` 的 padding / 背景）与已单独验收的子组件。**不得为了让检查通过而修改 class。**

6. **写落地报告**（模板见 `references/report.md`）。

## 高频偏差对照表

出现偏差时先查这张表，多数问题在前三行。

- **任意值被规范化** → 缺 token，回到阶段 0 第 2 步。这是最高频原因。
- **字体没加载或不同** → fallback 字体度量不同，导致行高、换行位、按钮宽度全变。最隐蔽，先查 `@font-face` 与 `font-display`。
- **组件库默认样式覆盖** → Card/Input 自带 padding、line-height、border-radius。要么不换组件，要么显式用 token 覆盖回原值。
- **reset 层数不同** → 原型用 Tailwind CDN，落地用 preflight + 组件库 reset，两层叠加改掉 `button`/`img`/`input` 的默认值。
- **动效实现被换掉** → 缓动曲线和时长全靠猜。动效只要换实现就一定偏，原样保留 CSS。
- **rem 基准或视口条件变化** → 原型按 1440px 写死，容器一变就塌。检查根字号与容器宽度约束。
- **z-index / portal 语义不同** → 框架的 Modal、Select 走 portal，与原型绝对定位不是一套逻辑，层级要单独核对。

## 反模式

- 让 AI 一次性把整个原型翻成框架代码。偏差会铺满全站且难以定位。
- 用"保持视觉一致"这类形容词约束。AI 会自行解释。必须写成可判定的禁令。
- 只靠提示词约束。提示词无状态，新会话即遗忘，必须配合仓库指令与截图验证。
- 把 mock 数据留在组件里"以后再抽"。抽的时候要动所有组件，成本远高于一开始就收口。

## 与其他方案的关系

如果产品技术栈尚可重选，**本 skill 只是在"两套代码"前提下的最优解**。若能直接选原型成本接近 HTML 且生产不需翻译的栈（Astro、SvelteKit），翻译环节根本不存在，则不需要本 skill。这一点在推荐前应主动告知用户。
