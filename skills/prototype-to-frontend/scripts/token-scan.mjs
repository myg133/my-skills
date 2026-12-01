#!/usr/bin/env node
/**
 * prototype-to-frontend / token-scan
 *
 * 两个用途：
 *   1) 扫描原型，把硬编码值归拢成 token 建议（默认模式）
 *   2) 比对原型与落地代码的 class 序列，验证搬运保真（--classes）
 *
 * 零依赖，Node 18+。
 *
 * 用法：
 *   node scripts/token-scan.mjs proto/                 # 扫描整个目录
 *   node scripts/token-scan.mjs proto/index.html       # 扫描单文件
 *   node scripts/token-scan.mjs proto/ --out tokens.css
 *   node scripts/token-scan.mjs --classes proto/card.html src/components/UserCard.tsx
 *   node scripts/token-scan.mjs proto/ --min 3         # 只有出现 3 次以上才建议提 token
 */

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, basename } from 'node:path';

const args = process.argv.slice(2);

function flag(name, fallback = null) {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = args[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

// ---------------------------------------------------------------- 提取

/** 从 HTML 源码取所有 class 属性值（文档顺序） */
function extractHtmlClasses(src) {
  const out = [];
  const re = /\bclass\s*=\s*"([^"]*)"|class\s*=\s*'([^']*)'/g;
  let m;
  while ((m = re.exec(src))) out.push(m[1] ?? m[2] ?? '');
  return out;
}

/** 从落地代码取 className / class 的字面量值（文档顺序） */
function extractCodeClasses(src) {
  const out = [];
  const patterns = [
    /className\s*=\s*"([^"]*)"/g,
    /className\s*=\s*'([^']*)'/g,
    /\bclass\s*=\s*"([^"]*)"\s*(?:\/?>|\s)/g, // vue/svelte 模板
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(src))) out.push(m[1]);
  }
  return out;
}

/** 拆成 Tailwind token 列表 */
function splitClasses(value) {
  return value.split(/\s+/).filter(Boolean);
}

// Tailwind 任意值：prefix-[value]
const ARBITRARY = /^(-?[a-zA-Z0-9:_\/-]+)-\[([^\]]+)\]$/;

const PREFIX_CATEGORY = [
  [/^(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y|w|h|min-w|min-h|max-w|max-h|inset|top|left|right|bottom|size)$/, 'space'],
  [/^rounded(-[a-z]+)?$/, 'radius'],
  [/^text$/, 'text'],
  [/^bg$/, 'bg'],
  [/^border(-[trblxy])?$/, 'border'],
  [/^leading$/, 'leading'],
  [/^tracking$/, 'tracking'],
  [/^shadow$/, 'shadow'],
  [/^z$/, 'z'],
  [/^opacity$/, 'opacity'],
  [/^font$/, 'font'],
];

function categoryOf(prefix) {
  for (const [re, cat] of PREFIX_CATEGORY) if (re.test(prefix)) return cat;
  return 'misc';
}

/**
 * 剥掉变体前缀：hover:bg-[#333] → bg
 * 不剥的话 hover:bg 既匹配不到 bg 颜色分类，也匹配不到任何属性族。
 */
function basePrefix(prefix) {
  const parts = prefix.split(':');
  return parts[parts.length - 1];
}

/** 值是否为颜色 */
function isColorValue(v) {
  const s = String(v).trim().toLowerCase();
  if (/^#[0-9a-f]{3,8}$/.test(s)) return true;
  if (/^(rgb|hsl)a?\(/.test(s)) return true;
  if (/^(oklch|lab|lch|color)\(/.test(s)) return true;
  return false;
}

/**
 * 归一化的 token 类别。
 * 关键：颜色按用途（fg/bg/border）归类，非颜色按属性族归类。
 * 这样 p-[13px] / gap-[13px] / mt-[13px] / px-[13px] 会归到同一个
 * space:13px，而不是四条互不相干的记录。
 */
function kindOf(prefix, value) {
  const base = basePrefix(prefix);
  if (isColorValue(value)) {
    if (base.startsWith('bg')) return 'bg';
    if (base.startsWith('border')) return 'border';
    if (base.startsWith('shadow')) return 'shadow';
    return 'fg';
  }
  return categoryOf(base);
}

/** 值 → token 名后缀：13px → 13, 1.5rem → 1_5rem */
function slugifyValue(v) {
  return String(v)
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .replace(/\./g, '_')
    .toLowerCase();
}

const NAMED_COLORS = {
  fg: /^text-/, bg: /^bg-/, border: /^border-/,
};

/** 由 kind 与值生成 token 名 */
function tokenName(kind, value) {
  const slug = slugifyValue(value);
  return `--${kind}-${slug}`;
}

// ---------------------------------------------------------------- 扫描

function walk(target) {
  const files = [];
  const visit = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const e of readdirSync(p)) {
        if (e === 'node_modules' || e.startsWith('.')) continue;
        visit(join(p, e));
      }
    } else if (['.html', '.htm'].includes(extname(p).toLowerCase())) {
      files.push(p);
    }
  };
  if (existsSync(target)) visit(target);
  return files;
}

