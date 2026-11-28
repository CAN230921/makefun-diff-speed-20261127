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
  // An ID's position is one-based. Zero means absent and -1 means repeated.
  const oldPositions = new Int32Array(a.length);
  const newPositions = new Int32Array(a.length);
  for (let i = first; i < endOld; i++) {
    const x = i - first;
    if (i === oldText.bare) {
      a[x] = -3;
      continue;
    }
    const token = oldText.tokens[i];
    let id = ids.get(token);
    if (id === undefined) {
      id = ids.size + 1;
      ids.set(token, id);
      oldPositions[id] = x + 1;
    } else {
      oldPositions[id] = -1;
    }
    a[x] = id;
  }
  // Reuse an ID only when the expected old line matches exactly.
  let oldGuess = first;
  const oldLimit = oldText.bare < 0 ? endOld : Math.min(endOld, oldText.bare);
  for (let j = first; j < endNew; j++) {
    const y = j - first;
    const token = newText.tokens[j];
    if (j === newText.bare) {
      b[y] = oldText.bare >= first && oldText.tokens[oldText.bare] === token ? -3 : 0;
      continue;
    }
    let id;
    if (oldGuess < oldLimit && oldText.tokens[oldGuess] === token) {
      id = a[oldGuess - first];
      oldGuess++;
    } else {
      id = ids.get(token);
      if (id === undefined) continue;
      if (oldPositions[id] > 0) oldGuess = first + oldPositions[id];
    }
    b[y] = id;
    newPositions[id] = newPositions[id] === 0 ? y + 1 : -1;
  }
  // Distinct sentinels stop the equality scan at either end. ID zero
  // appears only on the new side and means no match in the old text.
  a[a.length - 1] = -1;
  b[b.length - 1] = -2;
  return { a, b, oldPositions, newPositions };
}

// Fingerprints select a bucket. Only exact string equality selects an ID.
function findBucket(token, tokens, first, table, mask) {
  const n = token.length;
  let key = n;
  if (n !== 0) {
    key ^= token.charCodeAt(n >>> 2) << 8;
    key ^= token.charCodeAt(n >>> 1) << 16;
    key ^= token.charCodeAt(n - 1 - (n >>> 3)) << 24;
  }
  const hash = Math.imul(key, 0x9e3779b1);
  let at = (hash ^ (hash >>> 16)) & mask;
  for (let probes = 0; probes < 32; probes++) {
    const representative = table[at];
    if (representative === 0 || tokens[first + representative - 1] === token) return at;
    at = (at + 1) & mask;
  }
  return -1;
}

