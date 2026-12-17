/**
 * Aggregated Bulletproof prover matching XRPLF/mpt-crypto bulletproof_aggregated.c
 * m=1 → 688 bytes, m=2 → 754 bytes.
 */
import {
  type Bytes,
  type Pt,
  addMod,
  concat,
  generatorVector,
  hGenerator,
  intOf,
  invMod,
  isZero,
  mulMod,
  msm,
  negMod,
  pedersen,
  ptAdd,
  ptMul,
  ptSer,
  randomScalar,
  reduce32,
  ser32,
  sha256,
  twoPowI,
  utf8,
  gMul,
} from "./mptBytes";

const BP_BITS = 64;
const DOMAIN = utf8("MPT_BULLETPROOF_RANGE");

function ipaRounds(n: number): number {
  let r = 0;
  let t = n;
  while (t > 1) {
    t >>= 1;
    r++;
  }
  return r;
}

function scalarVec(n: number): bigint[] {
  return new Array(n).fill(0n);
}

function copyScalars(src: bigint[]): bigint[] {
  return src.slice();
}

function dot(a: bigint[], b: bigint[]): bigint {
  let acc = 0n;
  for (let i = 0; i < a.length; i++) acc = addMod(acc, mulMod(a[i]!, b[i]!));
  return acc;
}

function gensDigest(h: Pt, G: Pt[], H: Pt[]): Bytes {
  const parts: Bytes[] = [ptSer(h)];
  for (const p of G) parts.push(ptSer(p));
  for (const p of H) parts.push(ptSer(p));
  return sha256(...parts);
}

function deriveIpaBinding(transcript: Bytes, tHat: Bytes): Bytes {
  return reduce32(sha256(transcript, tHat));
}

function deriveIpaRound(last: Bytes, L: Pt, R: Pt): Bytes {
  const u = reduce32(sha256(last, ptSer(L), ptSer(R)));
  if (isZero(u)) throw new Error("ipa round challenge 0");
  return u;
}

function ipaComputeLR(
  aL: bigint[],
  aR: bigint[],
  bL: bigint[],
  bR: bigint[],
  GL: Pt[],
  GR: Pt[],
  HL: Pt[],
  HR: Pt[],
  U: Pt,
  ux: bigint,
): { L: Pt; R: Pt } {
  const cL = dot(aL, bR);
  const cR = dot(aR, bL);
  let L = ptAdd(msm(GR, aL), msm(HL, bR));
  const cLux = mulMod(cL, ux);
  if (cLux !== 0n) L = ptAdd(L, ptMul(U, cLux));
  if (!L) throw new Error("IPA L infinity");
  let R = ptAdd(msm(GL, aR), msm(HR, bL));
  const cRux = mulMod(cR, ux);
  if (cRux !== 0n) R = ptAdd(R, ptMul(U, cRux));
  if (!R) throw new Error("IPA R infinity");
  return { L, R };
}

function compressStep(
  a: bigint[],
  b: bigint[],
  G: Pt[],
  H: Pt[],
  half: number,
  x: bigint,
  xInv: bigint,
): void {
  for (let i = 0; i < half; i++) {
    a[i] = addMod(mulMod(a[i]!, x), mulMod(a[i + half]!, xInv));
    b[i] = addMod(mulMod(b[i]!, xInv), mulMod(b[i + half]!, x));
    const GL = ptMul(G[i]!, xInv);
    const GR = ptMul(G[i + half]!, x);
    const g = ptAdd(GL, GR);
    if (!g) throw new Error("IPA G fold infinity");
    G[i] = g;
    const HL = ptMul(H[i]!, x);
    const HR = ptMul(H[i + half]!, xInv);
    const h = ptAdd(HL, HR);
    if (!h) throw new Error("IPA H fold infinity");
    H[i] = h;
  }
  a.length = half;
  b.length = half;
  G.length = half;
  H.length = half;
}

