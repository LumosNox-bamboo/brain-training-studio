import {createServer} from 'node:http';
import {mkdir, readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import worker from './worker.mjs';
import {renderStats} from './stats.mjs';

const origin = 'http://127.0.0.1:4173';
const data = new URL('../norm-data/', import.meta.url);
await mkdir(data, {recursive: true, mode: 0o700});
const db = new DatabaseSync(fileURLToPath(new URL('local.sqlite', data)));
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'submissions'").get()) {
  db.exec(await readFile(new URL('./migrations/0001_submissions.sql', import.meta.url), 'utf8'));
}

const env = {
  STUDY_ORIGIN: origin,
  RESULTS: {prepare: sql => ({bind: (...values) => ({run: () => db.prepare(sql).run(...values)})})},
};
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ...['course.js', 'puzzles.js', 'study-form.js', 'app.js'].map(name => ['/' + name, [name, 'text/javascript']]),
]);

createServer(async (incoming, outgoing) => {
  try {
    if (incoming.headers.host !== new URL(origin).host) return outgoing.writeHead(403).end();
    const url = new URL(incoming.url, origin);
    if (url.pathname === '/stats' && incoming.method === 'GET') {
      const page = renderStats(db, new URL('online.sqlite', data), url.searchParams);
      return outgoing.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "frame-ancestors 'none'"}).end(page);
    }
    if (url.pathname === '/stats.css' && incoming.method === 'GET') {
      const css = await readFile(new URL('./stats.css', import.meta.url));
      return outgoing.writeHead(200, {'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store'}).end(css);
    }
    if (url.pathname === '/submit') {
      const request = new Request(url, {method: incoming.method, headers: incoming.headers,
        ...(incoming.method === 'POST' ? {body: Readable.toWeb(incoming), duplex: 'half'} : {})});
      const response = await worker.fetch(request, env);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      return outgoing.end(Buffer.from(await response.arrayBuffer()));
    }
    const file = files.get(url.pathname);
    if (!file || !['GET', 'HEAD'].includes(incoming.method)) return outgoing.writeHead(404).end();
    const [name, type] = file;
    const body = await readFile(new URL('../docs/' + name, import.meta.url));
    outgoing.writeHead(200, {'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store'});
    outgoing.end(incoming.method === 'HEAD' ? undefined : body);
  } catch {
    outgoing.writeHead(500).end();
  }
}).listen(4173, '127.0.0.1', () => console.log('本地固定卷 ' + origin + '/?study=A1\n本地统计 ' + origin + '/stats'));
