// Rubik's Cube solver for make.fun (rubiks-cube-solver-01-run-20261206).
//
// A Kociemba two-phase solver, written from scratch for this entry. Phase 1 drives
// the cube into the subgroup <U, D, R2, L2, F2, B2> (all corners and edges oriented,
// slice edges on the slice); phase 2 solves inside that subgroup. Both phases are
// iterative-deepening searches (IDA*) guided by pruning tables that are built at
// start-up by breadth-first search from the solved state, so the repository ships
// no lookup tables at all. The search budget is counted in nodes, never in wall
// time, so two runs of the program produce byte-identical output.
//
// The cube facts used here (facelet order, corner/edge numbering, the six face
// turns as cubie permutations) are the standard Kociemba cubie model, the same
// one every two-phase implementation uses; the coordinates, the tables and the
// search driver below are this entry's own code.
//
// Coordinates (all read off the cubie state):
//   twist  0..2186  corner orientation, base 3 over the first seven corners
//   flip   0..2047  edge orientation, base 2 over the first eleven edges
//   slice  0..11879 the four slice edges (FR, FL, BL, BR) among the 12 edge slots,
//                   combination x 24 + permutation; combination = which slots they
//                   sit in (0..494), permutation = their order (0..23). The slice
//                   edges sit on their home slots exactly when combination is 494.
//   corner6 0..20159 six corners (URF..DLF) among the eight corner slots
//   edge6   0..20159 six U/D edges (UR..DF) among the eight U/D slots
//   edge3a  0..1319  edges UR, UF, UL among the twelve edge slots
//   edge3b  0..1319  edges UB, DR, DF among the twelve edge slots
//   parity  0..1     corner permutation parity

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR. A facelet index is 9 * face + position - 1,
// faces in U, R, F, D, L, B order, nine facelets each read row by row.
const fl = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)],
  [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)],
  [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)],
  [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)],
  [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)],
  [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)],
  [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)],
  [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six quarter turns, clockwise as seen looking at the face. Each entry
// says where every cubie goes (cp / ep) and how its orientation changes
// (co mod 3 / eo mod 2). A move number is face * 3 + power, power 0 a quarter
// turn, 1 a half turn, 2 a counter-clockwise quarter turn.
const TURNS = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  // Compose this cube with a turn, corners only / edges only.
  turnCorners(t) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = t.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + t.co[to]) % 3;
    }
    this.cp = cp;
    this.co = co;
  }
  turnEdges(t) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = t.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + t.eo[to]) % 2;
    }
    this.ep = ep;
    this.eo = eo;
  }

  // Apply move number m (face * 3 + power) to the whole cube.
  turn(m) {
    const t = TURNS[(m / 3) | 0];
    const times = (m % 3) + 1;
    for (let k = 0; k < times; k++) {
      this.turnCorners(t);
      this.turnEdges(t);
    }
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    }
    return out.join('');
  }

  // The cube a 54-letter facelet string names, or null when it names none.
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ------------------------------------------------------------------ combinatorics
// A k-subset of n slots is ranked by the colex order: for sorted positions
// p[0] < ... < p[k-1], rank = sum_j C(p[j], j+1). A permutation of k distinct
// values is ranked by its Lehmer code. A coordinate is rank * k! + lehmer.

const cnk = (n, k) => {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) {
    s = (s * (n - i)) / (i + 1);
  }
  return s;
};
const fact = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};

// Positions (sorted ascending) of the k tracked cubies, from a full permutation.
function trackedPositions(perm, lo, hi, n) {
  const pos = [];
  for (let i = 0; i < n; i++) if (perm[i] >= lo && perm[i] <= hi) pos.push(i);
  return pos;
}
// Colex rank of sorted positions p[0..k-1] among n slots.
function combRank(p) {
  let r = 0;
  for (let j = 0; j < p.length; j++) r += cnk(p[j], j + 1);
  return r;
}
// Sorted positions of colex rank r (k of n).
function combUnrank(r, n, k) {
  const p = new Array(k);
  let x = k - 1;
  for (let j = n - 1; j >= 0 && x >= 0; j--) {
    const c = cnk(j, x + 1);
    if (r >= c) {
      p[x] = j;
      r -= c;
      x--;
    }
  }
  return p;
}
// Lehmer code of seq (a permutation of 0..k-1, in position order).
function permRank(seq) {
  const k = seq.length;
  let r = 0;
  for (let j = 0; j < k; j++) {
    let smaller = 0;
    for (let t = j + 1; t < k; t++) if (seq[t] < seq[j]) smaller++;
    r += smaller * fact(k - 1 - j);
  }
  return r;
}
// The permutation of 0..k-1 with Lehmer code r.
function permUnrank(r, k) {
  const avail = Array.from({ length: k }, (_, i) => i);
  const seq = new Array(k);
  for (let j = 0; j < k; j++) {
    const f = fact(k - 1 - j);
    const q = (r / f) | 0;
    r -= q * f;
    seq[j] = avail.splice(q, 1)[0];
  }
  return seq;
}

