function rngFrom(seed) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), x | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const integer = (rnd, low, high) => low + Math.floor(rnd() * (high - low + 1));
const choose = (rnd, items) => items[integer(rnd, 0, items.length - 1)];
const indices = n => Array.from({length: n}, (_, i) => i);
const same = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
const swap = (items, a, b) => { [items[a], items[b]] = [items[b], items[a]]; };

function shuffle(rnd, items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) swap(copy, i, integer(rnd, 0, i));
  return copy;
}

const CUBE = ['#f17783', '#f8b569', '#eadd75', '#74c997', '#709cdb', '#ddd8ee'];
const SIMILAR = ['#ffc2d0', '#d08037', '#beaa28', '#c5f6d6', '#b1cdf8', '#aa96c2'];
const INKS = [
  ['#f297d6', '●', '粉'],
  ['#75d6d2', '◆', '青'],
  ['#f5be71', '▲', '橙'],
  ['#b5a7fa', '■', '紫'],
  ['#c9d978', '✚', '绿'],
];

function makeWall(rnd, [n, count, near]) {
  const left = indices(n * n).map(() => integer(rnd, 0, 5));
  const answer = shuffle(rnd, indices(n * n)).slice(0, count).sort((a, b) => a - b);
  const right = [...left];
  for (const i of answer) right[i] = near ? left[i] + 6 : (left[i] + integer(rnd, 1, 5)) % 6;
  return {n, left, right, answer};
}

function makeFlash(rnd, [n, count, colors, exposure], scale) {
  const target = Array(n * n).fill(0);
  shuffle(rnd, indices(n * n)).slice(0, count).forEach((i, j) => { target[i] = 1 + j % colors; });
  return {n, count, colors, exposure: Math.round(exposure * scale / 100), target};
}

const hexBoards = new Map();

function hexBoard(size) {
  if (hexBoards.has(size)) return hexBoards.get(size);
  const valid = ([q, r]) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= size;
  const triangles = [];
  for (let r = -size; r < size; r++) {
    for (let q = -size; q < size; q++) {
      for (const vertices of [
        [[q, r], [q + 1, r], [q, r + 1]],
        [[q + 1, r + 1], [q, r + 1], [q + 1, r]],
      ]) {
        if (!vertices.every(valid)) continue;
        const points = vertices.map(([q, r]) => [((q + r / 2) / size + 1) * 50, (r / size + 1) * 50]);
        const center = points.reduce(([x, y], [a, b]) => [x + a / 3, y + b / 3], [0, 0]);
        triangles.push({vertices: vertices.map(v => v.join(',')), points, center});
      }
    }
  }

  triangles.sort((a, b) => a.center[1] - b.center[1] || a.center[0] - b.center[0]);
  const neighbors = triangles.map(({vertices}, i) => triangles.flatMap((triangle, j) =>
    i !== j && triangle.vertices.filter(v => vertices.includes(v)).length === 2 ? [j] : []));
  const target = triangles.map((_, i) => (i + 1) % triangles.length);
  const board = {triangles, neighbors, target};
  hexBoards.set(size, board);
  return board;
}

function makeSlide(rnd, [size, low, high]) {
  const {neighbors, target} = hexBoard(size);
  const board = [...target];
  const seen = new Set([board.join(',')]);
  const path = [board.indexOf(0)];
  const steps = integer(rnd, low, high);
  for (let i = 0; i < steps; i++) {
    const blank = path.at(-1);
    const next = shuffle(rnd, neighbors[blank]).find(position => {
      swap(board, blank, position);
      const visited = seen.has(board.join(','));
      swap(board, blank, position);
      return !visited;
    });
    if (next === undefined) break;
    swap(board, blank, next);
    path.push(next);
    seen.add(board.join(','));
  }
  return {size, board, solution: path.slice(0, -1).reverse()};
}

function slideStepReference(puzzle, completedMoves = Infinity) {
  const {target, neighbors} = hexBoard(puzzle.size);
  const upper = Math.min(puzzle.solution.length, completedMoves);
  const key = board => String.fromCharCode(...board);
  const searchSide = board => ({
    depth: 0,
    visited: new Map([[key(board), 0]]),
    frontier: [{board, blank: board.indexOf(0)}],
  });
  let front = searchSide(puzzle.board);
  let back = searchSide(target);
  while (front.depth + back.depth + 1 < upper) {
    if (front.frontier.length > back.frontier.length) [front, back] = [back, front];
    const next = [];
    const depth = front.depth + 1;
    for (const {board, blank} of front.frontier) {
      for (const position of neighbors[blank]) {
        const child = [...board];
        swap(child, blank, position);
        const id = key(child);
        if (front.visited.has(id)) continue;
        if (back.visited.has(id)) return {steps: depth + back.visited.get(id), proven: true};
        if (front.visited.size + back.visited.size >= 12000) return {steps: upper, proven: false};
        front.visited.set(id, depth);
        next.push({board: child, blank: position});
      }
    }
    front.depth = depth;
    front.frontier = next;
  }
  // The solution gives an upper bound. Disjoint complete search layers rule out every shorter length.
  return {steps: upper, proven: true};
}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