function encodeHashed(oldText, newText, first, endOld, endNew) {
  const n = endOld - first;
  if (n < 256 || n > 1_000_000) return encode(oldText, newText, first, endOld, endNew);
  const capacity = 1 << (32 - Math.clz32(n * 2 - 1));
  const table = new Uint32Array(capacity);
  const mask = capacity - 1;
  const a = new Int32Array(n + 1);
  const b = new Int32Array(endNew - first + 1);
  const oldPositions = new Int32Array(n + 1);
  const newPositions = new Int32Array(n + 1);
  const oldTokens = oldText.tokens;
  const newTokens = newText.tokens;
  for (let i = first; i < endOld; i++) {
    const x = i - first;
    if (i === oldText.bare) {
      a[x] = -3;
      continue;
    }
    const bucket = findBucket(oldTokens[i], oldTokens, first, table, mask);
    if (bucket < 0) return encode(oldText, newText, first, endOld, endNew);
    const representative = table[bucket];
    if (representative === 0) {
      const id = x + 1;
      table[bucket] = x + 1;
      a[x] = id;
      oldPositions[id] = x + 1;
    } else {
      const id = representative;
      a[x] = id;
      oldPositions[id] = -1;
    }
  }
  let oldGuess = first;
  const oldLimit = oldText.bare < 0 ? endOld : Math.min(endOld, oldText.bare);
  for (let j = first; j < endNew; j++) {
    const y = j - first;
    const token = newTokens[j];
    if (j === newText.bare) {
      b[y] = oldText.bare >= first && oldTokens[oldText.bare] === token ? -3 : 0;
      continue;
    }
    let id;
    if (oldGuess < oldLimit && oldTokens[oldGuess] === token) {
      id = a[oldGuess - first];
      oldGuess++;
    } else {
      const bucket = findBucket(token, oldTokens, first, table, mask);
      if (bucket < 0 || table[bucket] === 0) continue;
      id = table[bucket];
      if (oldPositions[id] > 0) oldGuess = first + oldPositions[id];
    }
    b[y] = id;
    newPositions[id] = newPositions[id] === 0 ? y + 1 : -1;
  }
  a[n] = -1;
  b[b.length - 1] = -2;
  return { a, b, oldPositions, newPositions };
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
function fullBudget(a, b, n, m, oldPositions, newPositions) {
  const tails = new Int32Array(Math.min(n, m));
  const tailPositions = new Int32Array(tails.length);
  const previous = new Int32Array(n);
  let size = 0;
  for (let x = 0; x < n; x++) {
    const id = a[x];
    if (id <= 0 || oldPositions[id] < 1 || newPositions[id] < 1) continue;
    const y = newPositions[id];
    let low = 0;
    let high = size;
    if (size > 0 && tailPositions[size - 1] < y) low = size;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (tailPositions[mid] < y) low = mid + 1;
      else high = mid;
    }
    previous[x] = low === 0 ? -1 : tails[low - 1];
    tails[low] = x;
    tailPositions[low] = y;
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

function editBudget(a, b, n, m, oldPositions, newPositions) {
  // The local monotone matches construct a valid upper bound. The
  // canonical forward search independently selects the actual edits.
  const lookahead = 96;
  let x = 0;
  let y = 0;
  let cost = 0;
  const costLimit = Math.max(256, (n + m) / 8);
  for (;;) {
    while (a[x] === b[y]) {
      x++;
      y++;
    }
    if (x === n || y === m) break;
    if (cost > costLimit) return fullBudget(a, b, n, m, oldPositions, newPositions);
    let best = lookahead;
    let anchorX = -1;
    let anchorY = -1;
    for (let i = x; i < n && i - x < best; i++) {
      const id = a[i];
      if (id <= 0 || oldPositions[id] <= 0 || newPositions[id] <= 0) continue;
      const j = newPositions[id] - 1;
      const gap = i - x + j - y;
      if (j >= y && gap < best) {
        best = gap;
        anchorX = i;
        anchorY = j;
      }
    }
    if (anchorX === -1) {
      if (n - x + m - y <= lookahead) {
        cost += gapCost(a, b, x, y, n, m);
        x = n;
        y = m;
        break;
      }
      return fullBudget(a, b, n, m, oldPositions, newPositions);
    }
    cost += gapCost(a, b, x, y, anchorX, anchorY);
    x = anchorX + 1;
    y = anchorY + 1;
  }
  const budget = cost + n - x + m - y;
  if (budget > costLimit) return fullBudget(a, b, n, m, oldPositions, newPositions);
  return { budget, oldPositions, newPositions };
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

function projectReversed(tokens, forced, sentinel) {
  const n = tokens.length - 1;
  const reduced = new Int32Array(n - forced[0] + 1);
  let end = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (forced[i] === forced[i + 1]) reduced[end++] = tokens[i];
  }
  reduced[end] = sentinel;
  return reduced;
}

// Remove provably forced edits and compute a reverse reachability frontier
// in the smaller problem. Every feasible full path projects to a feasible
// path here. The reverse frontier is only a lower bound on suffix cost;
// the original forward search still chooses every edit in the result.
function reverseReachability(a, b, mustDelete, mustInsert, budget) {
  const forced = mustDelete[0] + mustInsert[0];
  const reducedBudget = budget - forced;
  const n = a.length - 1 - mustDelete[0];
  const m = b.length - 1 - mustInsert[0];
  const goal = n - m;
  const maxDelete = (reducedBudget + goal) / 2;
  const maxInsert = (reducedBudget - goal) / 2;
  const slots = (maxDelete + 1) * (maxInsert + 1);
  if (a.length < 257 || b.length < 257 || forced * 3 < budget || slots > 1_800_000) return null;

  const old = projectReversed(a, mustDelete, -1);
  const neu = projectReversed(b, mustInsert, -2);
  const Position = n < 65535 ? Uint16Array : Uint32Array;
  // A flat row stores x + 1 for each diagonal and a zero at each edge.
  // Clipping at either file end makes revisiting a point possible in
  // two edits, so each wave needs only its immediate neighbors.
  const reachable = new Position(slots + (reducedBudget + 1) * 2);
  const lowAt = new Int32Array(reducedBudget + 1);
  const highAt = new Int32Array(reducedBudget + 1);
  const startAt = new Int32Array(reducedBudget + 1);
  let begin = 0;
  while (old[begin] === neu[begin]) begin++;
  reachable[1] = begin + 1;
  startAt[0] = 1;

  let next = 3;
  let distance = begin === n && n === m ? 0 : reducedBudget;
  for (let d = 1; d <= distance; d++) {
    const remaining = reducedBudget - d;
    const low = Math.max(-d, goal - remaining);
    const high = Math.min(d, goal + remaining);
    lowAt[d] = low;
    highAt[d] = high;
    startAt[d] = ++next;
    let parent = startAt[d - 1] + ((low - 1 - lowAt[d - 1]) >> 1);
    let left = reachable[parent];
    for (let k = low; k <= high; k += 2, parent++) {
      const right = reachable[parent + 1];
      let x = left;
      if (right > x + 1) x = right - 1;
      const bound = k < goal ? m + k : n;
      if (x > bound) x = bound;
      let y = x - k;
      while (old[x] === neu[y]) {
        x++;
        y++;
      }
      reachable[next++] = x + 1;
      left = right;
    }
    if (goal >= low && goal <= high && reachable[startAt[d] + ((goal - low) >>> 1)] === n + 1) {
      distance = d;
    }
    next++;
  }
  return { reachable, lowAt, highAt, startAt, distance: distance + forced };
}

function search(a, b, guide) {
  const n = a.length - 1;
  const m = b.length - 1;
  const goal = n - m;
  const { budget: upperBudget, oldPositions, newPositions } = guide;
  // No path of this length can spend more edits of either kind.
  const maxDelete = (upperBudget + goal) / 2;
  const maxInsert = (upperBudget - goal) / 2;
  const mustDelete = forcedEdits(a, newPositions, -maxDelete, maxInsert);
  const mustInsert = forcedEdits(b, oldPositions, -maxInsert, maxDelete);
  const reverse = reverseReachability(a, b, mustDelete, mustInsert, upperBudget);
  // Every optimum must delete the forced lines. Conversely an optimum
  // in the projection expands into a full script by restoring those edits.
  const budget = reverse?.distance ?? upperBudget;
  const reachable = reverse?.reachable;
  const lowAt = reverse?.lowAt;
  const highAt = reverse?.highAt;
  const startAt = reverse?.startAt;
  const TraceRow = n < 65535 ? Uint16Array : Uint32Array;

  // Each row stores x + 1 on its diagonals. Zero denotes an absent path;
  // one zero pad on each end covers both neighbors of the next wave.
  const cellsMax = ((budget + goal) / 2 + 1) * ((budget - goal) / 2 + 1) + 2 * (budget + 1);
  let trace = new TraceRow(Math.min(cellsMax, Math.max(1024, 12 * (budget + 1))));
  const starts = new Int32Array(budget + 1);
  const lows = new Int32Array(budget + 1);
  trace[1] = 1;
  starts[0] = 1;
  let next = 3;
  let previousLow = 0;
  let previousHigh = 0;
  for (let d = 1; d <= budget; d++) {
    const remaining = budget - d;
    const low = Math.max(previousLow - 1, goal - remaining);
    const high = Math.min(previousHigh + 1, goal + remaining);
    const after = next + ((high - low) >> 1) + 3;
    if (after > trace.length) {
      const grown = new TraceRow(Math.min(cellsMax, Math.max(after, 2 * trace.length)));
      grown.set(trace);
      trace = grown;
    }
    let parent = starts[d - 1] + ((low - lows[d - 1] - 1) >> 1);
    const start = next + 1;
    starts[d] = start;
    lows[d] = low;
    let deletionsLeft = (remaining + goal - low) / 2;
    let insertionsLeft = remaining - deletionsLeft;
    let nextLow = high + 2;
    let nextHigh = low - 2;
    for (let k = low, i = start; k <= high; k += 2, i++, parent++, deletionsLeft--, insertionsLeft++) {
      const left = trace[parent];
      const right = trace[parent + 1];
      const del = left > 0 && left <= n ? left : -1;
      const ins = right - k <= m + 1 ? right - 1 : -1;
      let x = del >= ins ? del : ins;
      let y = x - k;
      // A matching step cannot reduce these counts: the lines counted
      // here have no partner on any diagonal allowed by the budget.
      if (x < 0) continue;
      const forcedDelete = mustDelete[x];
      const forcedInsert = mustInsert[y];
      if (forcedDelete > deletionsLeft || forcedInsert > insertionsLeft) continue;
      if (reachable) {
        // Prune only when even the projected suffix exceeds the budget.
        // A farther endpoint on this diagonal cannot worsen suffix distance.
        const reducedRemaining = remaining - forcedDelete - forcedInsert;
        const oldSuffix = n - x - forcedDelete;
        const newSuffix = m - y - forcedInsert;
        const reverseDiagonal = oldSuffix - newSuffix;
        const lowReverse = lowAt[reducedRemaining];
        if (reverseDiagonal < lowReverse || reverseDiagonal > highAt[reducedRemaining]) continue;
        if (reachable[startAt[reducedRemaining] + ((reverseDiagonal - lowReverse) >>> 1)] <= oldSuffix) continue;
      }
      while (a[x] === b[y]) {
        x++;
        y++;
      }
      if (nextLow > k) nextLow = k;
      nextHigh = k;
      trace[i] = x + 1;
      if (x === n && y === m) return recover(trace, starts, lows, d, n, m);
    }
    next = after;
    previousLow = nextLow;
    previousHigh = nextHigh;
  }
  throw new Error('The edit search did not reach the final diagonal');
}

function recover(trace, starts, lows, depth, n, m) {
  const changes = [];
  let group;
  let x = n;
  let y = m;
  for (let d = depth; d > 0; d--) {
    const k = x - y;
    const index = starts[d - 1] + ((k - lows[d - 1] - 1) >> 1);
    const left = trace[index];
    const right = trace[index + 1];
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
      for (; x < oldAt; x++) out.push('=', a[x], '\n');
      deleted += endX - oldAt;
      inserted += endY - newAt;
      for (; x < endX; x++) out.push('-', a[x], x === oldText.bare ? '\n%\n' : '\n');
      for (let t = newAt; t < endY; t++) out.push('+', b[t], t === newText.bare ? '\n%\n' : '\n');
    }
    for (; x < oldEnd; x++) out.push('=', a[x], x === oldText.bare ? '\n%\n' : '\n');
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
  const encoded = encodeHashed(oldText, newText, first, endX, endY);
  if (!encoded.b.subarray(0, middleNew).some(id => id !== 0)) {
    return render(oldText, newText, replacement, first);
  }
  const { oldPositions, newPositions } = encoded;
  const guide = editBudget(encoded.a, encoded.b, middleOld, middleNew, oldPositions, newPositions);
  return render(oldText, newText, search(encoded.a, encoded.b, guide), first);
}