// ------------------------------------------------------------------ coordinates
// Each coordinate has get(cube) and set(cube, value); set writes the tracked
// cubies from the value and fills the rest in home order, orientations zero.

function twistGet(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + c.co[i];
  return v;
}
function twistSet(c, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = v % 3;
    parity += c.co[i];
    v = (v / 3) | 0;
  }
  c.co[7] = (3 - (parity % 3)) % 3;
  for (let i = 0; i < 8; i++) c.cp[i] = i;
}
function flipGet(c) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i];
  return v;
}
function flipSet(c, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = v % 2;
    parity += c.eo[i];
    v = (v / 2) | 0;
  }
  c.eo[11] = parity % 2;
  for (let i = 0; i < 12; i++) c.ep[i] = i;
}

// A coordinate for k tracked cubies (values lo..hi) among n slots:
// value = combRank(positions) * k! + permRank(order in position order).
function subsetGet(perm, lo, hi, n) {
  const k = hi - lo + 1;
  const pos = trackedPositions(perm, lo, hi, n);
  const seq = pos.map((p) => perm[p] - lo);
  return combRank(pos) * fact(k) + permRank(seq);
}
function subsetSet(perm, lo, hi, n, v) {
  const k = hi - lo + 1;
  const comb = (v / fact(k)) | 0;
  const order = permUnrank(v % fact(k), k);
  const pos = combUnrank(comb, n, k);
  for (let i = 0; i < n; i++) perm[i] = -1;
  for (let j = 0; j < k; j++) perm[pos[j]] = lo + order[j];
  // Fill the untracked slots with the remaining cubies, in home order.
  const used = new Set();
  for (let j = 0; j < k; j++) used.add(lo + order[j]);
  const rest = [];
  for (let i = 0; i < n; i++) if (!used.has(i)) rest.push(i);
  let r = 0;
  for (let i = 0; i < n; i++) if (perm[i] === -1) perm[i] = rest[r++];
  return perm;
}

const sliceGet = (c) => subsetGet(c.ep, 8, 11, 12); // 0..11879; /24 = combination
const sliceSet = (c, v) => {
  subsetSet(c.ep, 8, 11, 12, v);
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
};
const corner6Get = (c) => subsetGet(c.cp, 0, 5, 8); // 0..20159
const corner6Set = (c, v) => {
  subsetSet(c.cp, 0, 5, 8, v);
  for (let i = 0; i < 8; i++) c.co[i] = 0;
};
// Six U/D edges among the eight U/D slots (valid only inside the subgroup).
const edge6Get = (c) => subsetGet(c.ep, 0, 5, 8); // 0..20159
const edge6Set = (c, v) => {
  subsetSet(c.ep, 0, 5, 8, v);
  c.ep[8] = 8; c.ep[9] = 9; c.ep[10] = 10; c.ep[11] = 11;
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
};
const edge3aGet = (c) => subsetGet(c.ep, 0, 2, 12); // 0..1319
const edge3aSet = (c, v) => {
  subsetSet(c.ep, 0, 2, 12, v);
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
};
const edge3bGet = (c) => subsetGet(c.ep, 3, 5, 12); // 0..1319
const edge3bSet = (c, v) => {
  subsetSet(c.ep, 3, 5, 12, v);
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
};

const cornerParity = (c) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};

