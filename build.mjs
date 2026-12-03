import {readFile, writeFile} from 'node:fs/promises';

const read = file => readFile(new URL('./docs/' + file, import.meta.url), 'utf8');
const [html, styles, course, puzzles, studyForm, app] = await Promise.all(
  ['index.html', 'style.css', 'course.js', 'puzzles.js', 'study-form.js', 'app.js'].map(read),
);
const standalone = html
  .replace(/^  <link rel="stylesheet" href="style\.css(?:\?[^"]*)?">$/m, () => '<style>\n' + styles + '\n</style>')
  .replace(/^  <script defer src=".+"><\/script>\n/gm, '')
  .replace('</body>', () => '<script>\n' + [course, puzzles, studyForm, app].join('\n') + '\n</script>\n</body>');
await writeFile(new URL('./开始训练.html', import.meta.url), standalone);