function runIpa(
  U: Pt,
  G: Pt[],
  H: Pt[],
  a: bigint[],
  b: bigint[],
  transcript: Bytes,
  ux: bigint,
): { L: Pt[]; R: Pt[]; aFinal: bigint; bFinal: bigint } {
  const n = a.length;
  const rounds = ipaRounds(n);
  const Lout: Pt[] = [];
  const Rout: Pt[] = [];
  let last = transcript;
  for (let r = 0; r < rounds; r++) {
    const half = a.length >> 1;
    const { L, R } = ipaComputeLR(
      a.slice(0, half),
      a.slice(half),
      b.slice(0, half),
      b.slice(half),
      G.slice(0, half),
      G.slice(half),
      H.slice(0, half),
      H.slice(half),
      U,
      ux,
    );
    Lout.push(L);
    Rout.push(R);
    const u = deriveIpaRound(last, L, R);
    const uN = intOf(u);
    const uInv = invMod(uN);
    last = u;
    compressStep(a, b, G, H, half, uN, uInv);
  }
  return { L: Lout, R: Rout, aFinal: a[0]!, bFinal: b[0]! };
}

function commitTerm(
  base: Pt,
  baseScalar: bigint,
  vecL: bigint[],
  vecR: bigint[],
  G: Pt[],
  H: Pt[],
): Pt {
  let acc = ptMul(base, baseScalar);
  const tG = msm(G, vecL);
  const tH = msm(H, vecR);
  acc = ptAdd(acc, tG);
  acc = ptAdd(acc, tH);
  if (!acc) throw new Error("commitment term infinity");
  return acc;
}

/**
 * Prove m values in [0, 2^64). m must be 1 or 2.
 */
