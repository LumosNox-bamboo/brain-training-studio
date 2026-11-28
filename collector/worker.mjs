import protocol from '../docs/study-form.js';

const {STUDY_FORM, STUDY_AGES, STUDY_DEVICES} = protocol;
const MAX_BYTES = 8192;
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const receiptPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readSubmission(request) {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(MAX_BYTES);
  let size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    if (size + value.length > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, size);
    size += value.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
}

function validate(submission) {
  if (!submission || submission.form !== STUDY_FORM.code || typeof submission.receipt !== 'string'
    || !receiptPattern.test(submission.receipt) || !STUDY_AGES.includes(submission.age)
    || typeof submission.device !== 'string' || !Object.hasOwn(STUDY_DEVICES, submission.device)
    || submission.consent !== true || !nonnegative(submission.pauses)
    || !Array.isArray(submission.rounds) || submission.rounds.length !== STUDY_FORM.items.length) return null;

  const rounds = [];
  for (const [i, item] of STUDY_FORM.items.entries()) {
    const round = submission.rounds[i];
    const hasMoves = item.task === 'slide' || item.task === 'gcd';
    if (!round || round.task !== item.task || round.seed !== item.seed
      || typeof round.correct !== 'boolean' || typeof round.skip !== 'boolean' || (round.correct && round.skip)
      || !nonnegative(round.ms)
      || (hasMoves && !nonnegative(round.moves))
      || (item.task === 'gcd' && !nonnegative(round.errors))
      || (hasMoves && !round.skip && (!round.correct || !round.moves))
      || (round.interrupted === true && (item.task !== 'flash' || !round.skip))) return null;
    rounds.push({
      question: i + 1,
      task: item.task,
      correct: round.correct,
      skipped: round.skip,
      ms: round.ms,
      moves: hasMoves ? round.moves : null,
      invalid_pairs: item.task === 'gcd' ? round.errors : null,
      interrupted: round.interrupted === true,
    });
  }
  return rounds;
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/submit') return new Response(null, {status: 404});
    const origin = request.headers.get('origin');
    if (origin !== env.STUDY_ORIGIN) return new Response(null, {status: 403});
    const headers = {'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store', Vary: 'Origin'};
    const respond = (status, body) => Response.json(body, {status, headers});
    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers: {
        ...headers, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type',
      }});
    }
    if (request.method !== 'POST') return respond(405, {ok: false});
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return respond(415, {ok: false});

    let submission;
    try {
      submission = await readSubmission(request);
    } catch {
      return respond(400, {ok: false});
    }
    const rounds = validate(submission);
    if (!rounds) return respond(400, {ok: false});
    try {
      await env.RESULTS.prepare(`INSERT INTO submissions (form, receipt, age_band, device, pauses, rounds_json)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(form, receipt) DO NOTHING`)
        .bind(STUDY_FORM.code, submission.receipt.toLowerCase(), submission.age, submission.device,
          submission.pauses, JSON.stringify(rounds)).run();
      return respond(200, {ok: true});
    } catch {
      return respond(503, {ok: false});
    }
  },
};
