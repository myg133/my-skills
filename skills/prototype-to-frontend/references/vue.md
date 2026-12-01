# Vue 3 搬运规则

先读 `framework-agnostic.md`，本文只写 Vue 特有部分。

## 模板转换

- `class` 保持 `class`（Vue 模板不区分，无需改）
- 内联 `style="padding: 13px"` 保持字符串形式，或 `:style="{ padding: '13px' }"`，**值不变**
- `<!-- -->` 保持原样（Vue 模板支持 HTML 注释）
- 自闭合标签：Vue 模板允许 `<img>`，也可 `<img />`，与原型的差异不影响渲染，保持原型写法即可

## SFC 结构

```vue
<template>
  <!-- 原型结构逐字搬入 -->
</template>

<script setup lang="ts">
// 只做：props 定义、数据接入、事件处理
</script>

<style scoped>
/* 仅当原型有 <style> 块时搬入，动画定义逐字保留 */
</style>
```

## 强制禁止

- 不要用 Element Plus / Naive UI / Vuetify / Ant Design Vue 组件替换
- 不要给 `<style scoped>` 里的选择器"优化"特异性，不要加 `:deep()` 除非原型本就有穿透需求
- 不要引入 `unocss` / `@vueuse/motion` 等替换原有 CSS
- 不要用 `v-for` 重构原型中的静态重复结构（只有数据驱动时才可以，见通用规则）
- 不要加 `defineOptions`、`inheritAttrs` 之类配置

## scoped 陷阱（Vue 特有高频偏差）

`<style scoped>` 会给选择器加 `[data-v-xxx]` 属性。若原型 CSS 依赖后代选择器（如 `.card .title`），scoped 后可能匹配失败或匹配范围变化，导致样式静默失效。

判断方法：搬入后若某些规则不生效，**先检查 scoped 是否改变了选择器语义**，不要通过加 `!important` 绕过。

原型若是纯 Tailwind，通常无 `<style>` 块，此问题不出现。

## 数据接入

```vue
<script setup lang="ts">
import { api } from '@/lib/api/client';
const { data, loading, error } = useUser(props.userId); // composable
</script>
```

禁止 `const user = ref(mockUser)` 这类内联假数据。

## 动效

- 原型的 CSS `transition` / `@keyframes` 逐字保留
- **不要换成 `<Transition>` / `<TransitionGroup>`**，除非原型本身就是列表增删动画且无法用 CSS 表达。默认不用。
- 不要引入 GSAP / anime.js / motion-v

## 验收清单

- [ ] 无组件库组件替换
- [ ] `<style scoped>` 未破坏原有选择器语义
- [ ] 无内联假数据
- [ ] 动效仍为 CSS
- [ ] `class` 属性值与原型逐字符一致
