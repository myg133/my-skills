#!/usr/bin/env node
/**
 * 自检脚本的自检：验证 ledger_coverage 真的能抓出问题，而不是永远报「通过」。
 *
 * 用法：node selftest.mjs
 * 退出码：0 全部断言通过；1 有断言失败
 *
 * 做的是**反向测试**：构造一份故意有缺口的底账 + 实现清单，断言检查器逐条报出来。
 */

import { checkCoverage, parseLanding, formatReport } from './ledger_coverage.mjs';

const ledger = {
  target: '自检夹具',
  items: [
    { id: 1, name: '任务列表', domain: '业务面', landing: 'page:tasks', constraint: '筛选条件要能回填', source: 'app/tasks/page.tsx:1' },
    { id: 2, name: '任务详情', domain: '业务面', landing: 'page:task', constraint: '右侧对象栏固定五块', source: 'app/task/page.tsx:1' },
    { id: 3, name: '改可见范围', domain: '业务面', landing: 'drawer:visibility', constraint: '只有对象所有者能改', source: 'docs/rules.md#可见范围' },
    { id: 4, name: '成员邀请', domain: '管理面', landing: 'page:members', constraint: '最后一名 owner 不可降级', source: 'app/members/page.tsx:1' },
    { id: 5, name: '未实现的能力', domain: '管理面', landing: 'page:ledger', constraint: '这一条故意缺实现', source: 'app/ledger/page.tsx:1' },
    { id: 6, name: '没有入口的能力', domain: '业务面', landing: 'page:orphan', constraint: '页面存在但面板里没有', source: 'app/orphan/page.tsx:1' },
    { id: 7, name: '缺约束的能力', domain: '业务面', landing: 'page:tasks', constraint: '', source: 'app/tasks/page.tsx:9' },
    { id: 8, name: '外部能力', domain: '管理面', landing: 'external:https://example.invalid', constraint: '不在本系统内', source: 'https://example.invalid' },
    { id: 9, name: '没有出处的条目', domain: '业务面', landing: 'page:tasks', constraint: '这条没有出处', source: '' },
  ],
};

const manifest = {
  pages: ['tasks', 'task', 'members', 'orphan'],
  reachable: ['tasks', 'task', 'members'],   // orphan 故意不给入口
  drawers: ['visibility'],
  actions: [],
};

const failures = [];
function expect(cond, msg) { if (!cond) failures.push(msg); }

const r = checkCoverage(ledger, manifest);

expect(r.total === 9, `总条数应为 9，实际 ${r.total}`);
expect(r.problems.some(p => p.id === 5 && /未实现/.test(p.issue)), '应报出 #5 落点未实现');
expect(r.problems.some(p => p.id === 6 && /不可达/.test(p.issue)), '应报出 #6 落点不可达');
expect(r.problems.some(p => p.id === 7 && /约束/.test(p.issue)), '应报出 #7 缺约束');
expect(r.problems.some(p => p.id === 9 && /出处/.test(p.issue)), '应报出 #9 缺出处');
expect(!r.problems.some(p => p.id === 1), '第 1 条完整，不该报问题');
expect(!r.problems.some(p => p.id === 2), '第 2 条完整，不该报问题');
expect(!r.problems.some(p => p.id === 3), '第 3 条完整，不该报问题');
expect(!r.problems.some(p => p.id === 4), '第 4 条完整，不该报问题');
expect(!r.problems.some(p => p.id === 8), '第 8 条是外部能力，不该报问题');

// 解析规则
expect(parseLanding('page:tasks').kind === 'page', 'page: 前缀应解析为 page');
expect(parseLanding('drawer:visibility').kind === 'drawer', 'drawer: 前缀应解析为 drawer');
expect(parseLanding('tasks').kind === null, '裸 key 不应强行带前缀');
expect(parseLanding('').key === '', '空落点应解析为空');

// 覆盖率口径：条目按 id 去重计数
expect(r.ok === 9 - new Set(r.problems.map(p => p.id)).size, 'ok 应按去重后的条目数计');

// 报告文本可读
const rep = formatReport(r);
expect(/底账覆盖/.test(rep), '报告应含覆盖率标题');
expect(/未实现/.test(rep), '报告应列出问题');

if (failures.length) {
  console.error('自检失败：');
  failures.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`✓ 自检通过：9 条夹具中正确报出 ${r.problems.length} 处问题（未实现 1 / 不可达 1 / 缺约束 1 / 缺出处 1），完整条目与外部能力不误报。`);