// Try each possible shared row or column, including the empty border.
function linkPath(board, rows, cols, a, b) {
  if (a === b) return null;
  const start = [Math.floor(a / cols), a % cols];
  const end = [Math.floor(b / cols), b % cols];
  function clear([r, c], [y, x]) {
    if (r !== y && c !== x) return false;
    const dr = Math.sign(y - r);
    const dc = Math.sign(x - c);
    while (r !== y || c !== x) {
      r += dr;
      c += dc;
      if (r < 0 || c < 0 || r >= rows || c >= cols) continue;
      const i = r * cols + c;
      if (i !== a && i !== b && board[i]) return false;
    }
    return true;
  }
  const [r, c] = start;
  const [y, x] = end;
  const routes = [[start, end], [start, [r, x], end], [start, [y, c], end]];
  for (let i = -1; i <= cols; i++) routes.push([start, [r, i], [y, i], end]);
  for (let i = -1; i <= rows; i++) routes.push([start, [i, c], [i, x], end]);
  return routes.find(route => route.every((point, i) => !i || clear(route[i - 1], point))) || null;
}

function reducePair(board, a, b) {
  const divisor = gcd(board[a], board[b]);
  if (divisor < 2) return null;
  const result = [...board];
  result[a] = board[a] === divisor ? 0 : board[a] / divisor;
  result[b] = board[b] === divisor ? 0 : board[b] / divisor;
  return result;
}

function makeGcd(rnd, [rows, cols, count, maximum]) {
  const board = Array(rows * cols).fill(0);
  const spots = indices(board.length);
  const factors = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const solution = [];
  let filled = 0;
  while (filled < count) {
    const empty = shuffle(rnd, spots.filter(i => !board[i]));
    const occupied = shuffle(rnd, spots.filter(i => board[i] && board[i] * 2 <= maximum));
    let pair;
    if (occupied.length && (count - filled === 1 || rnd() < .73)) {
      for (const a of empty) {
        const b = occupied.find(i => linkPath(board, rows, cols, a, i));
        if (b !== undefined) { pair = [a, b]; break; }
      }
    }
    if (!pair && count - filled >= 2) {
      for (const a of empty) {
        const b = empty.find(i => linkPath(board, rows, cols, a, i));
        if (b !== undefined) { pair = [a, b]; break; }
      }
    }
    if (!pair) return makeGcd(rnd, [rows, cols, count, maximum]);
    const [a, b] = pair;
    const factor = choose(rnd, factors.filter(n => n * Math.max(1, board[b]) <= maximum));
    filled += board[b] ? 1 : 2;
    board[a] = factor;
    board[b] = (board[b] || 1) * factor;
    solution.unshift([a, b]);
  }
  return {rows, cols, board, solution};
}

function gcdHint(board, puzzle) {
  let original = [...puzzle.board];
  for (const pair of puzzle.solution) {
    if (same(board, original)) return pair;
    original = reducePair(original, ...pair);
  }

  const seen = new Set();
  let inspected = 0;
  const deadline = performance.now() + 45;
  function search(current) {
    if (!current.some(Boolean)) return [];
    if (++inspected > 300 || performance.now() > deadline) return null;
    const key = current.join(',');
    if (seen.has(key)) return null;
    seen.add(key);
    const cells = indices(current.length).filter(i => current[i]);
    const options = cells.flatMap((a, i) => cells.slice(i + 1).flatMap(b => {
      const next = reducePair(current, a, b);
      return next && linkPath(current, puzzle.rows, puzzle.cols, a, b) ? [{a, b, next}] : [];
    }));
    options.sort((a, b) => b.next.filter(v => !v).length - a.next.filter(v => !v).length);
    for (const {a, b, next} of options) {
      const rest = search(next);
      if (rest) return [[a, b], ...rest];
      if (inspected > 300 || performance.now() > deadline) break;
    }
    return null;
  }
  return search(board)?.[0] ?? null;
}

function foldMoves(rows, cols) {
  return [
    ...indices(cols - 1).flatMap(i => [{axis: 'x', line: i + 1, side: -1}, {axis: 'x', line: i + 1, side: 1}]),
    ...indices(rows - 1).flatMap(i => [{axis: 'y', line: i + 1, side: -1}, {axis: 'y', line: i + 1, side: 1}]),
  ];
}

function foldPlacement(size, {line, side}) {
  const offset = side < 0 ? line : Math.min(0, 2 * line - size);
  const cells = indices(size).map(i => {
    const moving = side < 0 ? i < line : i >= line;
    return {moving, index: (moving ? 2 * line - 1 - i : i) - offset};
  });
  return {cells, size: Math.max(line, size - line)};
}

