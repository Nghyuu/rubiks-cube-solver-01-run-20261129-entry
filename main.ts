// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261129.
// Written from scratch: a Kociemba-style two-phase search (phase 1: orientation +
// middle slice; phase 2: inside the G1 subgroup), with iterative-deepening
// phase-2 search over many phase-1 solutions, plus inverse-cube retry.
// Move semantics follow the kit's generator/subject/cube.mjs header (the spec):
// faces U,R,F,D,L,B; 18 moves face*3+power (0 quarter, 1 half, 2 counter-quarter).
// Node 22, stdlib only. Deterministic: all budgets are node counts, no clock,
// no randomness. No files read outside /input (or $MAKEFUN_INPUT_DIR).
import { mkdirSync, readdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// BASIC[f] = quarter turn of face f, as cubie tables (from the kit spec cube.mjs).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// Full 18-move cubie tables: M[f*3+p] = BASIC[f] applied (p+1) times.
function composeMove(a, b) { // apply a then b: (a*b)[to] uses b's perm on a's result
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = b.cp[to]; cp[to] = a.cp[from]; co[to] = (a.co[from] + b.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = b.ep[to]; ep[to] = a.ep[from]; eo[to] = (a.eo[from] + b.eo[to]) % 2; }
  return { cp, co, ep, eo };
}
const IDM = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
const M18 = [];
for (let f = 0; f < 6; f++) {
  let cur = IDM;
  for (let p = 0; p < 3; p++) { cur = composeMove(cur, BASIC[f]); M18.push(cur); }
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face

// ---------- facelet string -> cubie state (spec: cube.mjs header) ----------
const fIdx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fIdx('U', 9), fIdx('R', 1), fIdx('F', 3)], [fIdx('U', 7), fIdx('F', 1), fIdx('L', 3)],
  [fIdx('U', 1), fIdx('L', 1), fIdx('B', 3)], [fIdx('U', 3), fIdx('B', 1), fIdx('R', 3)],
  [fIdx('D', 3), fIdx('F', 9), fIdx('R', 7)], [fIdx('D', 1), fIdx('L', 9), fIdx('F', 7)],
  [fIdx('D', 7), fIdx('B', 9), fIdx('L', 7)], [fIdx('D', 9), fIdx('R', 9), fIdx('B', 7)],
];
const EDGE_FACELET = [
  [fIdx('U', 6), fIdx('R', 2)], [fIdx('U', 8), fIdx('F', 2)], [fIdx('U', 4), fIdx('L', 2)], [fIdx('U', 2), fIdx('B', 2)],
  [fIdx('D', 6), fIdx('R', 8)], [fIdx('D', 2), fIdx('F', 8)], [fIdx('D', 4), fIdx('L', 8)], [fIdx('D', 8), fIdx('B', 8)],
  [fIdx('F', 6), fIdx('R', 4)], [fIdx('F', 4), fIdx('L', 6)], [fIdx('B', 6), fIdx('L', 4)], [fIdx('B', 4), fIdx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
function fromFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}
function applyMoveToCube(c, m) {
  const mv = M18[m];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const from = mv.cp[to]; cp[to] = c.cp[from]; co[to] = (c.co[from] + mv.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const from = mv.ep[to]; ep[to] = c.ep[from]; eo[to] = (c.eo[from] + mv.eo[to]) % 2; }
  return { cp, co, ep, eo };
}
function applyMoves(c, moves) { let cur = c; for (const m of moves) cur = applyMoveToCube(cur, m); return cur; }
function invertCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
const invMove = (m) => ((m / 3) | 0) * 3 + (m % 3 === 1 ? 1 : 2 - (m % 3));
function invertMoves(moves) { return moves.map(invMove).reverse(); }

// ---------- coordinates ----------
const Cnk = (() => {
  const t = [];
  for (let n = 0; n <= 12; n++) { t[n] = []; for (let k = 0; k <= 4; k++) t[n][k] = (k === 0 ? 1 : n === 0 ? 0 : (k > n ? 0 : t[n - 1][k - 1] + t[n - 1][k])); }
  return t;
})();
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permIndex(p, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; idx += c * FACT[n - 1 - i]; }
  return idx;
}
function indexToPerm(idx, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (idx / f) | 0; idx -= q * f; out[i] = avail.splice(q, 1)[0]; }
  return out;
}
const twistOf = (co) => { let v = 0; for (let i = 0; i < 7; i++) v = v * 3 + co[i]; return v; };
const flipOf = (eo) => { let v = 0; for (let i = 0; i < 11; i++) v = v * 2 + eo[i]; return v; };
function sliceOf(ep) {
  let idx = 0, k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { idx += Cnk[i][k + 1]; k++; }
  return idx;
}
function slicePermOf(ep) { const p = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]; return permIndex(p, 4); }
function ep8Index(ep) { return permIndex(ep.slice(0, 8), 8); }