export function bulletproofProveAgg(
  values: number[],
  blinds: Bytes[],
  contextId: Bytes,
): Bytes {
  const m = values.length;
  if (m !== 1 && m !== 2) throw new Error("bulletproof m must be 1 or 2");
  const n = BP_BITS * m;
  const rounds = ipaRounds(n);
  const h = hGenerator();
  const G = generatorVector("BP_G", n).slice();
  const Hv = generatorVector("BP_H", n).slice();
  const U = generatorVector("BP_U", 1)[0]!;

  const one = 1n;
  const minusOne = negMod(one);
  const al = scalarVec(n);
  const ar = scalarVec(n);
  const sl: bigint[] = [];
  const sr: bigint[] = [];
  for (let j = 0; j < m; j++) {
    const v = BigInt(values[j]!);
    for (let i = 0; i < BP_BITS; i++) {
      const bit = (v >> BigInt(i)) & 1n;
      const k = j * BP_BITS + i;
      al[k] = bit === 1n ? one : 0n;
      ar[k] = bit === 1n ? 0n : minusOne;
      sl.push(intOf(randomScalar()));
      sr.push(intOf(randomScalar()));
    }
  }
  const alpha = intOf(randomScalar());
  const rho = intOf(randomScalar());
  const A = commitTerm(h, alpha, al, ar, G, Hv);
  const S = commitTerm(h, rho, sl, sr, G, Hv);

  const digest = gensDigest(h, G, Hv);
  const Nbe = new Uint8Array([0, 0, 0, BP_BITS]);
  const mbe = new Uint8Array([0, 0, 0, m]);
  const Vser: Bytes[] = [];
  for (let i = 0; i < m; i++) Vser.push(pedersen(values[i]!, blinds[i]!));

  const y = reduce32(
    sha256(DOMAIN, digest, Nbe, mbe, ...Vser, ptSer(A), ptSer(S), contextId),
  );
  const z = reduce32(
    sha256(DOMAIN, digest, Nbe, mbe, ...Vser, ptSer(A), ptSer(S), y, contextId),
  );
  const yN = intOf(y);
  const zN = intOf(z);
  const zNeg = negMod(zN);

  const yPowers: bigint[] = [];
  let ypow = 1n;
  for (let k = 0; k < n; k++) {
    yPowers.push(ypow);
    ypow = mulMod(ypow, yN);
  }
  const zJ2: bigint[] = [];
  for (let j = 0; j < m; j++) {
    let p = 1n;
    for (let t = 0; t < j + 2; t++) p = mulMod(p, zN);
    zJ2.push(p);
  }

  const l0 = scalarVec(n);
  const r0 = scalarVec(n);
  const r1 = scalarVec(n);
  for (let block = 0; block < m; block++) {
    const zblk = zJ2[block]!;
    for (let i = 0; i < BP_BITS; i++) {
      const k = block * BP_BITS + i;
      l0[k] = addMod(al[k]!, zNeg);
      const tmp1 = addMod(ar[k]!, zN);
      r0[k] = addMod(mulMod(tmp1, yPowers[k]!), mulMod(zblk, intOf(twoPowI(i))));
      r1[k] = mulMod(sr[k]!, yPowers[k]!);
    }
  }

  const t1 = addMod(dot(l0, r1), dot(sl, r0));
  const t2 = dot(sl, r1);
  const tau1 = intOf(randomScalar());
  const tau2 = intOf(randomScalar());

  function polyCommit(t: bigint, tau: bigint): Pt {
    const tB = ptMul(h, tau);
    if (t === 0n) {
      if (!tB) throw new Error("T infinity");
      return tB;
    }
    const p = ptAdd(gMul(t), tB);
    if (!p) throw new Error("T infinity");
    return p;
  }
  const T1 = polyCommit(t1, tau1);
  const T2 = polyCommit(t2, tau2);

  const x = reduce32(sha256(ptSer(A), ptSer(S), y, z, ptSer(T1), ptSer(T2), contextId));
  const xN = intOf(x);
  if (xN === 0n) throw new Error("bp x is 0");

  const l = l0.map((v, k) => addMod(v, mulMod(sl[k]!, xN)));
  const r = r0.map((v, k) => addMod(v, mulMod(r1[k]!, xN)));
  const tHat = dot(l, r);
  const xSq = mulMod(xN, xN);
  let tauX = mulMod(tau2, xSq);
  tauX = addMod(tauX, mulMod(tau1, xN));
  for (let j = 0; j < m; j++) {
    tauX = addMod(tauX, mulMod(zJ2[j]!, intOf(blinds[j]!)));
  }
  const mu = addMod(alpha, mulMod(rho, xN));

  const ipaTranscript = sha256(
    ptSer(A),
    ptSer(S),
    ptSer(T1),
    ptSer(T2),
    y,
    z,
    x,
    ser32(tHat),
    contextId,
  );
  const ux = intOf(deriveIpaBinding(ipaTranscript, ser32(tHat)));

  const yInv = invMod(yN);
  const Hprime: Pt[] = [];
  let yInvPow = 1n;
  for (let k = 0; k < n; k++) {
    const hp = ptMul(Hv[k]!, yInvPow);
    if (!hp) throw new Error("H' infinity");
    Hprime.push(hp);
    yInvPow = mulMod(yInvPow, yInv);
  }

  const ipa = runIpa(
    U,
    G.slice(),
    Hprime,
    copyScalars(l),
    copyScalars(r),
    ipaTranscript,
    ux,
  );

  const parts: Bytes[] = [ptSer(A), ptSer(S), ptSer(T1), ptSer(T2)];
  for (const p of ipa.L) parts.push(ptSer(p));
  for (const p of ipa.R) parts.push(ptSer(p));
  parts.push(ser32(ipa.aFinal), ser32(ipa.bFinal), ser32(tHat), ser32(tauX), ser32(mu));
  const proof = concat(...parts);
  const expected = 292 + 66 * rounds;
  if (proof.length !== expected) {
    throw new Error(`bp size ${proof.length} != ${expected}`);
  }
  return proof;
}