function foldCoordinates(sheet, operations) {
  const original = {x: indices(sheet.cols), y: indices(sheet.rows)};
  const sizes = {x: sheet.cols, y: sheet.rows};
  return operations.map(move => {
    const {axis, line} = move;
    const size = sizes[axis];
    const positions = original[axis];
    // A crease can pass through several original seams when layers overlap.
    const seams = positions.slice(0, -1).flatMap((position, i) => {
      const adjacent = positions[i + 1];
      return Math.min(position, adjacent) === line - 1 && Math.max(position, adjacent) === line ? [i + 1] : [];
    });
    const placement = foldPlacement(size, move);
    sizes[axis] = placement.size;
    original[axis] = positions.map(i => placement.cells[i].index);
    return {...move, size, originalLine: seams.length === 1 ? seams[0] : null};
  });
}

// Represent each cell by the colors currently visible from above and below.
function foldOnce(sheet, move) {
  const {rows, cols, front, back} = sheet;
  const {axis} = move;
  const placement = foldPlacement(axis === 'x' ? cols : rows, move);
  const newRows = axis === 'y' ? placement.size : rows;
  const newCols = axis === 'x' ? placement.size : cols;
  const positions = Array.from({length: newRows * newCols}, () => ({}));
  front.forEach((color, i) => {
    let r = Math.floor(i / cols);
    let c = i % cols;
    const {moving, index: to} = placement.cells[axis === 'x' ? c : r];
    if (axis === 'x') c = to;
    else r = to;
    const cell = positions[r * newCols + c];
    if (moving) cell.moving = [back[i], color];
    else cell.fixed = [color, back[i]];
  });
  return {
    rows: newRows, cols: newCols,
    front: positions.map(cell => (cell.moving || cell.fixed)[0]),
    back: positions.map(cell => (cell.fixed || cell.moving)[1]),
  };
}

function makeFold(rnd, [rows, cols, count, colors], level) {
  const sheet = {
    rows, cols,
    front: indices(rows * cols).map(() => integer(rnd, 1, colors)),
    back: indices(rows * cols).map(() => integer(rnd, 1, colors)),
  };
  const reverse = level >= 3 && rnd() < .52;
  function sequence() {
    const operations = [];
    const diagrams = [];
    let current = sheet;
    for (let i = 0; i < count; i++) {
      let moves = foldMoves(current.rows, current.cols).filter(move => {
        const size = move.axis === 'x' ? current.cols : current.rows;
        const reduced = Math.max(move.line, size - move.line);
        return reduced <= Math.ceil(size * .75) && current.rows * current.cols / size * reduced >= Math.max(2, (count - i) * 2);
      });
      if (level <= 1) {
        moves = moves.filter(move => {
          const size = move.axis === 'x' ? current.cols : current.rows;
          return level === 0 ? move.line * 2 === size : move.line * 2 !== size;
        });
      }
      const operation = choose(rnd, moves);
      current = foldOnce(current, operation);
      operations.push(operation);
      diagrams.push(current);
    }
    return {operations, diagrams, target: current};
  }

  const {operations, diagrams, target} = sequence();
  const answer = integer(rnd, 0, 3);
  let options;
  if (reverse) {
    options = [operations];
    const keys = new Set([JSON.stringify(operations)]);
    for (let i = 0; i < 80 && options.length < 4; i++) {
      const alternative = sequence();
      const key = JSON.stringify(alternative.operations);
      const matches = alternative.target.rows === target.rows && alternative.target.cols === target.cols
        && same(alternative.target.front, target.front);
      if (matches || keys.has(key)) continue;
      keys.add(key);
      options.push(alternative.operations);
    }
    if (options.length < 4) return makeFold(rnd, [rows, cols, count, colors], level);
  } else {
    options = [target.front];
    while (options.length < 4) {
      const face = [...target.front];
      shuffle(rnd, indices(face.length)).slice(0, integer(rnd, 1, Math.min(3, face.length))).forEach(i => {
        face[i] = (face[i] - 1 + integer(rnd, 1, colors - 1)) % colors + 1;
      });
      if (!options.some(option => same(face, option))) options.push(face);
    }
  }
  swap(options, 0, answer);
  return {sheet, operations, diagrams, target, answer, options, reverse};
}

function makePuzzle(task, level, seed, flashScale = 100) {
  const rnd = rngFrom(seed);
  const settings = TASKS.find(item => item.key === task).levels[level];
  switch (task) {
    case 'wall': return makeWall(rnd, settings);
    case 'flash': return makeFlash(rnd, settings, flashScale);
    case 'slide': return makeSlide(rnd, settings);
    case 'gcd': return makeGcd(rnd, settings);
    case 'fold': return makeFold(rnd, settings, level);
  }
}