function scan(target) {
  const files = walk(target);
  if (files.length === 0) {
    console.error(`未找到 HTML 文件：${target}`);
    process.exit(1);
  }

  /** key: 完整 token 原文；value: { count, prefix, value, category, files:Set } */
  const stats = new Map();
  const colors = new Map();
  let elementCount = 0;

  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const cls of extractHtmlClasses(src)) {
      elementCount++;
      for (const tok of splitClasses(cls)) {
        // Tailwind 任意值
        const m = tok.match(ARBITRARY);
        if (m) {
          const [, prefix, value] = m;
          const rec = stats.get(tok) ?? {
            count: 0, prefix, value,
          };
          rec.count++;
          stats.set(tok, rec);
        }
        // 裸 hex 颜色（不规范但常见于原型）
        const hexes = tok.match(/#[0-9a-fA-F]{3,8}\b/g);
        if (hexes) {
          for (const h of hexes) colors.set(h, (colors.get(h) ?? 0) + 1);
        }
      }
    }
    // 内联 style 里的硬编码
    const styleRe = /\bstyle\s*=\s*"([^"]*)"/g;
    let sm;
    while ((sm = styleRe.exec(src))) {
      for (const decl of sm[1].split(';')) {
        const [prop, val] = decl.split(':').map(s => s?.trim());
        if (!prop || !val) continue;
        if (/color|background/.test(prop)) {
          const h = val.match(/#[0-9a-fA-F]{3,8}/);
          if (h) colors.set(h[0], (colors.get(h[0]) ?? 0) + 1);
        }
      }
    }
  }

  return { files, elementCount, stats, colors };
}

// ---------------------------------------------------------------- 默认模式输出

