import {readFile, writeFile} from 'node:fs/promises';

const read = file => readFile(new URL('./docs/' + file, import.meta.url), 'utf8');
const [html, styles, course, puzzles, app] = await Promise.all(
  ['index.html', 'style.css', 'course.js', 'puzzles.js', 'app.js'].map(read),
);
const standalone = html
  .replace('  <link rel="stylesheet" href="style.css">', () => '<style>\n' + styles + '\n</style>')
  .replace(/^  <script defer src=".+"><\/script>\n/gm, '')
  .replace('</body>', () => '<script>\n' + [course, puzzles, app].join('\n') + '\n</script>\n</body>');
await writeFile(new URL('./开始训练.html', import.meta.url), standalone);
