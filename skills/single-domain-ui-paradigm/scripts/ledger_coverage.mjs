#!/usr/bin/env node
/**
 * 底账覆盖率自检
 *
 * 回答一个问题：功能底账里的每一条能力，在实现里都找得到落点吗？
 *
 * 用法：
 *   node ledger_coverage.mjs --ledger <ledger.json|ledger.md> --manifest <manifest.json> [--json] [--quiet]
 *
 * 退出码：
 *   0  全部覆盖
 *   1  有缺失（落点未实现 / 落点不可达 / 底账条目字段缺失）
 *   2  参数或文件错误
 *
 * 约定（见 assets/ledger-template.md）：
 *   落点写法 page:<key> / drawer:<kind> / action:<name> / external:<url>
 *   省略前缀时按 "page" 推断；前缀无法识别时按裸 key 推断（先查 pages 再查 drawers）
 */

import fs from 'node:fs';
import path from 'node:path';

const KINDS = ['page', 'drawer', 'action', 'external'];

/* ---------------- 读取 ---------------- */

export function loadJson(file) {
  const raw = fs.readFileSync(file, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`${file} 不是合法 JSON：${err.message}`);
  }
}

/** 解析 markdown 里的底账表：定位表头行，容忍列名变体。 */
export function parseMarkdownLedger(text, file = '') {
  const lines = text.split(/\r?\n/);
  const rows = [];
  let header = null;
  for (const line of lines) {
    const t = line.trim();
    if (!t.startsWith('|')) {
      if (header && rows.length) break; // 表格结束
      continue;
    }
    const cells = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
    if (!header) {
      // 分隔行（|---|---|）跳过
      if (cells.every(c => /^:?-{2,}:?$/.test(c))) continue;
      header = cells;
      continue;
    }
    if (cells.every(c => /^:?-{2,}:?$/.test(c))) continue;
    const o = {};
    header.forEach((h, i) => { o[h] = cells[i] ?? ''; });
    rows.push(o);
  }
  if (!header) throw new Error(`${file} 里没找到底账表格`);

  const pick = (row, keys) => {
    for (const k of keys) {
      for (const h of Object.keys(row)) {
        if (h.includes(k)) return row[h];
      }
    }
    return '';
  };

  return {
    items: rows.map((r, i) => ({
      id: pick(r, ['编号', '序号', '#', 'id']) || String(i + 1),
      name: pick(r, ['能力', '功能', '名称']),
      domain: pick(r, ['归属', '域', '空间']),
      landing: pick(r, ['落点', '位置', '页面', '入口']),
      constraint: pick(r, ['约束', '注意', '要点', '备注']),
      source: pick(r, ['出处', '来源', '证据', '文件', '路径', 'source']),
    })),
  };
}

export function loadLedger(file) {
  const raw = fs.readFileSync(file, 'utf8');
  if (/\.mdx?$/i.test(file) || raw.trimStart().startsWith('|')) {
    return parseMarkdownLedger(raw, file);
  }
  const json = JSON.parse(raw);
  const items = Array.isArray(json) ? json : json.items;
  if (!Array.isArray(items)) throw new Error(`${file} 里没有 items 数组`);
  return { target: json.target, items };
}

export function loadManifest(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const m = JSON.parse(raw);
  return {
    pages: m.pages || [],
    reachable: m.reachable || [],
    drawers: m.drawers || [],
    actions: m.actions || [],
  };
}

/* ---------------- 判定 ---------------- */

export function parseLanding(landing) {
  const s = String(landing || '').trim();
  if (!s) return { kind: null, key: '' };
  const i = s.indexOf(':');
  if (i > 0) {
    const kind = s.slice(0, i);
    if (KINDS.includes(kind)) return { kind, key: s.slice(i + 1) };
  }
  return { kind: null, key: s };
}