function reportDefault(target) {
  const min = Number(flag('min', 2));
  const { files, elementCount, stats, colors } = scan(target);

  // 先按 (kind, value) 归并 —— 同值的不同前缀必须合并后再判断频次，
  // 否则 13px 分散在 p/gap/mt/px 里会被误判为"都是一次性"
  const merged = new Map();
  for (const [tok, r] of stats) {
    const kind = kindOf(r.prefix, r.value);
    const key = `${kind}:${r.value}`;
    const g = merged.get(key) ?? { kind, value: r.value, toks: [], count: 0 };
    g.toks.push(tok);
    g.count += r.count;
    merged.set(key, g);
  }

  const all = [...merged.values()].sort((a, b) => b.count - a.count);
  const frequent = all.filter(g => g.count >= min);
  const once = all.filter(g => g.count < min);

  const lines = [];
  lines.push(`# token 扫描报告`);
  lines.push('');
  lines.push(`扫描文件：${files.length} 个，元素 ${elementCount} 个，任意值 ${stats.size} 个，归并为 ${all.length} 组。`);
  lines.push('');

  lines.push(`## 出现 ≥ ${min} 次 —— 建议提取为 token`);
  lines.push('');
  if (frequent.length === 0) {
    lines.push('（无。所有任意值都是一次性的，保留原样是正确的。）');
  } else {
    for (const g of frequent) {
      const name = tokenName(g.kind, g.value);
      lines.push(`- \`${name}: ${g.value}\`  ← ${g.toks.map(t => `\`${t}\``).join(' ')}（${g.count} 次）`);
    }
  }
  lines.push('');

  lines.push(`## 出现 < ${min} 次 —— 保留任意值，不要提取`);
  lines.push('');
  if (once.length === 0) lines.push('（无）');
  else for (const g of once) lines.push(`- \`${g.toks.join('\` \`')}\`（${g.count} 次）`);
  lines.push('');

  if (colors.size > 0) {
    lines.push('## 硬编码颜色');
    lines.push('');
    for (const [hex, n] of [...colors.entries()].sort((a, b) => b[1] - a[1])) {
      lines.push(`- \`${hex}\`（${n} 次）${n >= min ? '  ← 建议提 token' : ''}`);
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('');
  lines.push('**下一步**：审核上面的建议，删掉语义不清或一次性的项，把保留项放进项目已有的 token 位置');
  lines.push('（Tailwind theme / CSS 变量 / design-tokens 文件）。原型与落地代码必须引用同一份。');

  const text = lines.join('\n');

  const out = flag('out');
  if (typeof out === 'string') {
    let css = `/* 由 prototype-to-frontend / token-scan 生成\n   审核后删掉不需要的项 */\n:root {\n`;
    for (const line of lines) {
      const m = line.match(/^- `(--[^:]+): ([^`]+)`/);
      if (m) css += `  ${m[1]}: ${m[2]};\n`;
    }
    css += '}\n';
    writeFileSync(out, css, 'utf8');
    console.log(text);
    console.log(`\n已写入：${out}`);
  } else {
    console.log(text);
  }
}

// ---------------------------------------------------------------- --classes 模式

/** 把 class 列表压成多重集：出现次数敏感的计数表 */
function toMultiset(classLists) {
  const m = new Map();
  for (const list of classLists) {
    for (const t of list) m.set(t, (m.get(t) ?? 0) + 1);
  }
  return m;
}

/** 多重集差集：在 a 中但 b 中没有（或次数更少）的 token，含差值 */
function multisetDiff(a, b) {
  const out = [];
  for (const [tok, n] of a) {
    const have = b.get(tok) ?? 0;
    if (n > have) out.push({ tok, missing: n - have });
  }
  return out;
}

function reportClasses(protoPath, codePath) {
  if (!protoPath || !codePath) {
    console.error('用法：node scripts/token-scan.mjs --classes <原型.html> <落地代码文件> [--ignore p-10,bg-white]');
    process.exit(1);
  }
  if (!existsSync(protoPath) || !existsSync(codePath)) {
    console.error('文件不存在。');
    process.exit(1);
  }

  // 页面级装饰类（body/html 的 padding、背景等）不属于组件，
  // 默认允许出现差异，可用 --ignore 追加
  const ignored = new Set(
    String(flag('ignore', '') || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
  );

  const protoAll = extractHtmlClasses(readFileSync(protoPath, 'utf8')).map(splitClasses);
  const codeAll = extractCodeClasses(readFileSync(codePath, 'utf8')).map(splitClasses);

  // 按多重集比对，而不是按位置。
  // 位置比对在以下合法场景会全盘误判：body 包裹层、方案中组件被解构、
  // 行内注释与换行导致截取偏移。多重集只看“出现了哪些值、各多少次”，
  // 不关心顺序 —— 顺序不影响渲染。
  const proto = toMultiset(protoAll);
  const code = toMultiset(codeAll);
  for (const t of ignored) {
    proto.delete(t);
    code.delete(t);
  }

  console.log(`# class 保真比对`);
  console.log('');
  console.log(`原型：${basename(protoPath)}  元素 ${protoAll.length} 个，去重 token ${proto.size} 个`);
  console.log(`落地：${basename(codePath)}  元素 ${codeAll.length} 个，去重 token ${code.size} 个`);
  if (ignored.size) console.log(`已忽略：${[...ignored].map(t => `\`${t}\``).join(' ')}`);
  console.log('');
  console.log('（按多重集比对，不按位置。顺序差异不影响渲染，不报告。）');
  console.log('');

  const lost = multisetDiff(proto, code);   // 原型有、落地没有/更少 → 偏差
  const added = multisetDiff(code, proto);  // 落地有、原型没有 → 新增

  if (lost.length === 0 && added.length === 0) {
    console.log('✓ class 完全一致。');
    console.log('');
    console.log('  注意：本检查只看静态字面量。条件类名、变量拼接、模板字符串不在覆盖范围内，');
    console.log('  仍需截图 diff 兜底。');
    return;
  }

  if (lost.length) {
    console.log(`✗ 原型有但落地缺失或被改（${lost.length} 个）`);
    for (const { tok, missing } of lost) {
      const arbitrary = /\[.+\]/.test(tok) ? '  ← 任意值，被改即违规' : '';
      console.log(`  - \`${tok}\`${missing > 1 ? ` ×${missing}` : ''}${arbitrary}`);
    }
    console.log('');
  }

  if (added.length) {
    console.log(`✗ 落地新增了原型没有的 class（${added.length} 个）`);
    for (const { tok, missing } of added) {
      console.log(`  - \`${tok}\`${missing > 1 ? ` ×${missing}` : ''}`);
    }
    console.log('');
  }

  const lostArbitrary = lost.filter(l => /\[.+\]/.test(l.tok));
  if (lostArbitrary.length) {
    console.log(`⚑ 其中 ${lostArbitrary.length} 个是任意值。这是最高频的偏差来源，`);
    console.log('  通常是 AI 做了“规范化”（如 p-[13px] → p-3）。必须改回原值。');
    console.log('');
  }

  console.log('若差异来自合法的结构解构（body 包裹层、已单独验收的子组件），');
  console.log('用 --ignore 排除，不要为了让检查通过而修改 class。');
  process.exitCode = 2;
}

// ---------------------------------------------------------------- 入口

if (flag('classes') !== null) {
  const idx = args.indexOf('--classes');
  reportClasses(args[idx + 1], args[idx + 2]);
} else if (args.length === 0 || args[0].startsWith('--')) {
  console.error('用法：');
  console.error('  node scripts/token-scan.mjs <原型文件或目录> [--out tokens.css] [--min 2]');
  console.error('  node scripts/token-scan.mjs --classes <原型.html> <落地代码>');
  process.exit(1);
} else if (!existsSync(args[0])) {
  console.error(`路径不存在：${args[0]}`);
  process.exit(1);
} else {
  reportDefault(args[0]);
}
