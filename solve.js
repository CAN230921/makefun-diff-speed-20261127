function lines(text) {
  const tokens = text.split('\n');
  const terminated = tokens[tokens.length - 1] === '';
  if (terminated) tokens.pop();
  return { tokens, bare: terminated ? -1 : tokens.length - 1 };
}

function encode(oldText, newText, first, endOld, endNew) {
  const a = new Int32Array(endOld - first + 1);
  const b = new Int32Array(endNew - first + 1);
  const ids = new Map();
  for (let i = first; i < endOld; i++) {
    if (i === oldText.bare) {
      a[i - first] = -3;
      continue;
    }
    const token = oldText.tokens[i];
    let id = ids.get(token);
    if (id === undefined) {
      id = ids.size + 1;
      ids.set(token, id);
    }
    a[i - first] = id;
  }
  for (let j = first; j < endNew; j++) {
    const token = newText.tokens[j];
    b[j - first] = j === newText.bare
      ? (oldText.bare >= first && oldText.tokens[oldText.bare] === token ? -3 : 0)
      : (ids.get(token) ?? 0);
  }
  // Distinct sentinels stop the equality scan at either end. ID zero
  // appears only on the new side and means no match in the old text.
  a[a.length - 1] = -1;
  b[b.length - 1] = -2;
  return { a, b, idCount: ids.size };
}

function gapCost(a, b, x, y, endX, endY) {
  while (x < endX && y < endY && a[endX - 1] === b[endY - 1]) {
    endX--;
    endY--;
  }
  while (x < endX && y < endY && a[x] === b[y]) {
    x++;
    y++;
  }
  const width = endY - y;
  const height = endX - x;
  if (width <= 32 && height <= 64 && width > 0 && height > 0) {
    // A bit marks where the LCS row increases. Subtracting the shifted
    // row updates all columns at once, including bit 31.
    let state = 0;
    for (let i = x; i < endX; i++) {
      let equal = 0;
      for (let j = y; j < endY; j++) {
        if (a[i] === b[j]) equal |= 1 << (j - y);
      }
      const possible = state | equal;
      state = possible & ~(possible - ((state << 1) | 1));
    }
    let common = 0;
    for (; state !== 0; state &= state - 1) common++;
    return width + height - 2 * common;
  }
  let cost = 0;
  while (x < endX && y < endY) {
    if (a[x] === b[y]) {
      x++;
      y++;
      continue;
    }
    if (x + 1 < endX && a[x + 1] === b[y]) {
      x++;
      cost++;
    } else if (y + 1 < endY && a[x] === b[y + 1]) {
      y++;
      cost++;
    } else {
      x++;
      y++;
      cost += 2;
    }
  }
  return cost + endX - x + endY - y;
}

// A monotone chain of unique matches gives a feasible path and an edit budget.
// The budget bounds the search diagonals without prescribing any match.
function editBudget(a, b, n, m, idCount) {
  const oldPositions = new Int32Array(idCount + 1);
  const newPositions = new Int32Array(idCount + 1);
  for (let x = 0; x < n; x++) {
    const id = a[x];
    if (id > 0) oldPositions[id] = oldPositions[id] === 0 ? x + 1 : -1;
  }
  for (let y = 0; y < m; y++) {
    const id = b[y];
    if (id > 0) newPositions[id] = newPositions[id] === 0 ? y + 1 : -1;
  }
  const tails = new Int32Array(Math.min(n, m));
  const previous = new Int32Array(n);
  let size = 0;
  for (let x = 0; x < n; x++) {
    const id = a[x];
    if (id <= 0 || oldPositions[id] < 1 || newPositions[id] < 1) continue;
    const y = newPositions[id];
    let low = 0;
    let high = size;
    if (size > 0 && newPositions[a[tails[size - 1]]] < y) low = size;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (newPositions[a[tails[mid]]] < y) low = mid + 1;
      else high = mid;
    }
    previous[x] = low === 0 ? -1 : tails[low - 1];
    tails[low] = x;
    if (low === size) size++;
  }
  let cost = 0;
  let endX = n;
  let endY = m;
  for (let x = size === 0 ? -1 : tails[size - 1]; x >= 0; x = previous[x]) {
    const y = newPositions[a[x]] - 1;
    cost += gapCost(a, b, x + 1, y + 1, endX, endY);
    endX = x;
    endY = y;
  }
  return {
    budget: cost + gapCost(a, b, 0, 0, endX, endY),
    oldPositions,
    newPositions,
  };
}

function forcedEdits(tokens, counterpart, minOffset, maxOffset) {
  const end = tokens.length - 1;
  const counts = new Uint32Array(tokens.length);
  let forced = 0;
  for (let i = end - 1; i >= 0; i--) {
    const id = tokens[i];
    if (id >= 0) {
      const match = counterpart[id];
      if (match === 0 || (match > 0 && (match - 1 < i + minOffset || match - 1 > i + maxOffset))) {
        forced++;
      }
    }
    counts[i] = forced;
  }
  return counts;
}