export function checkCoverage(ledger, manifest) {
  const pages = new Set(manifest.pages || []);
  const reachable = new Set(manifest.reachable || []);
  const drawers = new Set(manifest.drawers || []);
  const actions = new Set(manifest.actions || []);

  const problems = [];
  const items = ledger.items || [];

  for (const item of items) {
    const id = item.id ?? '?';
    const name = item.name || '(未命名能力)';
    const landing = item.landing || '';

    if (!item.name) problems.push({ id, name, landing, issue: '底账条目缺「能力」' });
    if (!item.domain) problems.push({ id, name, landing, issue: '底账条目缺「归属域」' });
    if (!item.constraint) problems.push({ id, name, landing, issue: '底账条目缺「约束」（最容易错的地方没写下来）' });
    if (!item.source) problems.push({ id, name, landing, issue: '底账条目缺「出处」（写不出出处说明这条是猜的）' });
    if (!landing) { problems.push({ id, name, landing, issue: '底账条目缺「落点」' }); continue; }

    const { kind, key } = parseLanding(landing);

    if (kind === 'external') continue; // 明确落在本系统之外

    let effective = kind;
    if (!effective) {
      if (pages.has(key)) effective = 'page';
      else if (drawers.has(key)) effective = 'drawer';
      else if (actions.has(key)) effective = 'action';
      else { problems.push({ id, name, landing, issue: '落点未实现（既不是已知页面，也不是已知抽屉）' }); continue; }
    }

    if (effective === 'page') {
      if (!pages.has(key)) { problems.push({ id, name, landing, issue: `页面 ${key} 未实现` }); continue; }
      if (!reachable.has(key)) problems.push({ id, name, landing, issue: `页面 ${key} 实现了，但没有入口（不可达）` });
    } else if (effective === 'drawer') {
      if (!drawers.has(key)) problems.push({ id, name, landing, issue: `抽屉 ${key} 未实现` });
    } else if (effective === 'action') {
      if (!actions.has(key)) problems.push({ id, name, landing, issue: `动作 ${key} 未实现` });
    }
  }

  const ok = items.length - new Set(problems.map(p => p.id)).size;
  return { target: ledger.target || '', total: items.length, ok, problems };
}

/* ---------------- 输出 ---------------- */

export function formatReport(r) {
  const lines = [];
  const pct = r.total ? ((r.ok / r.total) * 100).toFixed(1) : '0.0';
  lines.push(`底账覆盖：${r.ok} / ${r.total}（${pct}%）${r.target ? '  目标：' + r.target : ''}`);
  if (!r.problems.length) {
    lines.push('✓ 没有缺失：每条能力都有归属、约束与可达落点。');
    lines.push('  别忘了做反向测试：删掉一个落点再跑一次，覆盖率必须掉。');
    return lines.join('\n');
  }
  lines.push(`✗ ${r.problems.length} 处问题：`);
  for (const p of r.problems) {
    lines.push(`  #${p.id} ${p.name}  →  ${p.landing || '(无落点)'}  —  ${p.issue}`);
  }
  lines.push('');
  lines.push('  每一处都是「被删掉或没做完的能力」，或「一条没有出处的猜测」。补齐后再跑一次。');
  return lines.join('\n');
}

/* ---------------- CLI ---------------- */

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.ledger || !args.manifest) {
    console.error('用法：node ledger_coverage.mjs --ledger <ledger.json|ledger.md> --manifest <manifest.json> [--json]');
    process.exit(2);
  }
  try {
    const ledger = loadLedger(path.resolve(String(args.ledger)));
    const manifest = loadManifest(path.resolve(String(args.manifest)));
    const result = checkCoverage(ledger, manifest);
    if (args.json) console.log(JSON.stringify(result, null, 2));
    else if (!args.quiet) console.log(formatReport(result));
    process.exit(result.problems.length ? 1 : 0);
  } catch (err) {
    console.error('错误：' + err.message);
    process.exit(2);
  }
}

if (process.argv[1] && process.argv[1].endsWith('ledger_coverage.mjs')) {
  main();
}