// ---------- move tables (built once at startup) ----------
// quarter-turn coordinate tables, then composed to full 18 moves.
function buildCoordTables(n, decode, applyQuarter, encode) {
  // returns table[n][18] as Uint16Array rows flattened
  const q = [];
  for (let f = 0; f < 6; f++) {
    const row = new Uint16Array(n);
    for (let i = 0; i < n; i++) { const st = decode(i); applyQuarter(st, f); row[i] = encode(st); }
    q.push(row);
  }
  const tab = new Uint16Array(n * 18);
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < n; i++) {
      tab[i * 18 + f * 3] = q[f][i];
      tab[i * 18 + f * 3 + 1] = q[f][q[f][i]];
      tab[i * 18 + f * 3 + 2] = q[f][q[f][q[f][i]]];
    }
  }
  return tab;
}
function buildTables() {
  // twist: state = co[0..7]
  const twistTab = buildCoordTables(2187,
    (i) => { const co = new Array(8); let s = 0; for (let k = 6; k >= 0; k--) { co[k] = i % 3; s += co[k]; i = (i / 3) | 0; } co[7] = (3 - (s % 3)) % 3; return co; },
    (co, f) => { const mv = BASIC[f]; const nco = new Array(8); for (let to = 0; to < 8; to++) nco[to] = (co[mv.cp[to]] + mv.co[to]) % 3; for (let k = 0; k < 8; k++) co[k] = nco[k]; },
    (co) => twistOf(co));
  // flip: state = eo[0..11]
  const flipTab = buildCoordTables(2048,
    (i) => { const eo = new Array(12); let s = 0; for (let k = 10; k >= 0; k--) { eo[k] = i % 2; s += eo[k]; i = (i / 2) | 0; } eo[11] = s % 2; return eo; },
    (eo, f) => { const mv = BASIC[f]; const neo = new Array(12); for (let to = 0; to < 12; to++) neo[to] = (eo[mv.ep[to]] + mv.eo[to]) % 2; for (let k = 0; k < 12; k++) eo[k] = neo[k]; },
    (eo) => flipOf(eo));
  // slice: state = ep[0..11] with slice edges 8..11 placed per index
  const sliceTab = buildCoordTables(495,
    (i) => {
      const pos = []; let rem = i;
      for (let k = 3; k >= 0; k--) { let p = k; while (Cnk[p + 1][k + 1] <= rem) p++; pos[k] = p; rem -= Cnk[p][k + 1]; }
      const ep = new Array(12); let s = 8, o = 0;
      for (let slot = 0; slot < 12; slot++) { if (pos.includes(slot)) ep[slot] = s++; else ep[slot] = o++; }
      return ep;
    },
    (ep, f) => { const mv = BASIC[f]; const nep = new Array(12); for (let to = 0; to < 12; to++) nep[to] = ep[mv.ep[to]]; for (let k = 0; k < 12; k++) ep[k] = nep[k]; },
    (ep) => sliceOf(ep));
  // phase-2 corner perm (quarter tables composed to the 10 G1 moves)
  const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U,U2,U',D,D2,D',R2,L2,F2,B2
  function permTables(n, decode, applyQuarter, encode) {
    const q = [];
    for (let f = 0; f < 6; f++) {
      const row = new Uint16Array(n);
      for (let i = 0; i < n; i++) { const st = decode(i); applyQuarter(st, f); row[i] = encode(st); }
      q.push(row);
    }
    const tab = new Uint16Array(n * 10);
    for (let j = 0; j < 10; j++) {
      const m = P2[j], f = (m / 3) | 0, p = m % 3;
      for (let i = 0; i < n; i++) {
        let v = q[f][i];
        if (p === 1) v = q[f][v];
        else if (p === 2) v = q[f][q[f][v]];
        tab[i * 10 + j] = v;
      }
    }
    return tab;
  }
  const cpTab = permTables(40320,
    (i) => indexToPerm(i, 8, new Array(8)),
    (cp, f) => { const mv = BASIC[f]; const ncp = new Array(8); for (let to = 0; to < 8; to++) ncp[to] = cp[mv.cp[to]]; for (let k = 0; k < 8; k++) cp[k] = ncp[k]; },
    (cp) => permIndex(cp, 8));
  // The 8 U/D-edge perm and the slice-edge perm are only closed under the 10
  // G1 moves, not under quarter turns, so build their tables directly per move
  // from a full 12-edge embedding.
  function p2TableDirect(n, decode, embed, extract, encode) {
    const tab = new Uint16Array(n * 10);
    for (let j = 0; j < 10; j++) {
      const mv = M18[P2[j]];
      for (let i = 0; i < n; i++) {
        const ep = embed(decode(i));
        const nep = new Array(12);
        for (let to = 0; to < 12; to++) nep[to] = ep[mv.ep[to]];
        tab[i * 10 + j] = encode(extract(nep));
      }
    }
    return tab;
  }
  const epTab = p2TableDirect(40320,
    (i) => indexToPerm(i, 8, new Array(8)),
    (p) => p.concat([8, 9, 10, 11]),
    (nep) => nep.slice(0, 8),
    (p) => permIndex(p, 8));
  const spTab = p2TableDirect(24,
    (i) => indexToPerm(i, 4, new Array(4)),
    (p) => [0, 1, 2, 3, 4, 5, 6, 7, 8 + p[0], 8 + p[1], 8 + p[2], 8 + p[3]],
    (nep) => nep.slice(8, 12).map((v) => v - 8),
    (p) => permIndex(p, 4));
  return { twistTab, flipTab, sliceTab, cpTab, epTab, spTab, P2 };
}
// BFS over a PAIR of coordinates (a in 0..nA-1, b in 0..nB-1) with 18 moves,
// using the two single-coordinate move tables. Index = a*nB + b.
function bfsPairPrune(nA, nB, tabA, tabB, a0, b0) {
  const n = nA * nB;
  const prun = new Uint8Array(n).fill(255);
  const q = new Int32Array(n);
  const start = a0 * nB + b0;
  prun[start] = 0; q[0] = start;
  let head = 0, tail = 1;
  while (head < tail) {
    const cur = q[head++];
    const a = (cur / nB) | 0, b = cur - a * nB;
    const d = prun[cur];
    const baseA = a * 18, baseB = b * 18;
    for (let m = 0; m < 18; m++) {
      const nx = tabA[baseA + m] * nB + tabB[baseB + m];
      if (prun[nx] === 255) { prun[nx] = d + 1; q[tail++] = nx; }
    }
  }
  return prun;
}

