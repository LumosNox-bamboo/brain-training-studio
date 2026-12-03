const STORE = 'brain-training-studio-v1';
const STUDY_URL = './?study=A1';
const localStudy = window.location?.origin === 'http://127.0.0.1:4173';
const onlineStudyEndpoint = 'https://brain-training-norms.medpath-ai-career.workers.dev/submit';
const STUDY_ENDPOINT = localStudy ? '/submit'
  : window.location?.origin === 'https://lumosnox-bamboo.github.io' ? onlineStudyEndpoint : '';
const studyPage = Boolean(window.location && typeof STUDY_FORM !== 'undefined' && new URLSearchParams(window.location.search).get('study') === STUDY_FORM.code);
const TEST_STORE = STORE + (studyPage ? '-study-' + STUDY_FORM.code + (STUDY_ENDPOINT ? '' : '-preview') : '-tests');
const TEST_SPEC = studyPage
  ? {version: STUDY_FORM.code, level: STUDY_FORM.level, perTask: STUDY_FORM.perTask}
  : {version: 1, level: 2, perTask: 5};
const testSize = spec => studyPage ? STUDY_FORM.items.length : TASKS.length * spec.perTask;
const assessmentMode = mode => mode === 'mock' || mode === 'test';
const $ = (selector, root = document) => root.querySelector(selector);
const app = $('#app');
const dialog = $('#dialog');
const keyFor = (task, level) => task + ':' + level;
const taskBy = key => TASKS.find(task => task.key === key);
const secondsText = seconds => {
  const whole = Math.max(0, Math.ceil(seconds));
  return Math.floor(whole / 60).toString().padStart(2, '0') + ':' + String(whole % 60).padStart(2, '0');
};
const minutesText = m => m >= 60 ? Math.floor(m / 60) + ' 小时' + (m % 60 ? ' ' + m % 60 + ' 分钟' : '') : m + ' 分钟';
const stamp = () => new Date().toISOString();
const coord = (i, cols) => String.fromCharCode(65 + i % cols) + (Math.floor(i / cols) + 1);
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const randomSeed = () => Math.floor(Math.random() * 2 ** 32);
const defaultGoals = () => Object.fromEntries(TASKS.map(task => [task.key, [...task.goals]]));
const goalField = (task, level) => 'goal-' + task + '-' + level;
const emptyData = () => ({
  settings: {goals: defaultGoals(), flashScale: 100, adaptive: true, review: DEFAULT_REVIEW},
  logged: {}, rounds: [], reports: [], drafts: {}, mock: null,
  reviewSeconds: 0, selected: 'wall', last: null,
});

let storeWorks = true;
let data;
try {
  const raw = localStorage.getItem(STORE);
  data = raw ? JSON.parse(raw) : emptyData();
  data.settings.goals ||= defaultGoals();
  delete data.settings.minutes;
} catch {
  storeWorks = false;
  data = emptyData();
}
let tests = {current: null, history: []};
try {
  const raw = localStorage.getItem(TEST_STORE);
  if (raw) tests = JSON.parse(raw);
} catch {
  storeWorks = false;
}
let view = studyPage ? 'study' : 'home';
let postingStudy = false;
if (studyPage) document.body.classList.add('study-page');
let active = null;
let roundPuzzle = null;
let roundRef = null;
let runningAt = 0;
let reviewAt = 0;
let flashTimer = 0;
let lastSaved = 0;
let filter = 'all';
let reviewLimit = 25;
let selectedTest = '';

function save(test = active?.mode === 'test') {
  try {
    localStorage.setItem(test ? TEST_STORE : STORE, JSON.stringify(test ? tests : data));
    storeWorks = true;
  } catch {
    storeWorks = false;
  }
}

const practiceTarget = (task, level) => data.settings.goals[task][level];
const reviewElapsed = () => Math.min(data.settings.review * 60, data.reviewSeconds + (reviewAt ? (Date.now() - reviewAt) / 1000 : 0));

function practiceAttempts(task, level) {
  return data.rounds.filter(r => r.task === task && r.level === level && r.mode === 'practice');
}

function practiceCount(task, level) {
  const submitted = practiceAttempts(task, level).filter(round => !round.skip);
  return new Set(submitted.map(round => round.seed)).size;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor(sorted.length / 2)] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2;
}

function stats(records) {
  const submitted = records.filter(round => !round.skip);
  const correct = submitted.filter(round => round.correct);
  const time = median(correct.map(round => round.seconds));
  return {
    total: submitted.length, correct: correct.length,
    rate: submitted.length ? Math.round(correct.length * 100 / submitted.length) + '%' : '—',
    median: time === null ? '—' : time.toFixed(1) + ' 秒',
  };
}

function suggested(task) {
  return LEVELS.findIndex((_, level) => practiceCount(task, level) < practiceTarget(task, level));
}

function nextPractice() {
  for (const {key} of TASKS) {
    const level = suggested(key);
    if (level !== -1) return {task: key, level};
  }
  return null;
}

