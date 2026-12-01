# Svelte / SvelteKit 搬运规则

先读 `framework-agnostic.md`。Svelte 是 HTML 超集，**搬运损耗最小的栈**，但要防止 AI 过度发挥。

## 模板转换

Svelte 模板就是 HTML，`class`、`for`、内联 `style` 字符串**全部保持原样**。这是唯一几乎零转换的框架。

原型 `<style>` 块直接搬入 Svelte 组件的 `<style>` 块 —— Svelte 的 scoped 机制与 Vue 类似，但默认不添加属性选择器到后代，行为更接近预期。仍需注意选择器语义。

## 强制禁止

- 不要引入 Skeleton / Flowbite-Svelte / shadcn-svelte 组件替换
- 不要把静态结构改成 `{#each}` 循环（只有数据驱动时才可以）
- 不要引入 `svelte/motion`、`svelte/transition` 替换原有 CSS 动效。**除非原型动效无法用 CSS 表达**，此时需在报告中说明。
- 不要用 `$:` 响应式声明重构原型的内联逻辑
- Svelte 5 项目中不要混用 runes 与 stores 两套写法，按项目现有风格

## 数据接入

```svelte
<script lang="ts">
  import { api } from '$lib/api/client';
  let { userId } = $props();           // Svelte 5
  // 或 export let userId;             // Svelte 4
</script>
```

禁止内联假数据对象。

## 动效

原型 CSS 原样保留。Svelte 内置 transition 很方便，但**便利不是理由** —— 换实现就会偏。

## 验收清单

- [ ] 无组件库组件替换
- [ ] 静态结构未被改成 `{#each}`
- [ ] 动效仍为 CSS 或已说明为何不能
- [ ] `class` 值与原型逐字符一致