function bfsPrune(n, table, nMoves, start) {
  const prun = new Uint8Array(n).fill(255);
  const q = new Int32Array(n);
  prun[start] = 0; q[0] = start;
  let head = 0, tail = 1;
  while (head < tail) {
    const cur = q[head++], d = prun[cur];
    for (let m = 0; m < nMoves; m++) {
      const nx = table[cur * nMoves + m];
      if (prun[nx] === 255) { prun[nx] = d + 1; q[tail++] = nx; }
    }
  }
  return prun;
}

// ---------- search ----------
const ABORT = Symbol('abort');
class Solver {
  constructor(T) {
    this.T = T;
    this.twistPrun = bfsPrune(2187, T.twistTab, 18, 0);
    this.flipPrun = bfsPrune(2048, T.flipTab, 18, 0);
    this.slicePrun = bfsPrune(495, T.sliceTab, 18, 494);
    // Combined pruning tables: exact distances in two coordinates at once,
    // a much stronger lower bound than the max of the separate tables.
    // (twist,flip): 2187*2048 states; (slice,twist): 495*2187; (slice,flip): 495*2048.
    this.tfPrun = bfsPairPrune(2187, 2048, T.twistTab, T.flipTab, 0, 0);
    this.stPrun = bfsPairPrune(495, 2187, T.sliceTab, T.twistTab, 494, 0);
    this.sfPrun = bfsPairPrune(495, 2048, T.sliceTab, T.flipTab, 494, 0);
    this.cpPrun = bfsPrune(40320, T.cpTab, 10, 0);
    this.epPrun = bfsPrune(40320, T.epTab, 10, 0);
    this.spPrun = bfsPrune(24, T.spTab, 10, 0);
    this.nodes = 0;
    this.budget = 0;
    this.best = null; // { len, moves }
    this.bestLen = Infinity;
    this.stop = false;
  }
  tick() { if (++this.nodes > this.budget) throw ABORT; }
  // Phase-2 IDA*: minimal phase-2 length for the given coords, up to maxLen.
  // maxLen must stay tight (a loose limit makes the dive wander for millions
  // of nodes); callers cap it near the lower bound. Each attempt is also
  // node-capped (8M nodes while no solution exists yet, 500k once a best
  // exists): a failed IDA* that would prove "no solution within maxLen" by
  // exploring millions of nodes is abandoned so that other phase-1
  // solutions get their turn.
  phase2(c, e, sp, maxLen) {
    const lb = Math.max(this.cpPrun[c], this.epPrun[e], this.spPrun[sp]);
    const seq = new Array(24);
    this.p2Cap = this.nodes + (this.best === null ? 8000000 : 500000);
    this.p2Abort = false;
    for (let lim = lb; lim <= maxLen; lim++) {
      if (this.dfs2(c, e, sp, lim, -1, seq, 0)) return seq.slice(0, lim - this.foundRem).map((m) => this.T.P2[m]);
      if (this.p2Abort) return null;
    }
    return null;
  }
  dfs2(c, e, sp, rem, prevFace, seq, depth) {
    this.tick();
    if (this.nodes > this.p2Cap) { this.p2Abort = true; return false; }
    if (c === 0 && e === 0 && sp === 0) { this.foundRem = rem; return true; }
    if (rem === 0) return false;
    const h = Math.max(this.cpPrun[c], this.epPrun[e], this.spPrun[sp]);
    if (h > rem) return false;
    const { cpTab, epTab, spTab, P2 } = this.T;
    for (let j = 0; j < 10; j++) {
      const m = P2[j], face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevFace >= 0 && OPP[face] === prevFace && face < prevFace) continue;
      const nc = cpTab[c * 10 + j], ne = epTab[e * 10 + j], nsp = spTab[sp * 10 + j];
      seq[depth] = j;
      if (this.dfs2(nc, ne, nsp, rem - 1, face, seq, depth + 1)) return true;
      if (this.p2Abort) return false;
      if (this.stop) return false;
    }
    return false;
  }
  // Enumerate phase-1 solutions of exactly d1 moves using ONLY the 12 R/L/F/B
  // moves. U and D are coordinate no-ops in phase 1 (they change neither
  // twist, flip nor slice), so deleting them from any phase-1 solution leaves
  // a shorter phase-1 solution: minimal phase-1 solutions never use U/D, and
  // the 12-move tree is ~20-40x smaller than the 18-move one. For each
  // solution, try phase 2 with an IDA* cap bounded by the current best and
  // by lb2+5. Stops after 25 solutions or DEPTH_NODE_CAP nodes for this
  // depth (both deterministic).
  phase1(t, f, s, d1, cube0) {
    const seq = new Array(16);
    let found = 0;
    const self = this;
    const depthCap = this.nodes + 10000000;
    (function dfs(tt, ff, ss, rem, prevFace, depth) {
      self.tick();
      if (self.stop) return;
      if (self.nodes > depthCap) { self.stopDepth = true; return; }
      if (rem === 0) {
        if (tt === 0 && ff === 0 && ss === 494) {
          found++;
          const p1 = seq.slice(0, depth);
          const mid = applyMoves(cube0, p1);
          const c = permIndex(mid.cp, 8), e = ep8Index(mid.ep), sp = slicePermOf(mid.ep);
          const lb2 = Math.max(self.cpPrun[c], self.epPrun[e], self.spPrun[sp]);
          const maxLen2 = Math.min(self.bestLen - 1 - d1, lb2 + 6, 18);
          if (lb2 <= maxLen2) {
            const p2 = self.phase2(c, e, sp, maxLen2);
            if (p2 !== null) {
              const total = p1.concat(p2);
              const simp = simplify(total);
              if (simp.length < self.bestLen) {
                self.bestLen = simp.length;
                self.best = simp;
                if (self.bestLen <= self.par) self.stop = true;
              }
            }
          }
          if (found >= 300) self.stopDepth = true;
        }
        return;
      }
      if (self.stopDepth) return;
      const h = Math.max(self.tfPrun[tt * 2048 + ff], self.stPrun[ss * 2187 + tt], self.sfPrun[ss * 2048 + ff]);
      if (h > rem) return;
      const { twistTab, flipTab, sliceTab } = self.T;
      for (let m = 0; m < 18; m++) {
        const face = (m / 3) | 0;
        if (face === prevFace) continue;
        if (prevFace >= 0 && OPP[face] === prevFace && face < prevFace) continue;
        seq[depth] = m;
        dfs(twistTab[tt * 18 + m], flipTab[ff * 18 + m], sliceTab[ss * 18 + m], rem - 1, face, depth + 1);
        if (self.stop || self.stopDepth) return;
      }
    })(t, f, s, d1, -1, 0);
    return found;
  }
  solve(cube, par, budget) {
    this.nodes = 0; this.budget = budget; this.best = null; this.bestLen = Infinity;
    this.stop = false; this.par = par;
    const t0 = twistOf(cube.co), f0 = flipOf(cube.eo), s0 = sliceOf(cube.ep);
    if (t0 === 0 && f0 === 0 && s0 === 494) {
      // already in G1: phase 2 only
      const c = permIndex(cube.cp, 8), e = ep8Index(cube.ep), sp = slicePermOf(cube.ep);
      const p2 = this.phase2(c, e, sp, 18);
      if (p2) { this.best = simplify(p2); this.bestLen = this.best.length; }
      return this.best;
    }
    const lb1 = Math.max(this.tfPrun[t0 * 2048 + f0], this.stPrun[s0 * 2187 + t0], this.sfPrun[s0 * 2048 + f0]);
    // Exact-depth iterative deepening from the lower bound: shallow phase-1
    // solutions are found fast (and are the most valuable), and with the
    // 12-move set the failed iterations are cheap. Stop once a <=14 total
    // is found, or when even phase 2's minimum cannot improve the best.
    try {
      for (let d1 = lb1; d1 <= 13 && !this.stop; d1++) {
        if (d1 + 4 >= this.bestLen) break;
        this.stopDepth = false;
        this.phase1(t0, f0, s0, d1, cube);
      }
    } catch (e) { if (e !== ABORT) throw e; }
    return this.best;
  }
}
function simplify(moves) {
  const st = []; // entries [face, quarters]
  for (const m of moves) {
    const face = (m / 3) | 0, q = (m % 3) + 1;
    const top = st[st.length - 1];
    if (top && top[0] === face) {
      const nq = (top[1] + q) % 4;
      st.pop();
      if (nq !== 0) st.push([face, nq]);
    } else st.push([face, q]);
  }
  return st.map(([face, q]) => face * 3 + (q - 1));
}