// ------------------------------------------------------------------ tables
// All tables are built once at start-up; the repository ships none of them.
// A move table is built by setting a cube to each coordinate value in turn,
// turning it, and reading the coordinate back. Turns are applied cumulatively
// (a fourth quarter turn restores the cube), so no cube is ever allocated
// inside the loop.

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 11880;
const N_SLICE_COMB = 495;
const N_SLICE_PERM = 24;
const SLICE_HOME = 494; // combination of the slice slots {8,9,10,11}
const N_CORNER6 = 20160;
const N_EDGE6 = 20160;
const N_EDGE3 = 1320;

// Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
// Moves allowed after a move of face f: never the same face twice, and
// opposite faces only in the order U D, R L, F B (UD and DU are one move pair).
function allowedAfter(last) {
  const out = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6) {
      for (let p = 0; p < 3; p++) out.push(face * 3 + p);
    } else if (face !== last && face !== last - 3) {
      for (let p = 0; p < 3; p++) out.push(face * 3 + p);
    }
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => allowedAfter(last));
const NEXT2 = Array.from({ length: 7 }, (_, last) =>
  MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)),
);
// Quarter turns flip corner parity, half turns do not.
const parityAfter = (parity, m) => (m % 3 === 1 ? parity : parity ^ 1);

function buildMoveTable(size, set, get, corners) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  for (let i = 0; i < size; i++) {
    set(cube, i);
    for (let face = 0; face < 6; face++) {
      for (let p = 0; p < 3; p++) {
        if (corners) cube.turnCorners(TURNS[face]);
        else cube.turnEdges(TURNS[face]);
        table[i * 18 + face * 3 + p] = get(cube);
      }
      if (corners) cube.turnCorners(TURNS[face]);
      else cube.turnEdges(TURNS[face]);
    }
  }
  return table;
}

// Breadth-first distances from the start state, over the given moves.
// `next(state, move)` must return the neighbouring state, or -1 when the
// move leaves the coordinate's domain.
function buildPruningTable(size, moves, next, start) {
  const table = new Uint8Array(size).fill(255);
  table[start] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 1;
  queue[0] = start;
  while (head < tail) {
    const s = queue[head++];
    const d = table[s];
    for (const m of moves) {
      const t = next(s, m);
      if (t >= 0 && table[t] === 255) {
        table[t] = d + 1;
        queue[tail++] = t;
      }
    }
  }
  return table;
}

function buildTables() {
  const T = {};
  // Move tables. The edge6 table is only meaningful for phase-2 moves: a
  // quarter turn of R, F, L or B can carry a U/D edge onto a slice slot, where
  // the coordinate is undefined; those entries stay -1 and are never read.
  T.twist = buildMoveTable(N_TWIST, twistSet, twistGet, true);
  T.flip = buildMoveTable(N_FLIP, flipSet, flipGet, false);
  T.slice = buildMoveTable(N_SLICE, sliceSet, sliceGet, false);
  T.corner6 = buildMoveTable(N_CORNER6, corner6Set, corner6Get, true);
  T.edge3a = buildMoveTable(N_EDGE3, edge3aSet, edge3aGet, false);
  T.edge3b = buildMoveTable(N_EDGE3, edge3bSet, edge3bGet, false);
  T.edge6 = new Int32Array(N_EDGE6 * 18).fill(-1);
  {
    const cube = new Cube();
    for (let i = 0; i < N_EDGE6; i++) {
      edge6Set(cube, i);
      for (const m of MOVES2) {
        const save = cube.ep.slice();
        const saveEo = cube.eo.slice();
        cube.turn(m);
        // Valid while every U/D slot still holds a U/D edge (0..7): a
        // slice edge (8..11) on a U/D slot would leave the coordinate's
        // domain. Phase-2 moves never do that, but the check is the guard.
        let ok = true;
        for (let s = 0; s < 8; s++) if (cube.ep[s] > 7) { ok = false; break; }
        if (ok) T.edge6[i * 18 + m] = edge6Get(cube);
        cube.ep = save;
        cube.eo = saveEo;
      }
    }
  }
  const allMoves = Array.from({ length: 18 }, (_, m) => m);
  // Phase 1: (orientation, slice combination). The slice combination after a
  // move depends only on the combination before it, so the move is evaluated
  // at permutation 0. The solved state's combination is SLICE_HOME (494).
  T.sliceFlip = buildPruningTable(N_FLIP * N_SLICE_COMB, allMoves, (i, m) => {
    const flip = (i / N_SLICE_COMB) | 0;
    const comb = i % N_SLICE_COMB;
    return T.flip[flip * 18 + m] * N_SLICE_COMB + ((T.slice[comb * 24 * 18 + m] / 24) | 0);
  }, SLICE_HOME);
  T.sliceTwist = buildPruningTable(N_TWIST * N_SLICE_COMB, allMoves, (i, m) => {
    const twist = (i / N_SLICE_COMB) | 0;
    const comb = i % N_SLICE_COMB;
    return T.twist[twist * 18 + m] * N_SLICE_COMB + ((T.slice[comb * 24 * 18 + m] / 24) | 0);
  }, SLICE_HOME);
  // Phase 2: (coordinate, slice permutation, parity). The slice permutation
  // after a move is read off the full slice table at the home combination.
  const slicePermAfter = (perm, m) => T.slice[(SLICE_HOME * 24 + perm) * 18 + m] % 24;
  T.sliceCorner6 = buildPruningTable(N_CORNER6 * N_SLICE_PERM * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % N_SLICE_PERM;
    const c = ((i / 2 / N_SLICE_PERM) | 0);
    return (T.corner6[c * 18 + m] * N_SLICE_PERM + slicePermAfter(perm, m)) * 2 + parityAfter(parity, m);
  }, 0);
  T.sliceEdge6 = buildPruningTable(N_EDGE6 * N_SLICE_PERM * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % N_SLICE_PERM;
    const c = ((i / 2 / N_SLICE_PERM) | 0);
    const next = T.edge6[c * 18 + m];
    if (next < 0) return -1;
    return (next * N_SLICE_PERM + slicePermAfter(perm, m)) * 2 + parityAfter(parity, m);
  }, 0);
  return T;
}

