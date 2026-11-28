import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import protocol from '../docs/study-form.js';
import {renderStats} from './stats.mjs';

test('counts by age and device, with a separate percentile gate for each metric and source', () => {
  const directory = mkdtempSync(join(tmpdir(), 'brain-study-'));
  const snapshot = pathToFileURL(join(directory, 'online.sqlite'));
  const db = new DatabaseSync(':memory:');
  const schema = readFileSync(new URL('./migrations/0001_submissions.sql', import.meta.url), 'utf8');
  const page = (params = '') => renderStats(db, snapshot, new URLSearchParams(params));
  const add = (target, id, age, device, skipFlash = false) => {
    const rounds = protocol.STUDY_FORM.items.map(({task}) => ({task, correct: !(skipFlash && task === 'flash'),
      skipped: skipFlash && task === 'flash', ms: id * 1000, moves: task === 'slide' || task === 'gcd' ? id : null}));
    target.prepare('INSERT INTO submissions VALUES (?, ?, ?, ?, ?, ?)')
      .run('A1', String(id), age, device, 0, JSON.stringify(rounds));
  };
  try {
    db.exec(schema);
    assert.match(page('source=online'), /尚未导入线上答卷/);
    assert.match(page(), /全部年龄段 · 0 份/);
    for (let id = 1; id < 50; id++) add(db, id, '18–24', 'phone');
    add(db, 51, '25–34', 'tablet');
    const phone = 'device=phone&age=18%E2%80%9324';
    assert.match(page(phone), /18–24 岁 · 49 份/);
    assert.match(page(phone), /百分位还差 1 份/);
    assert.doesNotMatch(page(phone), /P25 \/ P50 \/ P75/);
    assert.match(page('device=tablet'), /全部年龄段 · 1 份/);

    add(db, 50, '18–24', 'phone', true);
    const results = page(phone);
    const flash = results.match(/<tr><th scope="row">一秒快门<\/th>.*?<\/tr>/s)[0];
    assert.match(flash, /98%/);
    assert.match(flash, /5 道/);
    assert.match(flash, /49 份有效/);
    assert.match(flash, /百分位还差 1 份/);
    const slide = results.match(/<tr><th scope="row">六边速滑<\/th>.*?<\/tr>/s)[0];
    assert.match(slide, /13\.3 秒 \/ 25\.5 秒 \/ 37\.8 秒/);
    assert.match(slide, /P25 \/ P50 \/ P75/);
    assert.match(slide, /中位数 25\.5</);

    const remote = new DatabaseSync(join(directory, 'online.sqlite'));
    remote.exec(schema);
    add(remote, 1, '75+', 'computer');
    remote.close();
    assert.match(page(), /快照更新于/);
    assert.match(page(), /全部年龄段 · 1 份/);
    assert.match(page('source=local'), /全部年龄段 · 51 份/);
  } finally {
    db.close();
    rmSync(directory, {recursive: true, force: true});
  }
});
