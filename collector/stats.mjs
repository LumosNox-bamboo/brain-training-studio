import {existsSync, statSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import protocol from '../docs/study-form.js';

const {STUDY_FORM, STUDY_AGES, STUDY_DEVICES} = protocol;
const TASK_NAMES = {wall: '魔方墙找茬', flash: '一秒快门', slide: '六边速滑', gcd: '公约数列', fold: '缤纷叠影'};
const MIN_PERCENTILES = 50;
const quantile = (sorted, p) => {
  const index = (sorted.length - 1) * p;
  const left = Math.floor(index);
  return sorted[left] + (sorted[Math.ceil(index)] - sorted[left]) * (index - left);
};
const sortedNumbers = values => values.sort((a, b) => a - b);
const percent = value => (100 * value).toLocaleString('zh-CN', {maximumFractionDigits: 1}) + '%';
const seconds = ms => (ms / 1000).toFixed(1) + ' 秒';
const moves = value => value.toLocaleString('zh-CN', {maximumFractionDigits: 1});

function metricCell(values, format, label) {
  if (!values.length) return '<td>— <small>0 份有效</small></td>';
  const sorted = sortedNumbers(values);
  const median = '中位数 ' + format(quantile(sorted, .5));
  const tail = sorted.length >= MIN_PERCENTILES
    ? '<small>P25 / P50 / P75<br>' + [.25, .5, .75].map(p => format(quantile(sorted, p))).join(' / ') + '</small>'
    : '<small>百分位还差 ' + (MIN_PERCENTILES - sorted.length) + ' 份</small>';
  return `<td><strong>${label || median}</strong><small>${sorted.length} 份有效</small>${tail}</td>`;
}

function statsRow(task, records) {
  const rates = [], times = [], steps = [];
  const hasSteps = task === 'slide' || task === 'gcd';
  let skips = 0;
  for (const record of records) {
    const items = record.rounds.filter(row => row.task === task);
    const correct = items.filter(row => row.correct);
    rates.push(correct.length / STUDY_FORM.perTask);
    skips += items.filter(row => row.skipped).length;
    const durations = correct.map(row => row.ms).filter(ms => Number.isFinite(ms) && ms > 0);
    if (durations.length) times.push(quantile(sortedNumbers(durations), .5));
    if (hasSteps) {
      const counts = correct.map(row => row.moves).filter(count => Number.isFinite(count) && count > 0);
      if (counts.length) steps.push(quantile(sortedNumbers(counts), .5));
    }
  }
  const rate = rates.length ? percent(rates.reduce((sum, value) => sum + value, 0) / rates.length) : '';
  return `<tr><th scope="row">${TASK_NAMES[task]}</th>${metricCell(rates, percent, rate)}
    <td>${skips} 道</td>${metricCell(times, seconds)}${hasSteps ? metricCell(steps, moves) : '<td>—</td>'}</tr>`;
}

export function renderStats(db, onlineFile, query) {
  const hasOnline = existsSync(onlineFile);
  const online = query.get('source') === 'online' || (hasOnline && !query.has('source'));
  const source = online ? 'online' : 'local';
  const age = STUDY_AGES.find(value => value === query.get('age')) || 'all';
  const device = Object.keys(STUDY_DEVICES).find(value => value === query.get('device')) || 'all';
  let rows = [];
  if (!online || hasOnline) {
    const conn = online ? new DatabaseSync(fileURLToPath(onlineFile), {readOnly: true}) : db;
    try {
      rows = conn.prepare('SELECT age_band, device, rounds_json FROM submissions WHERE form = ?').all(STUDY_FORM.code);
    } finally {
      if (online) conn.close();
    }
  }
  const byDevice = rows.filter(row => device === 'all' || row.device === device);
  const records = byDevice.filter(row => age === 'all' || row.age_band === age)
    .map(row => ({rounds: JSON.parse(row.rounds_json)}));
  const ageLink = value => '?' + new URLSearchParams({source, device, age: value});
  const option = (value, label, current) => `<option value="${value}"${value === current ? ' selected' : ''}>${label}</option>`;
  const snapshot = hasOnline && online ? ' · 快照更新于 ' + statSync(onlineFile).mtime.toLocaleString('zh-CN') : '';
  return `<!doctype html><html lang="zh-Hans"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>分龄统计 · 脑力练习场</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/stats.css"></head>
    <body><main class="interior stats-page"><a href="/?study=${STUDY_FORM.code}">返回本机固定卷</a>
    <h1>分龄统计</h1><p class="lede">固定卷 ${STUDY_FORM.code} · 此页仅限本机访问${snapshot}</p>
    <form class="study-fields" method="get">
      <label>数据来源<select name="source">${option('local', '本机答卷', source)}${option('online', '线上答卷快照', source)}</select></label>
      <label>年龄段<select name="age">${option('all', '全部', age)}${STUDY_AGES.map(value => option(value, value + ' 岁', age)).join('')}</select></label>
      <label>设备<select name="device">${option('all', '全部', device)}${Object.entries(STUDY_DEVICES).map(([key, label]) => option(key, label, device)).join('')}</select></label>
      <button class="primary">筛选</button>
    </form>
    ${online && !hasOnline ? '<p class="empty">尚未导入线上答卷。同步后重新加载此页。</p>' : ''}
    <section class="records-head"><h2>各年龄段答卷数</h2>
      <ul class="stats-ages"><li><a href="${ageLink('all')}">全部</a><strong>${byDevice.length} 份</strong></li>
      ${STUDY_AGES.map(value => `<li><a href="${ageLink(value)}">${value} 岁</a><strong>${byDevice.filter(row => row.age_band === value).length} 份</strong></li>`).join('')}</ul>
    </section>
    <section class="records-head"><h2>五项成绩 · ${age === 'all' ? '全部年龄段' : age + ' 岁'} · ${records.length} 份</h2>
      <div class="stats-scroll"><table><thead><tr><th scope="col">项目</th><th scope="col">正确率</th><th scope="col">跳过</th><th scope="col">全对题用时</th><th scope="col">全对题步数</th></tr></thead>
      <tbody>${Object.keys(TASK_NAMES).map(task => statsRow(task, records)).join('')}</tbody></table></div>
      <p class="lede">正确率以固定题数为分母，跳过计入分母。用时和步数先算每份答卷的全对题中位数，再按人汇总。步数仅适用于六边速滑和公约数列。当前筛选下，每个指标达到 ${MIN_PERCENTILES} 份有效答卷时显示 P25、P50 和 P75。百分位描述这批参与者的成绩分布。</p>
    </section></main></body></html>`;
}