function search(a, b, guide) {
  const n = a.length - 1;
  const m = b.length - 1;
  const goal = n - m;
  const { budget, oldPositions, newPositions } = guide;
  // No path of this length can spend more edits of either kind.
  const maxDelete = (budget + goal) / 2;
  const maxInsert = (budget - goal) / 2;
  const mustDelete = forcedEdits(a, newPositions, -maxDelete, maxInsert);
  const mustInsert = forcedEdits(b, oldPositions, -maxInsert, maxDelete);
  const TraceRow = n < 65535 ? Uint16Array : Uint32Array;

  // Each row stores x + 1 on its diagonals. Zero denotes an absent path;
  // one zero pad on each end covers both neighbors of the next wave.
  let previous = new TraceRow(3);
  previous[1] = 1;
  const trace = [previous];
  const starts = [0];
  let previousLow = 0;
  let previousHigh = 0;
  for (let d = 1; d <= budget; d++) {
    const remaining = budget - d;
    const low = Math.max(previousLow - 1, goal - remaining);
    const high = Math.min(previousHigh + 1, goal + remaining);
    const row = new TraceRow((high - low) / 2 + 3);
    let parent = (low - starts[d - 1] + 1) / 2;
    trace.push(row);
    starts.push(low);
    let deletionsLeft = (remaining + goal - low) / 2;
    let insertionsLeft = remaining - deletionsLeft;
    let nextLow = high + 2;
    let nextHigh = low - 2;
    for (let k = low, i = 1; k <= high; k += 2, i++, parent++, deletionsLeft--, insertionsLeft++) {
      const left = previous[parent];
      const right = previous[parent + 1];
      const del = left > 0 && left <= n ? left : -1;
      const ins = right - k <= m + 1 ? right - 1 : -1;
      let x = del >= ins ? del : ins;
      let y = x - k;
      // A matching step cannot reduce these counts: the lines counted
      // here have no partner on any diagonal allowed by the budget.
      if (x < 0 || mustDelete[x] > deletionsLeft || mustInsert[y] > insertionsLeft) continue;
      while (a[x] === b[y]) {
        x++;
        y++;
      }
      if (nextLow > k) nextLow = k;
      nextHigh = k;
      row[i] = x + 1;
      if (x === n && y === m) return recover(trace, starts, n, m);
    }
    previous = row;
    previousLow = nextLow;
    previousHigh = nextHigh;
  }
  throw new Error('The edit search did not reach the final diagonal');
}

function recover(trace, starts, n, m) {
  const changes = [];
  let group;
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const k = x - y;
    const index = (k - starts[d - 1] + 1) / 2;
    const left = trace[d - 1][index];
    const right = trace[d - 1][index + 1];
    const canDelete = left > 0 && left <= n;
    const canInsert = right > 0 && right - k <= m + 1;
    const insert = canInsert && (!canDelete || right - 1 > left) ? 1 : 0;
    const parent = k + 2 * insert - 1;
    const beforeX = (insert ? right : left) - 1;
    const beforeY = beforeX - parent;
    const endsX = beforeX + 1 - insert;
    const endsY = beforeY + insert;
    if (group === undefined || endsX !== x) {
      group = { x: beforeX, y: beforeY, endX: endsX, endY: endsY };
      changes.push(group);
    } else {
      group.x = beforeX;
      group.y = beforeY;
    }
    x = beforeX;
    y = beforeY;
  }
  return changes.reverse();
}

function header(n, m, hunks, deleted, inserted) {
  return `makefun-diff/1 old=${n} new=${m} hunks=${hunks} deleted=${deleted} inserted=${inserted}\n`;
}

function render(oldText, newText, changes, first) {
  const a = oldText.tokens;
  const b = newText.tokens;
  const out = [''];
  let hunks = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < changes.length;) {
    const head = changes[i];
    let j = i + 1;
    while (j < changes.length && changes[j].x - changes[j - 1].endX <= 6) j++;
    const tail = changes[j - 1];
    const before = Math.min(3, head.x + first);
    const after = Math.min(3, a.length - first - tail.endX);
    let x = head.x + first - before;
    const y = head.y + first - before;
    const oldEnd = tail.endX + first + after;
    const newEnd = tail.endY + first + after;
    hunks++;
    out.push(`@ ${x + 1} ${oldEnd - x} ${y + 1} ${newEnd - y}\n`);
    for (; i < j; i++) {
      const change = changes[i];
      const oldAt = change.x + first;
      const newAt = change.y + first;
      const endX = change.endX + first;
      const endY = change.endY + first;
      for (; x < oldAt; x++) out.push('=' + a[x] + '\n');
      deleted += endX - oldAt;
      inserted += endY - newAt;
      for (; x < endX; x++) out.push('-' + a[x] + (x === oldText.bare ? '\n%\n' : '\n'));
      for (let t = newAt; t < endY; t++) out.push('+' + b[t] + (t === newText.bare ? '\n%\n' : '\n'));
    }
    for (; x < oldEnd; x++) out.push('=' + a[x] + (x === oldText.bare ? '\n%\n' : '\n'));
  }
  out[0] = header(a.length, b.length, hunks, deleted, inserted);
  return out.join('');
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = lines(input.old);
  if (input.old === input.new) {
    const count = oldText.tokens.length;
    return header(count, count, 0, 0, 0);
  }
  const newText = lines(input.new);
  const a = oldText.tokens;
  const b = newText.tokens;
  const n = a.length;
  const m = b.length;
  let first = 0;
  const shortest = Math.min(n, m);
  while (first < shortest && a[first] === b[first]
    && (first === oldText.bare) === (first === newText.bare)) first++;

  let endX = n;
  let endY = m;
  while (endX > first && endY > first && a[endX - 1] === b[endY - 1]
    && (endX - 1 === oldText.bare) === (endY - 1 === newText.bare)) {
    endX--;
    endY--;
  }
  const middleOld = endX - first;
  const middleNew = endY - first;
  const replacement = [{ x: 0, y: 0, endX: middleOld, endY: middleNew }];
  if (middleOld === 0 || middleNew === 0) return render(oldText, newText, replacement, first);
  const encoded = encode(oldText, newText, first, endX, endY);
  if (!encoded.b.subarray(0, middleNew).some(id => id !== 0)) {
    return render(oldText, newText, replacement, first);
  }
  const guide = editBudget(encoded.a, encoded.b, middleOld, middleNew, encoded.idCount);
  return render(oldText, newText, search(encoded.a, encoded.b, guide), first);
}
