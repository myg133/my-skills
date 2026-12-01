# React / Next.js 搬运规则

先读 `framework-agnostic.md` 的通用规则，本文只写 React 特有部分。

## 模板转换

- `class` → `className`
- `for` → `htmlFor`
- 内联 `style="padding: 13px"` → `style={{ padding: '13px' }}`，**值保持字符串原样**，不要转数字
- `<!-- -->` → `{/* */}`
- 自闭合：`<img>` → `<img />`，`<input>` → `<input />`

## 强制禁止

- **不要引入 shadcn/ui、Radix、MUI、Antd 等任何组件库组件替换原型元素。** 即便 `<Button>` 已存在于项目里。
- 不要用 `cn()` / `clsx()` / `tailwind-merge` 包裹原型类名。类名直接内联字符串。`tailwind-merge` 会合并冲突类，直接造成视觉偏差。
- 不要给组件加 `React.memo`、`useMemo`、`useCallback`。本次只搬运，不做性能优化。
- 不要把原型里的多个元素拆成多个子组件文件。
- 不要加 `'use client'` 之外的任何指令，也不要改数据获取策略。

## Server / Client 边界（Next.js）

- 原型组件含事件处理器、`useState`、浏览器 API → 需要 `'use client'`
- 纯展示 → 保持 server component，数据由父级传入
- **判断依据是原型行为，不是为了"优化"**。拿不准就问，不要默认全加 `'use client'`。

## 数据接入

```tsx
// 正确
import { api } from '@/lib/api/client';
const { data, loading, error } = useUser(userId);

// 禁止
const [user, setUser] = useState(mockUser);          // 内联假数据
useEffect(() => { fetch('/api/user/1') }, []);        // 字面量 URL
```

具体适配层结构见 `data-layer.md`。

## 动效

- 原型 CSS `transition` / `@keyframes` 原样保留在 className 或 `<style>` 里
- **不要换成 framer-motion / react-spring。** 缓动曲线与时长无法对齐，这是动效偏差几乎唯一的来源。
- 若 `<style>` 内含 `@keyframes`，用全局 CSS 文件承载，或用 CSS Modules，不要改动画定义。

## 常见偏差定位

- **布局塌陷**：检查是否误加了 `flex`/`grid` 包裹层，或误删了原型的占位 `div`
- **间距差 1-2px**：查任意值是否被规范化
- **按钮变高**：Radix/shadcn 的 Button 有默认 `h-9`，原型可能是 `h-[38px]`
- **文字换行位置不同**：字体未加载或 `font-feature-settings` 缺失

## 验收清单

- [ ] 无组件库组件替换
- [ ] 无 `cn()` / `clsx()`
- [ ] 无 `useMemo`/`useCallback`/`memo`
- [ ] `className` 与原型 `class` 逐字符一致（可用 `scripts/token-scan.mjs --classes` 比对）
- [ ] 未新增子组件文件
- [ ] 动效仍为 CSS