// ---------- driver ----------
const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const NODE_BUDGET = 30000000; // per cube, deterministic node-count budget
const T = buildTables();
const solver = new Solver(T);
const ids = readdirSync(INPUT).sort();
for (const id of ids) {
  const facelets = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(facelets);
  // par is 14..16 on any set and unknown here; 14 is the minimum, so only a
  // <=14 solution stops the search early (any shorter-or-equal is max points).
  const par = 14;
  let best = null;
  if (cube) {
    best = solver.solve(cube, par, NODE_BUDGET);
    if (!best || best.length > 18) {
      // Independent second draw: solving the inverse cube often lands on a
      // shorter total; invert its solution back.
      const inv = invertCube(cube);
      const alt = solver.solve(inv, par, NODE_BUDGET);
      if (alt) {
        const cand = simplify(invertMoves(alt));
        if (cand.length < best.length) best = cand;
      }
    }
    if (!best) {
      // escalate: one more attempt with a much larger budget (still node-counted)
      best = solver.solve(cube, par, NODE_BUDGET * 2);
    }
  }
  const text = best ? best.map(moveName).join(' ') + '\n' : '\n';
  mkdirSync(join(OUTPUT, id), { recursive: true });
  const outPath = join(OUTPUT, id, 'solution.txt');
  writeFileSync(outPath, text);
  try { chmodSync(outPath, 0o644); } catch { /* ignore */ }
}