// ------------------------------------------------------------------ the search
// One call of solve() runs the two-phase IDA* search for a cube: phase 1 by
// iterative deepening to the subgroup, then phase 2 inside it. It keeps the
// shortest solution found within `budget` search nodes and returns it (or null
// when the budget runs out before any solution). `bestLen` may start below
// maxLength + 1 to search only for strictly shorter solutions. Nodes are
// counted in the shared counter, so the caller can bound the whole run.

function solveCube(T, cube, maxLength, budget, counter, initBestLen) {
  // The budget is relative to the counter's value when this call starts:
  // the counter is shared across cubes, so the comparison must use the
  // difference, not the absolute value.
  const startN = counter.n;
  const flip0 = flipGet(cube);
  const twist0 = twistGet(cube);
  const slice0 = sliceGet(cube);
  const sliceComb0 = (slice0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const corner60 = corner6Get(cube);
  const edge3a0 = edge3aGet(cube);
  const edge3b0 = edge3bGet(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = initBestLen ?? maxLength + 1;
  let stop = false;

  const dist1 = (flip, twist, comb) =>
    Math.max(T.sliceFlip[flip * N_SLICE_COMB + comb], T.sliceTwist[twist * N_SLICE_COMB + comb]);
  const dist2 = (edge6, corner6, perm, parity) =>
    Math.max(
      T.sliceEdge6[(edge6 * N_SLICE_PERM + perm) * 2 + parity],
      T.sliceCorner6[(corner6 * N_SLICE_PERM + perm) * 2 + parity],
    );

  // The edge6 coordinate of a subgroup state, from the two edge3 coordinates
  // after the phase-1 moves: -1 when the two triples share a slot.
  function mergeEdge6(a, b) {
    const posA = combUnrank((a / 6) | 0, 12, 3);
    const ordA = permUnrank(a % 6, 3);
    const posB = combUnrank((b / 6) | 0, 12, 3);
    const ordB = permUnrank(b % 6, 3);
    const ep = new Array(8).fill(-1);
    for (let j = 0; j < 3; j++) {
      if (posA[j] >= 8 || posB[j] >= 8) return -1;
      if (ep[posA[j]] !== -1 || ep[posB[j]] !== -1) return -1;
      ep[posA[j]] = ordA[j];
      ep[posB[j]] = 3 + ordB[j];
    }
    const pos = [];
    const seq = [];
    for (let s = 0; s < 8; s++) if (ep[s] !== -1) { pos.push(s); seq.push(ep[s]); }
    return combRank(pos) * 720 + permRank(seq);
  }

  function phase2(depth, togo, edge6, corner6, slice, parity, last) {
    // Count a node before doing its work; stop exactly at the budget so a
    // call never consumes more than `budget` nodes in total.
    if (counter.n - startN >= budget) {
      stop = true;
      return false;
    }
    counter.n++;
    if (togo === 0) return dist2(edge6, corner6, slice, parity) === 0;
    if (dist2(edge6, corner6, slice, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      const e6 = T.edge6[edge6 * 18 + m];
      if (e6 < 0) continue;
      if (
        phase2(
          depth + 1,
          togo - 1,
          e6,
          T.corner6[corner6 * 18 + m],
          T.slice[(SLICE_HOME * 24 + slice) * 18 + m] % 24,
          parityAfter(parity, m),
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let corner6 = corner60;
    let slice = slice0;
    let parity = parity0;
    let a = edge3a0;
    let b = edge3b0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      corner6 = T.corner6[corner6 * 18 + m];
      slice = T.slice[slice * 18 + m];
      parity = parityAfter(parity, m);
      a = T.edge3a[a * 18 + m];
      b = T.edge3b[b * 18 + m];
    }
    const edge6 = mergeEdge6(a, b);
    if (edge6 < 0) return;
    const perm = slice % 24;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edge6, corner6, perm, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, edge6, corner6, perm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, comb, last) {
    if (counter.n - startN >= budget) {
      stop = true;
      return;
    }
    counter.n++;
    if (togo === 0) {
      // A phase-1 solution whose last move is itself a phase-2 move is found
      // again with a shorter phase 1, so it is skipped here.
      if (dist1(flip, twist, comb) === 0 && (depth === 0 || !MOVES2.includes(path[depth - 1]))) {
        startPhase2(depth);
      }
      return;
    }
    if (dist1(flip, twist, comb) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(
        depth + 1,
        togo - 1,
        T.flip[flip * 18 + m],
        T.twist[twist * 18 + m],
        (T.slice[comb * 24 * 18 + m] / 24) | 0,
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, sliceComb0, 6);
  }
  return best;
}

// ------------------------------------------------------------------ driver
// Work budgets, in search nodes. The whole run is bounded by the global cap,
// so even a much slower grader stays inside the 60-second wall; the numbers
// below land the practice set at roughly half a minute on this machine.
const GLOBAL_NODE_CAP = 600_000_000;
const MAIN_BUDGET = 45_000_000;
const EXTRA_BUDGET = 150_000_000;
const EXTRA_MAX_CUBES = 2;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const T = buildTables();
const counter = { n: 0 };
const ids = readdirSync(I).sort();
const results = new Map();

for (const id of ids) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  // Main pass: keep improving while the budget lasts.
  let best = solveCube(T, cube, 22, Math.min(MAIN_BUDGET, GLOBAL_NODE_CAP - counter.n), counter, undefined);
  if (best === null) {
    // No solution inside the budget (never seen in practice): fall back to
    // the first solution the search finds, whatever it costs.
    best = solveCube(T, cube, 22, Infinity, counter, undefined);
  }
  results.set(id, best);
}

// Extra pass: the longest solutions get one more large-budget round each,
// worst first, while the global cap allows. Shorter is always kept.
let extraLeft = EXTRA_MAX_CUBES;
const worstFirst = [...ids].sort((a, b) => {
  const la = results.get(a)?.length ?? 99;
  const lb = results.get(b)?.length ?? 99;
  return lb - la;
});
for (const id of worstFirst) {
  if (extraLeft <= 0) break;
  const best = results.get(id);
  if (best === null || best.length < 21) continue;
  // Run with whatever headroom the global cap still allows, even if it is
  // slightly less than the full extra budget; skip only when it is too
  // small to be useful.
  const extraBudget = Math.min(EXTRA_BUDGET, GLOBAL_NODE_CAP - counter.n);
  if (extraBudget < 10_000_000) break;
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  const better = solveCube(T, cube, 22, extraBudget, counter, best.length);
  if (better !== null && better.length < best.length) results.set(id, better);
  extraLeft--;
}

for (const id of ids) {
  const moves = results.get(id) ?? [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}