function render() {
  document.querySelectorAll('nav [data-nav]').forEach(button => {
    const current = button.dataset.nav === (view === 'game' ? 'home' : view);
    if (current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  if (view === 'game') renderGame();
  if (view === 'home') renderHome();
  if (view === 'records') renderRecords();
  if (view === 'tests') renderTests();
  if (view === 'study') renderStudy();
  if (view === 'sources') renderSources();
}

function art() {
  const pattern = [0,0,0,1,1,0,0,0, 0,0,1,2,2,1,0,0, 0,1,2,3,2,2,1,0, 1,2,2,2,4,2,2,1,
    1,2,4,2,2,2,2,1, 0,1,2,2,3,2,1,0, 0,0,1,2,2,1,0,0, 0,0,0,1,1,0,0,0];
  return '<div class="hero-art" aria-hidden="true"><div class="art-board">'
    + pattern.map((color, i) => '<i class="art-' + color + (i === 28 ? ' art-focus' : '') + '"></i>').join('')
    + '</div></div>';
}

function renderHome() {
  const selected = taskBy(data.selected);
  const last = data.last;
  const resume = last && data.drafts[keyFor(last.task, last.level)]
    && practiceCount(last.task, last.level) < practiceTarget(last.task, last.level);
  const focus = resume ? last : nextPractice();
  const tracks = TASKS.map(({key}) => {
    const stages = LEVELS.map((_, level) => ({count: practiceCount(key, level), goal: practiceTarget(key, level)}));
    const done = stages.reduce((total, {count, goal}) => total + Math.min(count, goal), 0);
    const target = stages.reduce((total, {goal}) => total + goal, 0);
    return {stages, done, target};
  });
  const completed = tracks.flatMap(track => track.stages).filter(({count, goal}) => count >= goal).length;
  const totalDone = tracks.reduce((total, track) => total + track.done, 0);
  const totalTarget = tracks.reduce((total, track) => total + track.target, 0);
  const progress = totalDone / totalTarget * 100;
  const practiceMinutes = Math.floor(Object.values(data.logged).reduce((sum, seconds) => sum + seconds, 0) / 60);
  const nextButton = focus
    ? '<button class="primary" data-action="launch" data-task="' + focus.task + '" data-level="' + focus.level + '">' + (resume ? '继续上次训练' : '开始训练') + '</button>'
    : '<button class="primary" data-action="mock">进入计时模拟</button>';
  app.innerHTML = `
    <section class="hero">
      <div class="hero-copy">
        <p class="eyebrow">个人训练计划</p>
        <h1>脑力练习场<span>.</span></h1>
        <p>从入门到冲刺，练熟五种海选题型。</p>
        <div class="hero-actions">${nextButton}
        <span>${focus ? taskBy(focus.task).name + ' · ' + LEVELS[focus.level] : '五项专项已练完'}</span></div>
      </div>
      ${art()}
    </section>
    <section class="dashboard">
      <div>
        <div class="section-head"><h2>专项训练</h2><span>5 项 · 25 个阶段</span></div>
        <div class="track-list">
          ${TASKS.map((task, i) => {
            const open = task === selected;
            const {stages, done, target} = tracks[i];
            const remaining = stages.findIndex(stage => stage.count < stage.goal);
            return `<section class="track ${open ? 'open' : ''}" style="--track:${task.color}">
              <button class="track-head" data-action="select-task" data-task="${task.key}" aria-expanded="${open}">
                <span class="track-num">0${i + 1}</span>
                <span class="track-name"><strong>${task.name}</strong><small>${task.skill}</small></span>
                <span class="track-short">${task.short}</span>
                <span class="track-count">${done}/${target} 题</span>
                <span class="caret" aria-hidden="true"></span>
              </button>
              ${open ? `<div class="track-body">
                <p>${task.rule}</p>
                <div class="stage-list">
                  ${LEVELS.map((level, i) => `<button class="stage ${i === remaining ? 'recommended' : ''}" data-action="launch" data-task="${task.key}" data-level="${i}" title="${task.labels[i]}">
                    <span>${level}</span><small>${stages[i].count}/${stages[i].goal} 题${stages[i].count >= stages[i].goal ? ' · ✓' : ''}</small>
                  </button>`).join('')}
                </div>
              </div>` : ''}
            </section>`;
          }).join('')}
        </div>
      </div>
      <aside class="sidebar">
        <section class="side-card progress-card">
          <p class="eyebrow">训练进度</p>
          <div class="progress-value">${totalDone} <span>/ ${totalTarget} 题</span></div>
          <div class="progress-bar" role="progressbar" aria-label="计划进度" aria-valuenow="${Math.floor(progress)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${progress}%"></i></div>
          <p>${completed}/25 档达标 · 专项累计 ${minutesText(practiceMinutes)}</p>
        </section>
        <section class="side-card test-card">
          <h2>基准测试</h2>
          <p>五项各 ${TEST_SPEC.perTask} 题。交卷后查看分项成绩，与自己的首测比较。</p>
          <div class="test-actions">
            ${button('test', tests.current ? '继续测试' : '开始测试', 'primary')}
            <button class="secondary" data-nav="tests">测试记录</button>
          </div>
        </section>
        ${STUDY_ENDPOINT ? `<section class="side-card note-card">
          <h2>匿名分龄采样</h2>
          <p>年满 18 岁的参与者可做固定卷，自愿提交匿名成绩。</p>
          <a href="${STUDY_URL}" class="text-button">前往固定卷</a>
          ${localStudy ? '<a href="/stats" class="text-button">本地统计</a>' : ''}
        </section>` : ''}
        <section class="side-card mock-card">
          <div class="mock-heading"><span class="timer-icon" aria-hidden="true"></span><h2>30 分钟模拟</h2></div>
          <p>依次挑战五项，每项 6 分钟。交卷后查看各项正确题数和累计答题用时。</p>
          <button class="secondary" data-action="mock">${data.mock ? '继续模拟' : '开始模拟'}</button>
        </section>
        <section class="side-card note-card">
          <h2>错题与复盘</h2>
          <p>${data.settings.review} 分钟复盘 · 回做原题，比较各项准确率。</p>
          <button class="text-button" data-nav="records">查看训练记录</button>
        </section>
      </aside>
    </section>
    <footer class="footnote">独立训练题 · 参考截图与公开节目资料${storeWorks ? ' · 记录保存在当前浏览器' : ' · 浏览器无法保存记录，请允许本地存储'}</footer>`;
}

function renderSources() {
  app.innerHTML = `<section class="interior">
    <p class="eyebrow">规则与出处</p><h1>题型资料</h1>
    <p class="lede">查阅往季玩法、截图中可辨认的信息，以及本训练采用的规则。</p>
    <div class="sources">${SOURCE_NOTES.map(note => `<article class="source-card"><h2>${note.name}</h2><p>${note.detail}</p>
      ${note.links.map(([name, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`).join('')}</article>`).join('')}</div>
    <h2 class="records-head">人群与用时参考</h2>
    <p class="lede">这五个专项尚未查到同题同规则的人群常模。下列数字是相近实验的样本表现。看自己的进步时，固定题型、难度和设备，比较全对率与全对题中位用时。</p>
    <div class="sources">${PERFORMANCE_NOTES.map(note => `<article class="source-card"><h3>${note.name}</h3><p>${note.detail}</p>
      ${note.links.map(([name, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`).join('')}</article>`).join('')}</div>
  </section>`;
}

function renderRecords() {
  const rows = data.rounds.filter(r => filter === 'all' || r.task === filter);
  const aggregate = stats(data.rounds);
  const errors = rows.filter(r => !r.reviewed && (r.skip || !r.correct || r.errors || r.hints));
  const elapsed = reviewElapsed();
  app.innerHTML = `<section class="interior">
    <p class="eyebrow">训练记录</p><h1>错题与复盘</h1>
    <button class="text-button" data-nav="tests">查看基准测试记录</button>
    <div class="review-banner">
      <div><h2>计划复盘</h2><p>先重做错题，再观察哪个题型的用时最长。</p></div>
      <strong id="review-clock">${secondsText(data.settings.review * 60 - elapsed)}</strong>
      <button class="primary" data-action="review" ${elapsed >= data.settings.review * 60 ? 'disabled' : ''}>
        ${elapsed >= data.settings.review * 60 ? '计时结束' : reviewAt ? '暂停复盘' : '开始复盘'}</button>
    </div>
    <div class="metric-grid">
      <div><small>已判分次数</small><strong>${aggregate.total}</strong></div>
      <div><small>全对率</small><strong>${aggregate.rate}</strong></div>
      <div><small>全对题中位用时</small><strong>${aggregate.median}</strong></div>
    </div>
    <h2>分项成绩</h2>
    <div class="table-wrap"><table><thead><tr><th>题型</th><th>全对 / 已判分</th><th>全对率</th><th>全对题中位用时</th></tr></thead>
    <tbody>${TASKS.map(t => {
      const s = stats(data.rounds.filter(r => r.task === t.key));
      return `<tr><td>${t.name}</td><td>${s.correct} / ${s.total}</td><td>${s.rate}</td><td>${s.median}</td></tr>`;
    }).join('')}</tbody></table></div>
    <div class="section-head records-head"><h2>待回做</h2>
      <select id="review-filter" aria-label="按项目筛选"><option value="all">全部题型</option>
      ${TASKS.map(t => `<option value="${t.key}" ${filter === t.key ? 'selected' : ''}>${t.name}</option>`).join('')}</select>
    </div>
    ${errors.length ? `<div class="record-list">${errors.slice(0, reviewLimit).map(r => `
      <div class="record"><span><strong>${taskBy(r.task).name} · ${LEVELS[r.level]}</strong>
      <small>${r.skip ? '跳过' : r.correct ? '解出' : '答错'}${r.errors ? ' · ' + r.errors + ' 次失误' : ''}${r.hints ? ' · ' + r.hints + ' 次提示' : ''}${r.detail ? ' · ' + escapeHtml(r.detail) : ''} · ${r.seconds.toFixed(1)} 秒</small></span>
      <button class="secondary" data-action="replay" data-id="${r.id}">重做原题</button></div>`).join('')}</div>${errors.length > reviewLimit ? '<div class="game-controls">' + button('more-records', '显示更多') + '</div>' : ''}` : '<p class="empty">暂无待回做题目。错题、跳过题和用过提示的题会出现在这里。</p>'}
    ${data.reports.length ? `<h2 class="records-head">模拟记录</h2><div class="record-list">${data.reports.slice(0, 10).map(report => `
      <div class="record"><span><strong>${new Date(report.date).toLocaleString('zh-CN')} · ${report.full ? '用满 30 分钟' : '提前交卷'}</strong>
      <small>${TASKS.map(t => t.name + ' ' + report.scores[t.key].correct + '/' + report.scores[t.key].total + '（' + secondsText(report.scores[t.key].seconds || 0) + '）').join(' · ')}</small></span></div>`).join('')}</div>` : ''}
  </section>`;
}

function testSummary(rounds) {
  const correct = rounds.filter(r => r.correct);
  return {
    correct: correct.length,
    skipped: rounds.filter(r => r.skip).length,
    time: median(correct.map(r => r.seconds)),
    seconds: rounds.reduce((sum, r) => sum + r.seconds, 0),
  };
}

function testProcess(task, rounds) {
  const submitted = rounds.filter(r => !r.skip);
  const sum = (records, key) => records.reduce((total, r) => total + r[key], 0);
  if ((task === 'wall' || task === 'flash') && !submitted.length) return '未提交题目';
  if (task === 'wall') return '命中 ' + sum(submitted, 'hit') + '/' + sum(submitted, 'expected') + ' 处 · 误标 ' + sum(submitted, 'extra') + ' 处';
  if (task === 'flash') {
    const expected = sum(submitted, 'expected');
    return '位置正确 ' + sum(submitted, 'locations') + '/' + expected + ' 格 · 位置和颜色均正确 '
      + sum(submitted, 'hit') + '/' + expected + ' 格 · 多填 ' + sum(submitted, 'extra') + ' 格';
  }
  if (task === 'slide') {
    const moves = median(submitted.filter(r => r.correct).map(r => r.moves));
    return moves === null ? '全对题步数中位数 —' : '全对题步数中位数 ' + moves + ' 步';
  }
  if (task === 'gcd') return '有效配对 ' + sum(rounds, 'moves') + ' 次 · 无效配对 ' + sum(rounds, 'errors') + ' 次';
  return '答错 ' + submitted.filter(r => !r.correct).length + ' 题';
}

function slideStepText(moves, reference, correct) {
  const moved = '移动 ' + moves + ' 步';
  if (!reference) return moved;
  if (!reference.proven) return moved + ' · 已知可行解 ' + reference.steps + ' 步';
  const difference = moves - reference.steps;
  const result = !correct ? '' : difference === 0 ? ' · 达到最少步数' : ' · 比最少多 ' + difference + ' 步';
  return moved + ' · 本题最少 ' + reference.steps + ' 步' + result;
}

function trialProcess(round) {
  if (round.task === 'slide') return slideStepText(round.moves, round.stepReference, round.correct);
  if (round.task === 'gcd') return '有效 ' + round.moves + ' 次 · 无效 ' + round.errors + ' 次';
  if (round.task === 'fold' || round.skip) return '—';
  return testProcess(round.task, [round]);
}

const testTime = time => time === null ? '—' : time.toFixed(1) + ' 秒';
const testDate = date => new Date(date).toLocaleString('zh-CN', {dateStyle: 'medium', timeStyle: 'short'});

function renderStudy() {
  const completed = tests.history[0];
  app.innerHTML = `<section class="interior">
    <p class="eyebrow">固定卷 ${STUDY_FORM.code}</p><h1>匿名分龄采样</h1>
    <p class="lede">共 ${testSize(TEST_SPEC)} 题，五项各 ${TEST_SPEC.perTask} 题。所有参与者按相同顺序做同一套题。一秒快门固定曝光一秒。</p>
    <p class="lede">邀请年满 18 岁、首次做此固定卷的人参加。请独立作答并尽量在同一设备完成。遇到不会的题可以跳过。</p>
    <p class="lede">成绩先保存在当前浏览器。${STUDY_ENDPOINT ? `完成后可自愿将年龄段、设备类别、逐题成绩、用时、步数和暂停信息提交到${localStudy ? '本机' : '项目'}样本库。` : '当前为离线试做页面。'}</p>
    <div class="game-controls left">
      ${completed ? '<button class="primary" data-nav="tests">查看本卷结果</button>' : button('test', tests.current ? '继续固定卷' : '开始固定卷', 'primary')}
      <a class="text-button" href="./">返回练习场</a>
      ${localStudy ? '<a href="/stats" class="text-button">本地统计</a>' : ''}
    </div>
  </section>`;
}

function studySubmission(test) {
  if (test.shared) return '<p class="feedback success" role="status">匿名成绩已提交。</p>';
  if (!STUDY_ENDPOINT) return '<p class="empty">本卷结果已保存在当前浏览器。</p>';
  return `<section class="source-card study-submit" aria-labelledby="study-submit-title">
    <h2 id="study-submit-title">自愿提交本卷成绩</h2>
    <p>${localStudy ? '本机' : '项目'}样本库保存年龄段、设备类别、卷号、随机提交编号、逐题结果、用时、滑动或配对次数及暂停情况。</p>
    <form id="study-submit-form">
      <div class="study-fields">
        <label>年龄段 <select name="age" required><option value="">请选择</option>
          ${STUDY_AGES.map(age => `<option>${age}</option>`).join('')}</select></label>
        <label>作答设备 <select name="device" required><option value="">请选择</option>
          ${Object.entries(STUDY_DEVICES).map(([key, name]) => `<option value="${key}">${name}</option>`).join('')}</select></label>
      </div>
      <label class="check"><input type="checkbox" name="consent" required> 我已年满 18 岁，这是我首次完成这套固定卷，我自愿提供上述数据用于分龄统计。</label>
      <button class="primary" type="submit" ${postingStudy ? 'disabled' : ''}>匿名提交</button>
      <p id="study-submit-status" role="status"></p>
    </form>
  </section>`;
}

async function sendStudy(form) {
  const test = tests.history[0];
  if (!studyPage || !STUDY_ENDPOINT || !test || test.shared || postingStudy || !form.reportValidity()) return;
  const fields = new FormData(form);
  const submitButton = form.querySelector('[type="submit"]');
  const status = form.querySelector('#study-submit-status');
  postingStudy = true;
  submitButton.disabled = true;
  status.textContent = '正在提交…';
  try {
    const response = await fetch(STUDY_ENDPOINT, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      body: JSON.stringify({
        form: STUDY_FORM.code, receipt: test.id, age: fields.get('age'),
        device: fields.get('device'), consent: fields.has('consent'), pauses: test.pauses,
        rounds: test.rounds.map(r => ({task: r.task, seed: r.seed, correct: r.correct, skip: r.skip,
          ms: Math.round(r.seconds * 1000), moves: r.moves, errors: r.errors, interrupted: r.interrupted})),
      }),
    });
    if (!response.ok) throw new Error('Submission failed');
    test.shared = true;
    save(true);
    if (view === 'tests') renderTests();
  } catch {
    status.textContent = '暂时未能提交。成绩仍保存在此浏览器，可重试。';
  } finally {
    postingStudy = false;
    submitButton.disabled = false;
  }
}

function renderTests() {
  const test = tests.history.find(run => run.id === selectedTest) || tests.history[0];
  const intro = studyPage
    ? `<p class="eyebrow">固定卷 ${STUDY_FORM.code}</p><h1>固定卷结果</h1><p class="lede">本次成绩仅供个人记录，提交由你选择。</p>`
    : `<p class="eyebrow">个人基线</p><h1>测试记录</h1>
    <p class="lede">同版本首测作为个人基线。复测使用同规格随机新题，适合在同一设备上比较多次结果。</p>
    <div class="game-controls left">${button('test', tests.current ? '继续测试' : '开始测试', 'primary')}</div>`;
  if (!test) {
    app.innerHTML = `<section class="interior">${intro}<p class="empty records-head">交卷后，这里会显示五项成绩和逐题用时。</p></section>`;
    return;
  }
  const baseline = tests.history.findLast(run => run.spec.version === test.spec.version);
  const isFirst = baseline.id === test.id;
  const summary = testSummary(test.rounds);
  const total = testSize(test.spec);
  app.innerHTML = `<section class="interior">${intro}
    ${studyPage ? studySubmission(test) : `<div class="section-head records-head test-history">
      <h2>本次结果</h2>
      <select id="test-history" aria-label="选择测试日期">${tests.history.map((run, i) => `<option value="${run.id}" ${run.id === test.id ? 'selected' : ''}>第 ${tests.history.length - i} 次 · ${testDate(run.date)}</option>`).join('')}</select>
    </div>`}
    <p class="lede test-run-note">${studyPage ? '固定卷 ' + STUDY_FORM.code : '第 ' + test.spec.version + ' 版'} · ${LEVELS[test.spec.level]} · 每项 ${test.spec.perTask} 题 · 暂停 ${test.pauses} 次${studyPage ? '' : ' · ' + (isFirst ? '本次为首测' : '对照首测 ' + testDate(baseline.date))}</p>
    <div class="metric-grid">
      <div><small>全对题数</small><strong>${summary.correct}/${total}</strong></div>
      <div><small>跳过题数</small><strong>${summary.skipped}</strong></div>
      <div><small>累计作答用时</small><strong>${secondsText(summary.seconds)}</strong></div>
    </div>
    <h2>分项成绩</h2>
    <div class="sources test-results">${TASKS.map(task => {
      const rounds = test.rounds.filter(r => r.task === task.key);
      const score = testSummary(rounds);
      const first = testSummary(baseline.rounds.filter(r => r.task === task.key));
      const reference = isFirst ? '' : `<p class="test-reference">首测全对 ${first.correct}/${test.spec.perTask} · 全对题中位用时 ${testTime(first.time)}</p>`;
      return `<article class="source-card"><h3>${task.name}</h3>
        <p>全对 <strong>${score.correct}/${test.spec.perTask}</strong> · 跳过 ${score.skipped} · 作答 ${secondsText(score.seconds)}</p>
        <p>全对题中位用时 <strong>${testTime(score.time)}</strong></p>
        <p>${testProcess(task.key, rounds)}</p>${reference}</article>`;
    }).join('')}</div>
    <p class="lede records-head">全对题中位用时只取答对的题。累计作答用时包含跳过前花的时间，扣除暂停和题间停留。一秒快门从图案消失后开始计还原时间。每项只有 ${test.spec.perTask} 道，结合全对和跳过题数看用时。</p>
    <details class="record-list test-trials"><summary>逐题记录</summary>
      <div class="table-wrap"><table><thead><tr><th>题号</th><th>题型</th><th>结果</th><th>用时</th><th>本题操作</th></tr></thead>
      <tbody>${test.rounds.map((round, i) => `<tr><td>${i + 1}</td><td>${taskBy(round.task).name}</td><td>${round.skip ? '跳过' : round.correct ? '全对' : '有误'}</td><td>${testTime(round.seconds)}</td><td>${trialProcess(round)}</td></tr>`).join('')}</tbody></table></div>
    </details>
  </section>`;
}

function makeRound() {
  return {seed: randomSeed(), scale: active.mode === 'test' ? 100 : data.settings.flashScale, phase: active.task === 'flash' ? 'ready' : 'answer',
    selected: [], errors: 0, hints: 0, milliseconds: 0, history: [], moves: 0, message: ''};
}

function puzzle() {
  if (roundRef !== active.round) {
    roundPuzzle = studyPage ? STUDY_FORM.items[active.studyIndex].puzzle : makePuzzle(active.task, active.level, active.round.seed, active.round.scale);
    roundRef = active.round;
  }
  return roundPuzzle;
}

function setupRound() {
  active.round ||= makeRound();
  const round = active.round;
  const p = puzzle();
  if (active.task === 'slide' && !round.board) {
    round.board = [...p.board];
    round.path = [...p.solution];
  }
  if (active.task === 'gcd' && !round.board) round.board = [...p.board];
  if (active.task === 'flash' && !round.guess) {
    round.guess = Array(p.target.length).fill(0);
    round.ink = 1;
  }
}

function startPractice(task, level) {
  pauseReview();
  leaveGame();
  const key = keyFor(task, level);
  active = data.drafts[key] || {mode: 'practice', task, level};
  data.drafts[key] = active;
  data.last = {task, level};
  data.selected = task;
  setupRound();
  view = 'game';
  runningAt = Date.now();
  showView();
  save();
}

function startReplay(record) {
  if (!record) return;
  leaveGame();
  active = {mode: 'replay', task: record.task, level: record.level, origin: record.id};
  active.round = {...makeRound(), seed: record.seed, scale: record.scale};
  setupRound();
  runningAt = Date.now();
  view = 'game';
  showView();
}

function startTest() {
  pauseReview();
  leaveGame();
  tests.current ||= {
    id: studyPage ? crypto.randomUUID() : stamp() + '-' + randomSeed(),
    spec: {...TEST_SPEC}, rounds: [], pauses: 0,
  };
  view = 'game';
  loadTestRound();
}

function loadTestRound() {
  const test = tests.current;
  const item = studyPage ? STUDY_FORM.items[test.rounds.length] : null;
  test.state ||= {mode: 'test', task: item?.task ?? TASKS[Math.floor(test.rounds.length / test.spec.perTask)].key, level: test.spec.level};
  active = test.state;
  if (studyPage && !active.round) {
    active.studyIndex = test.rounds.length;
    active.round = {...makeRound(), seed: item.seed};
  }
  setupRound();
  runningAt = Date.now();
  save();
  showView();
}

function advanceTest() {
  const test = tests.current;
  if (test.rounds.length < testSize(test.spec)) {
    test.state = null;
    loadTestRound();
    return;
  }
  tests.history.unshift({id: test.id, date: stamp(), spec: test.spec, rounds: test.rounds, pauses: test.pauses});
  selectedTest = test.id;
  tests.current = null;
  active = null;
  runningAt = 0;
  view = 'tests';
  save(true);
  showView();
}

function mockLevel(task) {
  if (!data.settings.adaptive) return 2;
  const first = suggested(task);
  return first < 0 ? 4 : Math.min(4, Math.max(1, first));
}

function startMock() {
  pauseReview();
  leaveGame();
  if (!data.mock) {
    const now = Date.now();
    data.mock = {started: now, deadline: now + 1800000, segment: 0, scores: {}, levels: TASKS.map(t => mockLevel(t.key))};
    for (const task of TASKS) data.mock.scores[task.key] = {total: 0, correct: 0};
  }
  loadMockSegment();
  view = 'game';
  if (!syncMock()) showView();
  save();
}

function loadMockSegment() {
  const mock = data.mock;
  mock.state ||= {mode: 'mock', task: TASKS[mock.segment].key, level: mock.levels[mock.segment]};
  active = mock.state;
  setupRound();
  runningAt = Date.now();
}

function syncMock() {
  if (active?.mode !== 'mock' || !data.mock) return false;
  const mock = data.mock;
  const segment = Math.min(5, Math.floor((Date.now() - mock.started) / 360000));
  if (segment <= mock.segment) return false;
  closeFlash();
  if (active.round.phase !== 'result' && (active.round.moves || active.round.phase === 'recall')) {
    finishRound(false, '本项到时', true);
  }
  if (segment === 5) {
    finishMock(true);
    return true;
  }
  mock.segment = segment;
  mock.state = null;
  loadMockSegment();
  render();
  save();
  return true;
}

function finishMock(full) {
  if (dialog.open && $('#dialog-title')?.textContent === '提前交卷') dialog.close();
  if (active?.mode === 'mock' && active.round && active.round.phase !== 'result'
    && (active.round.moves || active.round.phase === 'recall')) {
    finishRound(false, full ? '模拟到时' : '提前交卷', true);
  }
  data.reports.unshift({date: stamp(), full, scores: data.mock.scores});
  data.mock = null;
  closeFlash();
  runningAt = 0;
  active = null;
  view = 'records';
  save();
  showView();
}

function accrue(now = Date.now()) {
  if (!runningAt || !active) return;
  const delta = Math.max(0, now - runningAt);
  runningAt = now;
  if (active.round.phase === 'result') return;
  if (active.mode === 'test' && active.task === 'flash' && active.round.phase !== 'recall') return;
  if (active.mode === 'practice') {
    const key = keyFor(active.task, active.level);
    data.logged[key] = (data.logged[key] || 0) + delta / 1000;
  }
  active.round.milliseconds += delta;
}

function closeFlash() {
  clearTimeout(flashTimer);
  flashTimer = 0;
  if (active?.round.phase === 'expose') {
    active.round.phase = active.mode === 'mock' ? 'recall' : 'ready';
    active.round.adjusted = true;
  }
}

function pausePractice() {
  accrue();
  if (runningAt && active.mode === 'test' && ['answer', 'expose', 'recall'].includes(active.round.phase)) {
    tests.current.pauses++;
    if (active.round.phase === 'expose') {
      if (studyPage) finishRound(false, '曝光中断', true, {interrupted: true});
      else {
        closeFlash();
        resetPuzzle(false);
      }
    }
  }
  closeFlash();
  runningAt = 0;
  save();
}

function leaveGame() {
  if (!active) return;
  pausePractice();
  active = null;
}

function pauseReview() {
  if (!reviewAt) return;
  data.reviewSeconds = reviewElapsed();
  reviewAt = 0;
  save();
}

function showView() {
  render();
  window.scrollTo({top: 0});
}

function navigate(destination) {
  if (destination !== 'records') pauseReview();
  if (active?.mode === 'mock') syncMock();
  leaveGame();
  view = studyPage && destination === 'home' ? 'study' : destination;
  showView();
}

function tick() {
  if (view === 'game' && active) {
    if (syncMock()) return;
    accrue();
    const clock = $('#clock');
    if (clock) clock.textContent = secondsText(clockSeconds());
    const segment = $('#segment-clock');
    if (segment) segment.textContent = '本项 ' + secondsText((data.mock.started + (data.mock.segment + 1) * 360000 - Date.now()) / 1000);
  }
  if (reviewAt && reviewElapsed() >= data.settings.review * 60) {
    pauseReview();
    if (view === 'records') render();
  }
  const reviewClock = $('#review-clock');
  if (reviewClock) reviewClock.textContent = secondsText(data.settings.review * 60 - reviewElapsed());
  if (Date.now() - lastSaved > 4000 && (runningAt || reviewAt)) {
    lastSaved = Date.now();
    if (reviewAt) {
      data.reviewSeconds = reviewElapsed();
      reviewAt = Date.now();
    }
    save();
  }
}

function clockSeconds() {
  if (active.mode === 'mock') return (data.mock.deadline - Date.now()) / 1000;
  return active.round.milliseconds / 1000;
}

function adjustFocus() {
  const focus = document.activeElement;
  if (!focus || !app.contains(focus)) return;
  return [...focus.attributes].filter(a => a.name.startsWith('data-')).map(a => [a.name, a.value]);
}

function redrawGame() {
  const focus = adjustFocus();
  renderGame();
  if (focus?.length) {
    const selector = 'button' + focus.map(([name, value]) => '[' + name + '="' + CSS.escape(value) + '"]').join('');
    const previous = $(selector);
    const fallback = active.round.phase === 'result'
      ? $('.play-bottom .primary') : focus.some(([name, value]) => name === 'data-action' && value === 'slide')
        ? $('.hex-current button.legal') : null;
    (previous || fallback)?.focus({preventScroll: true});
  }
  save();
}

function button(action, text, style = 'secondary', disabled = false) {
  return `<button type="button" class="${style}" data-action="${action}" ${disabled ? 'disabled' : ''}>${text}</button>`;
}

function grid(klass, rows, cols, cells) {
  return `<div class="grid ${klass}" style="--cols:${cols};--rows:${rows}">${cells.join('')}</div>`;
}

function cell(action, i, label, content = '', style = '', klass = '', disabled = false, pressed = null) {
  const attrs = `class="cell ${klass}" aria-label="${label}" style="${style}"`;
  if (!action) return `<span ${attrs}>${content}</span>`;
  return `<button ${attrs} data-action="${action}" data-cell="${i}" ${disabled ? 'disabled' : ''}${pressed === null ? '' : ' aria-pressed="' + pressed + '"'}>${content}</button>`;
}

function wallHtml(p, r) {
  const done = r.phase === 'result';
  const colors = [...CUBE, ...SIMILAR];
  function board(right) {
    return grid('wall-grid', p.n, p.n, (right ? p.right : p.left).map((color, i) => {
      const selected = r.selected.includes(i);
      const klass = done ? (p.answer.includes(i) ? 'answer-cell' : selected ? 'miss-cell' : '') : selected ? 'picked' : '';
      const label = coord(i, p.n) + (done && p.answer.includes(i) ? ' 有差异' : '');
      return cell(right && !done ? 'pick' : null, i, label, '', '--tile:' + colors[color],
        klass + (i % p.n % 3 === 0 ? ' group-left' : '') + (Math.floor(i / p.n) % 3 === 0 ? ' group-top' : ''), false, selected);
    }));
  }
  const comparison = done && p.answer.some(i => p.right[i] >= CUBE.length) ? `<div class="wall-comparison">
    <p>差异色块（左 → 右）</p>
    <ul>${p.answer.map(i => `<li><b>${coord(i, p.n)}</b>
      <span class="wall-swatch" style="--tile:${colors[p.left[i]]}"></span><span aria-hidden="true">→</span>
      <span class="wall-swatch" style="--tile:${colors[p.right[i]]}"></span></li>`).join('')}</ul>
    </div>` : '';
  return `<div class="board-pair wall-pair">
    <div><h3>原图</h3>${board(false)}</div><div><h3>${done ? '差异位置' : '对照墙'}</h3>${board(true)}</div>
    </div>${comparison}<div class="game-controls"><span>差异 ${p.answer.length} 处 · 已标 ${r.selected.length} 处</span>
    ${done ? '' : button('submit', '提交', 'primary', !r.selected.length)}</div>`;
}

function colorTile(value) {
  return value ? {symbol: INKS[value - 1][1], css: '--tile:' + INKS[value - 1][0], name: INKS[value - 1][2]}
    : {symbol: '', css: '', name: '空'};
}

function inkGrid(values, rows, cols, action = null, other = null) {
  return grid('ink-grid', rows, cols, values.map((value, i) => {
    const ink = colorTile(value);
    const wrong = other && other[i] !== value;
    return cell(action, i, coord(i, cols) + ' ' + ink.name, ink.symbol, ink.css,
      (value ? 'inked ' : '') + (wrong ? 'miss-cell' : ''));
  }));
}

function flashHtml(p, r) {
  const done = r.phase === 'result';
  const ready = r.phase === 'ready';
  const recalling = r.phase === 'recall';
  const exposed = r.phase === 'expose';
  const palette = indices(p.colors).map(i => `<button class="ink-choice ${r.ink === i + 1 ? 'chosen' : ''}"
    style="--ink:${INKS[i][0]}" data-action="ink" data-value="${i + 1}" aria-pressed="${r.ink === i + 1}">${INKS[i][1]} ${INKS[i][2]}</button>`).join('');
  if (done) return `<div class="board-pair ink-pair"><div><h3>你的答案</h3>${inkGrid(r.guess, p.n, p.n, null, p.target)}</div>
    <div><h3>原图</h3>${inkGrid(p.target, p.n, p.n)}</div></div>`;
  return `<div class="flash-zone"><h3>${ready ? '准备曝光' : exposed ? '记住点位' : '还原棋盘'}</h3>
    ${inkGrid(exposed ? p.target : r.guess, p.n, p.n, recalling ? 'pick' : null)}
    <p>${ready ? p.n + '×' + p.n + ' · ' + p.count + ' 点 · 曝光 ' + (p.exposure / 1000).toFixed(2).replace(/0$/, '') + ' 秒'
      : exposed ? '记下颜色和位置' : '已填 ' + r.guess.filter(Boolean).length + ' / ' + p.count + ' 点'}</p></div>
    <div class="game-controls">
    ${ready ? button('expose', '显示棋盘', 'primary') : recalling ? `<div class="palette">${palette}
      ${button('clear', '清空')}${button('submit', '提交', 'primary', !r.guess.some(Boolean))}</div>` : ''}</div>`;
}

function hexHtml(p, r, targetDiagram) {
  const {triangles, target, neighbors} = hexBoard(p.size);
  const board = targetDiagram ? target : r.board;
  const blank = board.indexOf(0);
  const interactive = !targetDiagram && r.phase !== 'result';
  const box = 50 / p.size;
  return `<div class="hex size-${p.size} ${targetDiagram ? 'hex-reference' : 'hex-current'}">${triangles.map(({points, center}, i) => {
    const left = Math.min(...points.map(([x]) => x));
    const top = Math.min(...points.map(([, y]) => y));
    const polygon = points.map(([x, y]) =>
      ((x - center[0]) * .96 + center[0] - left) / box * 100 + '% '
      + ((y - center[1]) * .96 + center[1] - top) / box * 100 + '%').join(',');
    const isBlank = i === blank;
    const legal = interactive && neighbors[blank].includes(i);
    const klass = 'tri ' + (legal ? 'legal ' : '') + (isBlank ? 'blank ' : '') + (r.highlight === i && interactive ? 'hinted ' : '')
      + (!targetDiagram && !isBlank && board[i] === target[i] ? 'aligned' : '');
    const style = `left:${left}%;top:${top}%;width:${box}%;height:${box}%;clip-path:polygon(${polygon});--cy:${(center[1] - top) / box * 100}%`;
    const attributes = `class="${klass}" style="${style}" aria-label="${isBlank ? '空位' : '数字 ' + board[i] + (legal ? '，可滑入空位' : '')}"`;
    const number = `<span aria-hidden="true">${board[i] || '·'}</span>`;
    return interactive && !isBlank
      ? `<button type="button" ${attributes} data-action="slide" data-cell="${i}" ${legal ? '' : 'tabindex="-1"'}>${number}</button>`
      : `<div ${attributes}>${number}</div>`;
  }).join('')}</div>`;
}

function slideHtml(p, r) {
  const choices = r.phase !== 'result' ? `<div class="slide-choices" role="group" aria-label="可滑入空位的数字">
    <span>可滑入空位</span>
    ${hexBoard(p.size).neighbors[r.board.indexOf(0)].map(i => `<button type="button" class="secondary"
      data-action="slide" data-cell="${i}" aria-label="滑动数字 ${r.board[i]}">${r.board[i]}</button>`).join('')}
    </div>` : '';
  return `<div class="board-pair slide-pair"><div><h3>当前盘面</h3>${hexHtml(p, r, false)}</div>
    <div><h3>目标图</h3>${hexHtml(p, r, true)}</div></div>
    ${choices}
    <div class="game-controls"><span>已滑动 ${r.moves} 步</span>
    ${r.phase === 'result' || assessmentMode(active.mode) ? '' : button('undo', '撤销', 'secondary', !r.history.length) + button('reset', '重置')}</div>`;
}

function gcdHtml(p, r) {
  const done = r.phase === 'result';
  const route = r.route?.slice(1).map(([y, x], i) => {
    const [py, px] = r.route[i];
    const left = (Math.min(px, x) + 1.5) / (p.cols + 2) * 100;
    const top = (Math.min(py, y) + 1.5) / (p.rows + 2) * 100;
    const width = Math.abs(x - px) / (p.cols + 2) * 100;
    const height = Math.abs(y - py) / (p.rows + 2) * 100;
    return `<i style="left:${left}%;top:${top}%;width:max(3px,${width}%);height:max(3px,${height}%)"></i>`;
  }).join('') || '';
  return `<div class="number-field" style="--m:${p.cols};--n:${p.rows}">
    ${grid('number-grid', p.rows, p.cols, r.board.map((n, i) => cell(n && !done ? 'gcd' : null,
      i, coord(i, p.cols) + ' ' + (n || '空格'), n || '', '', (r.selected.includes(i) ? 'picked ' : '')
      + (r.highlight?.includes(i) ? 'hinted ' : '') + (!n ? 'cleared' : ''), false, r.selected.includes(i))))}<div class="route" aria-hidden="true">${route}</div>
    </div><div class="game-controls"><span>剩余 ${r.board.filter(Boolean).length} 格 · 配对 ${r.moves} 次</span>
    ${done ? button('show-gcd', r.showGcd ? '收起参考解' : '查看参考解') : assessmentMode(active.mode) ? '' : button('undo', '撤销', 'secondary', !r.history.length) + button('reset', '重置')}</div>
    ${r.showGcd ? gcdWalkthrough(p) : ''}`;
}

function gcdWalkthrough(p) {
  let current = p.board;
  const steps = p.solution.map(([a, b]) => {
    const text = coord(a, p.cols) + ' (' + current[a] + ') 和 ' + coord(b, p.cols) + ' (' + current[b] + ') 同除以 ' + gcd(current[a], current[b]);
    current = reducePair(current, a, b);
    return '<li>' + text + '</li>';
  });
  return '<div class="fold-solution"><h3>从初始盘面开始</h3><ol class="gcd-steps">' + steps.join('') + '</ol></div>';
}

function foldText({axis, line, side, size, originalLine}, step = 0) {
  const direction = axis === 'x' ? (side < 0 ? '左侧向右' : '右侧向左') : (side < 0 ? '上方向下' : '下方向上');
  const unit = axis === 'x' ? '列' : '行';
  const crease = '第 ' + line + '、' + (line + 1) + ' ' + unit + '之间';
  if (step === 0) return '沿原图' + crease + '，' + direction;
  const original = originalLine === null ? '' : '（原图第 ' + originalLine + '、' + (originalLine + 1) + ' ' + unit + '之间）';
  return '折后共 ' + size + ' ' + unit + '，沿' + crease + original + '，' + direction;
}

function foldSteps(sheet, operations) {
  const steps = foldCoordinates(sheet, operations).map((move, i) => '<li>' + foldText(move, i) + '</li>');
  return `<ol class="fold-steps">${steps.join('')}</ol>`;
}

function foldHtml(p, r) {
  const done = r.phase === 'result';
  const instructions = p.reverse
    ? `<div class="fold-target"><h3>目标顶面</h3>${inkGrid(p.target.front, p.target.rows, p.target.cols)}</div>`
    : `<div class="fold-instructions"><h3>折叠顺序</h3>${foldSteps(p.sheet, p.operations)}</div>`;
  return `<div class="fold-layout">
    <div class="board-pair fold-pair"><div><h3>正面</h3>${inkGrid(p.sheet.front, p.sheet.rows, p.sheet.cols)}</div>
    <div><h3>背面 · 同格位</h3>${inkGrid(p.sheet.back, p.sheet.rows, p.sheet.cols)}</div></div>${instructions}</div>
    <h3 class="choice-title">${p.reverse ? '选择能折成目标的步骤' : '选择折叠后的顶面'}</h3>
    <div class="fold-options">${p.options.map((option, i) => `<button class="fold-option ${r.selected[0] === i ? 'chosen' : ''} ${done && i === p.answer ? 'correct-option' : ''}"
      data-action="fold-option" data-cell="${i}" aria-pressed="${r.selected[0] === i}" ${done ? 'disabled' : ''}>
      <span class="option-id">${'ABCD'[i]}</span>${p.reverse ? foldSteps(p.sheet, option) : inkGrid(option, p.target.rows, p.target.cols)}</button>`).join('')}</div>
    ${r.showFold ? `<div class="fold-solution"><h3>逐步查看折后顶面</h3><div class="board-pair">
      ${p.diagrams.map((d, i) => `<div><h4>第 ${i + 1} 折</h4>${inkGrid(d.front, d.rows, d.cols)}</div>`).join('')}</div></div>` : ''}
    <div class="game-controls">${done ? button('fold-show', r.showFold ? '收起逐步图' : '查看逐步图') : button('submit', '提交', 'primary', !r.selected.length)}</div>`;
}

function practiceFeedback(p, r) {
  const attempts = practiceAttempts(active.task, active.level);
  const firstBySeed = new Map(attempts.map(round => [round.seed, round]));
  const comparable = attempts.filter(round => round.seed !== r.seed && round === firstBySeed.get(round.seed)
    && round.correct && !round.skip && !round.hints && !round.adjusted
    && (active.task !== 'flash' || round.scale === r.scale)
    && (active.task !== 'fold' || active.level < 3 || round.reverse === p.reverse));
  const recent = comparable.slice(0, 10);
  const time = r.milliseconds / 1000;
  const benchmark = median(recent.map(round => round.seconds));
  const firstAttempt = attempts.filter(round => round.seed === r.seed).length === 1;
  let pace = '积累首次独立全对的记录后，这里会显示个人用时参照。';
  if (benchmark !== null) {
    pace = '同规格最近 ' + recent.length + ' 道首次独立全对题，中位用时 ' + testTime(benchmark) + '。';
    if (r.correct && !r.hints && !r.adjusted && firstAttempt) {
      const delta = Math.round((time - benchmark) * 10) / 10;
      pace += delta === 0 ? '本题与中位用时相同。' : '本题用时' + (delta < 0 ? '少' : '多') + ' ' + testTime(Math.abs(delta)) + '。';
    }
  }
  let steps = '';
  if (active.task === 'slide') steps = slideStepText(r.moves, r.stepReference, r.correct);
  if (active.task === 'gcd') steps = '有效配对 ' + r.moves + ' 次 · 无效配对 ' + r.errors
    + ' 次 · 本题一条可行解用 ' + p.solution.length + ' 次配对';
  return `<div class="practice-feedback"><p><strong>本题用时 ${testTime(time)}</strong>${steps ? ' · ' + steps : ''}</p>
    <p>${pace}</p></div>`;
}

function renderGame() {
  const task = taskBy(active.task);
  const {round: r} = active;
  const test = active.mode === 'test' ? tests.current : null;
  const mode = test ? (studyPage ? '固定卷 ' + STUDY_FORM.code : '基准测试') : active.mode === 'mock' ? '计时模拟 · ' + (data.mock.segment + 1) + '/5'
    : active.mode === 'replay' ? '原题重练' : '专项训练';
  const practice = active.mode === 'practice';
  const s = practice ? stats(practiceAttempts(active.task, active.level)) : null;
  const count = practice ? practiceCount(active.task, active.level) : 0;
  const goal = practice ? practiceTarget(active.task, active.level) : 0;
  const goalMet = practice && count >= goal;
  const paused = !runningAt && active.mode !== 'mock';
  const done = r.phase === 'result';
  const p = puzzle();
  const levelDescription = task.labels[active.level] + (active.task === 'flash' ? ' · ' + p.exposure / 1000 + ' 秒' : '');
  let content;
  if (paused) {
    content = `<section class="stage-finish"><h2>${test ? '测试已暂停' : '训练已暂停'}</h2><p>进度已保留。</p>${button('pause', test ? '继续测试' : '继续训练', 'primary')}</section>`;
  } else if (test && done) {
    const next = test.rounds.length === testSize(test.spec) ? '查看测试结果' : '下一题';
    const status = test.rounds.at(-1).skip ? '已跳过本题' : '已提交本题';
    content = `<section class="stage-finish"><h2>${status}</h2><p>分项成绩在交卷后显示。</p>${button('next', next, 'primary')}</section>`;
  } else {
    const boards = {wall: wallHtml, flash: flashHtml, slide: slideHtml, gcd: gcdHtml, fold: foldHtml};
    const message = r.message ? `<p class="feedback ${done ? (r.correct ? 'success' : 'error') : ''}" role="status">${escapeHtml(r.message)}</p>` : '';
    const nextLevel = done && goalMet ? suggested(active.task) : -1;
    const next = nextLevel >= 0 ? {task: active.task, level: nextLevel} : done && goalMet ? nextPractice() : null;
    const nextStage = next ? `<button class="primary" data-action="launch" data-task="${next.task}" data-level="${next.level}">下一档 · ${taskBy(next.task).name} ${LEVELS[next.level]}</button>`
      : button('mock', '进入计时模拟', 'primary');
    const resultActions = active.mode === 'replay'
      ? button('records', '返回复盘', 'primary') + button('retry', '再做一次')
      : (goalMet ? nextStage + button('next', '继续加练') : button('next', '下一题', 'primary'))
        + (practice ? button('retry', '再做这题') : '');
    content = `<section class="play-card">${boards[active.task](p, r)}${message}
      ${done && practice ? practiceFeedback(p, r) : ''}
      <div class="play-bottom">
      ${done ? resultActions
        : (!assessmentMode(active.mode) && r.phase === 'answer' && active.task !== 'flash' ? button('hint', '提示') : '') + button('skip', assessmentMode(active.mode) ? '跳过本题' : '跳过并看结果', 'quiet')}
      </div></section>`;
  }
  const mockSteps = active.mode === 'mock' ? `<div class="mock-steps">${TASKS.map((t, i) =>
    `<span class="${i === data.mock.segment ? 'current' : i < data.mock.segment ? 'finished' : ''}">${t.name}</span>`).join('')}</div>` : '';
  app.innerHTML = `<section class="game-page" style="--track:${task.color}">
    <div class="game-top">
      <div><button class="quiet back" data-nav="${active.mode === 'replay' ? 'records' : 'home'}">${active.mode === 'replay' ? '‹ 返回复盘' : '‹ 返回训练'}</button>
      <p class="eyebrow">${mode}</p><h1>${task.name}</h1><p class="game-meta">${LEVELS[active.level]} · ${levelDescription}</p></div>
      <div class="clockbox">${test
        ? `<span>当前题 / 总题数</span><strong>${test.rounds.length + (done ? 0 : 1)}/${testSize(test.spec)}</strong><span>${active.task === 'flash' ? '还原用时' : '本题用时'} <span id="clock">${secondsText(clockSeconds())}</span></span>`
        : practice ? `<span>${goalMet ? '本档已完成' : '本档题数'}</span><strong>${count}/${goal}</strong><span>本题用时 <span id="clock">${secondsText(clockSeconds())}</span></span>`
        : `<span>${active.mode === 'mock' ? '模拟剩余' : '本题用时'}</span><strong id="clock">${secondsText(clockSeconds())}</strong>`}
      ${active.mode === 'mock' ? '<span id="segment-clock">本项 ' + secondsText((data.mock.started + (data.mock.segment + 1) * 360000 - Date.now()) / 1000) + '</span>' : ''}
      </div>
    </div>
    ${mockSteps}
    <div class="rule-line"><span>${task.rule}</span><div class="rule-actions">${test ? '' : button('rules', '例题与技巧')}${active.mode === 'mock'
      ? button('end-mock', '提前交卷') : button('pause', paused ? '继续' : '暂停')}</div></div>
    ${content}
    ${practice ? `<p class="game-foot">本档 ${s.total} 次作答 · 全对率 ${s.rate} · 全对题中位用时 ${s.median}</p>` : ''}
  </section>`;
}

function finishRound(correct, detail, skip = false, counts = {}) {
  if (active.round.phase === 'result') return;
  accrue();
  closeFlash();
  const r = active.round;
  r.phase = 'result';
  r.correct = correct;
  if (active.task === 'slide' && (active.mode === 'practice' || (active.mode === 'test' && correct))) {
    r.stepReference = slideStepReference(puzzle(), correct ? r.history.length : Infinity);
  }
  r.message = (correct ? '全对' : skip ? '已跳过' : '有误') + ' · ' + detail;
  if (active.mode === 'test') {
    tests.current.rounds.push({task: active.task, seed: r.seed, correct, skip, seconds: r.milliseconds / 1000,
      moves: r.moves, errors: r.errors, stepReference: r.stepReference, ...counts});
    save();
    return;
  }
  if (active.mode === 'replay') {
    if (correct && !r.hints && !r.errors) {
      const original = data.rounds.find(record => record.id === active.origin);
      if (original) original.reviewed = true;
      save();
    }
    return;
  }
  data.rounds.unshift({
    id: stamp() + '-' + r.seed, task: active.task, level: active.level, mode: active.mode,
    seed: r.seed, scale: r.scale, correct, skip, detail, errors: r.errors, hints: r.hints,
    adjusted: r.adjusted, reverse: active.task === 'fold' ? puzzle().reverse : undefined,
    seconds: Math.round(r.milliseconds / 100) / 10,
  });
  if (active.mode === 'mock') {
    const score = data.mock.scores[active.task];
    score.total++;
    score.seconds = (score.seconds || 0) + r.milliseconds / 1000;
    if (correct) score.correct++;
  }
  save();
}

function submit() {
  const p = puzzle();
  const r = active.round;
  if (active.task === 'wall' && r.selected.length) {
    const hit = r.selected.filter(i => p.answer.includes(i)).length;
    finishRound(hit === p.answer.length && hit === r.selected.length,
      '找对 ' + hit + '/' + p.answer.length + ' 处，误选 ' + (r.selected.length - hit) + ' 处',
      false, {hit, expected: p.answer.length, extra: r.selected.length - hit});
  }
  if (active.task === 'flash' && r.phase === 'recall' && r.guess.some(Boolean)) {
    const hit = r.guess.filter((v, i) => v && p.target[i] === v).length;
    const marked = r.guess.filter(Boolean).length;
    const locations = r.guess.filter((v, i) => v && p.target[i]).length;
    finishRound(hit === p.count && hit === marked,
      '位置与颜色全对 ' + hit + '/' + p.count + ' 点，误填 ' + (marked - hit) + ' 点',
      false, {hit, locations, expected: p.count, extra: marked - locations});
  }
  if (active.task === 'fold' && r.selected.length) {
    finishRound(r.selected[0] === p.answer, '正确选项 ' + 'ABCD'[p.answer]);
    r.showFold = r.correct === false && !assessmentMode(active.mode);
  }
}

function slideAt(index) {
  const p = puzzle();
  const r = active.round;
  const blank = r.board.indexOf(0);
  const {neighbors, target} = hexBoard(p.size);
  if (!neighbors[blank].includes(index)) {
    r.message = '请点青色三角块，或把它拖进深色空位。';
    return;
  }
  r.history.push({index, blank, path: [...r.path]});
  if (r.path[0] === index) r.path.shift();
  else r.path.unshift(blank);
  swap(r.board, blank, index);
  r.moves++;
  r.highlight = null;
  r.message = '';
  if (same(r.board, target)) finishRound(true, '完成复原，共 ' + r.moves + ' 步');
}

function gcdAt(index) {
  const p = puzzle();
  const r = active.round;
  r.route = null;
  r.highlight = null;
  r.message = '';
  const first = r.selected[0];
  if (first === undefined || index === first) {
    r.selected = first === index ? [] : [index];
    return;
  }
  r.selected = [];
  const path = linkPath(r.board, p.rows, p.cols, first, index);
  const divisor = gcd(r.board[first], r.board[index]);
  if (!path || divisor < 2) {
    r.errors++;
    r.message = !path ? '这两个格子无法在两次转弯以内连通。' : '这两个数的最大公约数是 1。';
    return;
  }
  r.history.push(r.board);
  r.route = path;
  r.message = r.board[first] + ' 和 ' + r.board[index] + ' 同除以 ' + divisor + '。';
  r.board = reducePair(r.board, first, index);
  r.moves++;
  if (!r.board.some(Boolean)) {
    finishRound(true, '清空棋盘，共 ' + r.moves + ' 次配对');
    return;
  }
  const occupied = indices(r.board.length).filter(i => r.board[i]);
  const canContinue = occupied.some((a, i) => occupied.slice(i + 1).some(b =>
      gcd(r.board[a], r.board[b]) > 1 && linkPath(r.board, p.rows, p.cols, a, b)));
  if (!canContinue) r.message += ' 剩余格没有可约的合法配对。' + (assessmentMode(active.mode) ? '' : ' 可撤销一步。');
}

function undo() {
  const r = active.round;
  const previous = r.history.pop();
  if (!previous) return;
  r.adjusted = true;
  if (active.task === 'slide') {
    swap(r.board, previous.blank, previous.index);
    r.path = previous.path;
  }
  if (active.task === 'gcd') r.board = previous;
  r.route = null;
  r.highlight = null;
  r.selected = [];
  r.message = '';
}

function hint() {
  const r = active.round;
  const p = puzzle();
  r.hints++;
  if (active.task === 'wall') {
    const next = p.answer.find(i => !r.selected.includes(i));
    r.message = next === undefined ? '差异位置已经找齐，提交前检查是否有多选。'
      : '留意 ' + coord(next, p.n) + ' 所在的小区块。';
  }
  if (active.task === 'slide') {
    r.highlight = r.path[0];
    r.message = '把高亮的数字滑进空位。';
  }
  if (active.task === 'gcd') {
    r.highlight = gcdHint(r.board, p);
    r.message = r.highlight ? '试试配对两个高亮的数字。' : '暂时找不到可证实的解。可以撤销几步，或重置后从第一组提示开始。';
  }
  if (active.task === 'fold') {
    if (p.reverse) r.message = '第一折：' + foldText(p.operations[0]) + '。';
    else {
      const anchor = p.target.front[0];
      r.message = '最终顶面左上角是' + INKS[anchor - 1][2] + '色 ' + INKS[anchor - 1][1] + '。';
    }
  }
}

function resetPuzzle(retry = true) {
  const previous = active.round;
  active.round = makeRound();
  if (retry) {
    active.round.seed = previous.seed;
    active.round.scale = previous.scale;
    if (previous.phase !== 'result') {
      active.round.milliseconds = previous.milliseconds;
      active.round.errors = previous.errors;
      active.round.hints = previous.hints;
      active.round.moves = previous.moves;
      active.round.adjusted = true;
    }
  }
  setupRound();
}

function openPanel(title, html) {
  dialog.innerHTML = `<div class="dialog-inner"><div class="dialog-head"><h2 id="dialog-title">${title}</h2>
    <button class="quiet close" data-action="close" aria-label="关闭">×</button></div>${html}</div>`;
  if (!dialog.open) dialog.showModal();
}

function openSettings() {
  if (active && active.mode !== 'mock' && runningAt) {
    pausePractice();
    render();
  }
  const {flashScale, adaptive, review} = data.settings;
  openPanel('计划设置', `<form id="settings-form">
    <p>设置各档目标题数。每道专项原题判分后计一次，错题也计入题数。跳过的题和复盘重做不计入。</p>
    ${TASKS.map(task => `<fieldset class="goal-group"><legend>${task.name}</legend>
      <div class="settings-grid">${LEVELS.map((name, i) => `<label>${name}<input type="number" required name="${goalField(task.key, i)}" min="1" value="${practiceTarget(task.key, i)}"></label>`).join('')}</div>
    </fieldset>`).join('')}
    <div class="settings-grid more"><label>曝光时长倍率（%）<input type="number" required name="scale" min="40" max="250" step="1" value="${flashScale}"></label>
    <label>复盘（分钟）<input type="number" required name="review" min="1" max="90" value="${review}"></label></div>
    <label class="check"><input type="checkbox" name="adaptive" ${adaptive ? 'checked' : ''}> 模拟难度按专项进度调整。关闭后固定为进阶。</label>
    <p class="field-note">曝光倍率应用于新出的一秒快门题，重做仍沿用原曝光时长。</p>
    <div class="game-controls left"><button class="primary" type="submit">保存设置</button>
    ${button('default-settings', '恢复默认')}</div>
  </form>`);
}

function settingsFromForm(form) {
  if (!form.reportValidity()) return;
  const formData = new FormData(form);
  const goals = Object.fromEntries(TASKS.map(task => [task.key,
    LEVELS.map((_, i) => Number(formData.get(goalField(task.key, i))))]));
  pauseReview();
  data.settings = {goals, flashScale: Number(formData.get('scale')), adaptive: formData.has('adaptive'), review: Number(formData.get('review'))};
  save(false);
  dialog.close();
  render();
}

function toggleReview() {
  if (reviewAt) pauseReview();
  else if (data.reviewSeconds < data.settings.review * 60) reviewAt = Date.now();
  render();
}

function rulesPanel() {
  const task = taskBy(active.task);
  openPanel(task.name, `<p>${task.rule}</p><h3>练习方法</h3><p>${task.example}</p>
  <h3>难度变化</h3><ol class="difficulty-list">${task.labels.map((label, i) => `<li><strong>${LEVELS[i]}</strong> ${label}</li>`).join('')}</ol>
  <p class="field-note">${task.evidence}。具体说明见「题型资料」。</p>`);
}

function editGame(action, target) {
  if (syncMock()) return;
  if (action === 'pause') {
    if (runningAt) pausePractice();
    else runningAt = Date.now();
    redrawGame();
    return;
  }
  if (action === 'end-mock') {
    openPanel('提前交卷', '<p>现在交卷会保存已作答的成绩。继续时，原倒计时仍在运行。</p><div class="game-controls left">'
      + button('confirm-end', '确认交卷', 'primary') + button('close', '继续模拟') + '</div>');
    return;
  }
  if (!runningAt) return;
  accrue();
  const r = active.round;
  const index = Number(target.dataset.cell);
  if (active.mode === 'test') {
    if (r.phase === 'result') {
      if (action === 'next') advanceTest();
      return;
    }
    if (action === 'undo' || action === 'reset' || action === 'hint') return;
  }
  if (r.phase === 'result') {
    if (action === 'fold-show') r.showFold = !r.showFold;
    if (action === 'show-gcd') r.showGcd = !r.showGcd;
    if (action === 'next' || action === 'retry') resetPuzzle(action === 'retry');
    redrawGame();
    return;
  }
  if (action === 'expose' && r.phase === 'ready') {
    const p = puzzle();
    r.phase = 'expose';
    redrawGame();
    flashTimer = setTimeout(() => {
      if (active?.round !== r || syncMock()) return;
      accrue();
      r.phase = 'recall';
      flashTimer = 0;
      redrawGame();
      $('.ink-grid button')?.focus({preventScroll: true});
    }, p.exposure);
    return;
  }
  if (action === 'pick' && active.task === 'wall') {
    if (r.selected.includes(index)) r.selected = r.selected.filter(i => i !== index);
    else r.selected.push(index);
    r.moves++;
  }
  if (action === 'pick' && r.phase === 'recall') {
    r.guess[index] = r.guess[index] === r.ink ? 0 : r.ink;
    r.moves++;
  }
  if (action === 'ink') r.ink = Number(target.dataset.value);
  if (action === 'clear') r.guess.fill(0);
  if (action === 'slide') slideAt(index);
  if (action === 'gcd') gcdAt(index);
  if (action === 'fold-option') {
    r.selected = [index];
    r.moves++;
  }
  if (action === 'undo') undo();
  if (action === 'reset') resetPuzzle();
  if (action === 'submit') submit();
  if (action === 'hint') hint();
  if (action === 'skip') finishRound(false, '可在复盘中重做', true);
  redrawGame();
}

let slideDrag = null;
let slideDropped = false;

document.addEventListener('pointerdown', event => {
  if (!event.isPrimary) return;
  slideDropped = false;
  const tile = event.target.closest('.hex-current button.legal');
  slideDrag = tile && event.button === 0
    ? {tile, round: active.round, id: event.pointerId, x: event.clientX, y: event.clientY} : null;
});

document.addEventListener('pointerup', event => {
  if (slideDrag?.id !== event.pointerId) return;
  const {tile, round, x, y} = slideDrag;
  slideDrag = null;
  if (active?.round !== round || !tile.isConnected || Math.hypot(event.clientX - x, event.clientY - y) < 6) return;
  slideDropped = true;
  // On touchscreens the release event can still target the tile held by the finger.
  const empty = document.elementFromPoint(event.clientX, event.clientY)?.closest('.hex-current .blank');
  if (empty && empty.parentElement === tile.parentElement) editGame('slide', tile);
});

document.addEventListener('pointercancel', event => {
  if (slideDrag?.id === event.pointerId) slideDrag = null;
});

document.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  if (slideDropped && event.detail > 0 && target.closest('.hex-current')) return;
  if (target.dataset.nav) {
    navigate(target.dataset.nav);
    return;
  }
  const {action, task, level, id} = target.dataset;
  switch (action) {
    case 'select-task':
      data.selected = data.selected === task ? '' : task;
      save();
      renderHome();
      $('.track-head[data-task="' + task + '"]')?.focus({preventScroll: true});
      break;
    case 'launch': startPractice(task, Number(level)); break;
    case 'replay': startReplay(data.rounds.find(r => r.id === id)); break;
    case 'test':
      if (studyPage || tests.current) startTest();
      else openPanel('基准测试', `<p>共 ${testSize(TEST_SPEC)} 题，五项各 ${TEST_SPEC.perTask} 题。统一用进阶档，一秒快门固定曝光 1 秒。</p>
        <p>按题推进，可以跳过或暂停。成绩在交卷后显示，复测使用相同出题规格。</p>
        <div class="game-controls left">${button('confirm-test', '开始答题', 'primary')}${button('close', '返回')}</div>`);
      break;
    case 'confirm-test': dialog.close(); startTest(); break;
    case 'mock':
      if (data.mock) startMock();
      else openPanel('30 分钟模拟',
        '<p>五项按顺序进行，每项 6 分钟。开启后会持续计时，时间到自动切换题型。</p>'
        + '<p>每项可以连续答题。模拟中可以跳题，交卷后可回做错题。</p>'
        + '<div class="game-controls left">' + button('confirm-mock', '开始计时', 'primary') + button('close', '返回') + '</div>');
      break;
    case 'confirm-mock': dialog.close(); startMock(); break;
    case 'confirm-end':
      dialog.close();
      if (!syncMock() && data.mock) finishMock(false);
      break;
    case 'close': dialog.close(); break;
    case 'settings': openSettings(); break;
    case 'default-settings': {
      const form = $('#settings-form');
      TASKS.forEach(task => task.goals.forEach((goal, i) => {
        form.elements[goalField(task.key, i)].value = goal;
      }));
      form.elements.scale.value = 100;
      form.elements.review.value = DEFAULT_REVIEW;
      form.elements.adaptive.checked = true;
      break;
    }
    case 'rules': rulesPanel(); break;
    case 'review': toggleReview(); break;
    case 'more-records': reviewLimit += 25; renderRecords(); break;
    case 'home': navigate('home'); break;
    case 'records': navigate('records'); break;
    default: if (action && active) editGame(action, target);
  }
});

document.addEventListener('submit', event => {
  if (event.target.id === 'study-submit-form') {
    event.preventDefault();
    void sendStudy(event.target);
    return;
  }
  if (event.target.id !== 'settings-form') return;
  event.preventDefault();
  settingsFromForm(event.target);
});

document.addEventListener('change', event => {
  if (event.target.id === 'test-history') {
    selectedTest = event.target.value;
    renderTests();
    $('#test-history')?.focus();
  }
  if (event.target.id === 'review-filter') {
    filter = event.target.value;
    reviewLimit = 25;
    renderRecords();
    $('#review-filter')?.focus();
  }
});

function suspend() {
  if (active) {
    pausePractice();
    renderGame();
  }
  if (reviewAt) {
    pauseReview();
    if (view === 'records') renderRecords();
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspend();
  else if (active?.mode === 'mock') {
    runningAt = Date.now();
    if (!syncMock()) renderGame();
  }
});
window.addEventListener('pagehide', suspend);
setInterval(tick, 150);
render();
