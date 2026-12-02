/**
 * 3Dビルダー：立体ピースの定義
 *
 * 各ピースは「入口 3D 位置・進行方向・ロール角」を入力に、
 * 「出口 3D 位置・進行方向・ロール角」と「生成するウェイポイント列」を返す。
 *
 * ピースは末尾の出口に連なるようスナップされる（連続配置）。
 */

import * as THREE from 'three';
import type { ElementSegment } from '../coasterTrack';

/** ピース種別 */
export type Piece3DKind =
  | 'station'        // 駅（直線 20m・水平）
  | 'straight'       // 直線 10m
  | 'curve_r'        // 右カーブ（半径 10m、90°）
  | 'curve_l'        // 左カーブ（半径 10m、90°）
  | 'up'             // 登り（20m・+5m）
  | 'down'           // くだり（20m・-5m）
  | 'hill'           // 山（30m、+8m→-8m）
  | 'dip'            // 谷（30m、-8m→+8m）
  | 'lift'           // 巻き上げ（30m・+20m、リフトゾーン）
  | 'drop_vertical'  // 垂直落下（高さ 30m 分を落ちる）
  | 'loop'           // 垂直ループ（高さ 20m）
  | 'zero_g_roll'    // ゼロGロール（長さ 40m・360°ロール）
  | 'raven_r'        // 右レイブンターン（半径 14m）
  | 'raven_l'        // 左レイブンターン（半径 14m）
  | 'brake';         // ブレーキ区間（20m 水平）

/** ピース接続ソケット（入口 or 出口） */
export type Socket = {
  /** 位置 */
  pos: THREE.Vector3;
  /** 進行方向（単位ベクトル） */
  tan: THREE.Vector3;
  /** 上向き（単位ベクトル。ロール済み） */
  up: THREE.Vector3;
};

/**
 * ピースを生成した結果。
 * waypoints: この区間に沿ったウェイポイント列（最初の点は入口、最後の点は出口）
 * elementSegments: 立体ピースなら SegmentElement の segments 配列
 */
export type PieceGeometry = {
  waypoints: Array<{ pos: THREE.Vector3; sigma: number }>;
  exit: Socket;
  /** 立体要素を使うかどうか（loop, zero_g_roll, raven, drop_vertical） */
  element?: {
    kind: 'loop' | 'segment';
    /** segment の場合の区間列 */
    segments?: ElementSegment[];
    /** loop の場合のパラメータ */
    loop?: { height: number; width: number; lateralOffset: number; topRadius: number };
  };
};

export type Piece3DDef = {
  kind: Piece3DKind;
  label: string;
  emoji: string;
  /** UI での分類 */
  category: 'basic' | 'slope' | 'advanced' | 'special';
  /** パレット表示色 */
  color: string;
  /**
   * 入口ソケットからこのピースを生成する。
   * 入口は in.pos から in.tan 方向へ進み、in.up を上方向とする。
   */
  build: (inSock: Socket) => PieceGeometry;
};

// ---------------------------------------------------------------------------
// ヘルパー
// ---------------------------------------------------------------------------

const SIGMA = 3;

/**
 * 水平面内でのヨー回転（上向きは変えない）。
 * 右カーブ・左カーブ用。
 */
function yawRotate(v: THREE.Vector3, up: THREE.Vector3, deg: number): THREE.Vector3 {
  const q = new THREE.Quaternion().setFromAxisAngle(up, (deg * Math.PI) / 180);
  return v.clone().applyQuaternion(q);
}

/**
 * ピッチ回転（上向きと進行方向の両方を回す）。
 * 登り・下り・丘・谷用。
 */
function pitchRotate(
  tan: THREE.Vector3,
  up: THREE.Vector3,
  deg: number,
): { tan: THREE.Vector3; up: THREE.Vector3 } {
  const axis = new THREE.Vector3().crossVectors(tan, up).normalize();
  const q = new THREE.Quaternion().setFromAxisAngle(axis, (deg * Math.PI) / 180);
  return {
    tan: tan.clone().applyQuaternion(q).normalize(),
    up: up.clone().applyQuaternion(q).normalize(),
  };
}

/** 入口から tan 方向に length 進んだ位置 */
function advance(pos: THREE.Vector3, tan: THREE.Vector3, length: number): THREE.Vector3 {
  return pos.clone().addScaledVector(tan, length);
}

// ---------------------------------------------------------------------------
// ピース定義
// ---------------------------------------------------------------------------

/** 直線 / 駅 / 巻き上げ / ブレーキなど、長さだけ違う水平直線ピース */
function makeLine(length: number, dh: number = 0): (s: Socket) => PieceGeometry {
  return (s) => {
    if (dh === 0) {
      const mid = advance(s.pos, s.tan, length / 2);
      const end = advance(s.pos, s.tan, length);
      return {
        waypoints: [
          { pos: s.pos.clone(), sigma: SIGMA },
          { pos: mid, sigma: SIGMA },
          { pos: end, sigma: SIGMA },
        ],
        exit: { pos: end, tan: s.tan.clone(), up: s.up.clone() },
      };
    }
    // 傾斜ピース：入口から一定勾配で tan を傾けた方向に進む
    const slopeRad = Math.atan2(dh, length);
    const slopeDeg = (slopeRad * 180) / Math.PI;
    const { tan: slopeTan, up: slopeUp } = pitchRotate(s.tan, s.up, slopeDeg);
    // 実際の移動距離（斜面距離）
    const dist = Math.sqrt(length * length + dh * dh);
    const mid = s.pos.clone().addScaledVector(slopeTan, dist / 2);
    const end = s.pos.clone().addScaledVector(slopeTan, dist);
    return {
      waypoints: [
        { pos: s.pos.clone(), sigma: SIGMA },
        { pos: mid, sigma: SIGMA },
        { pos: end, sigma: SIGMA },
      ],
      exit: { pos: end, tan: slopeTan, up: slopeUp },
    };
  };
}

/** 水平カーブ（左右）。半径 radius、角度 angleDeg（正=右）。4 点生成。 */
function makeHorizontalCurve(radius: number, angleDeg: number): (s: Socket) => PieceGeometry {
  return (s) => {
    const angleRad = (angleDeg * Math.PI) / 180;
    // 右カーブ = 中心は tan から右（右手系で tan × up の反対側）
    // right = tan × up（左手系的に注意）。Three.js は右手系で、up が +Y・tan が +Z のとき right = +X
    const right = new THREE.Vector3().crossVectors(s.tan, s.up).normalize();
    const sign = angleDeg >= 0 ? 1 : -1;
    const center = s.pos.clone().addScaledVector(right, sign * radius);
    // 曲線上の点を生成（4分割）
    const steps = 4;
    const points: Array<{ pos: THREE.Vector3; sigma: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const theta = angleRad * t;
      // center から見た初期位置は -right 方向に radius
      const toStart = s.pos.clone().sub(center);
      const q = new THREE.Quaternion().setFromAxisAngle(s.up, -theta);
      const p = center.clone().add(toStart.applyQuaternion(q));
      points.push({ pos: p, sigma: SIGMA });
    }
    const exitTan = yawRotate(s.tan, s.up, -angleDeg).normalize();
    const exitPos = points[points.length - 1].pos;
    return {
      waypoints: points,
      exit: { pos: exitPos, tan: exitTan, up: s.up.clone() },
    };
  };
}

/** 山：中央を +h、両端が同じ高さの直線（長さ length） */
function makeHill(length: number, h: number): (s: Socket) => PieceGeometry {
  return (s) => {
    const mid = advance(s.pos, s.tan, length / 2);
    mid.y += h;
    const end = advance(s.pos, s.tan, length);
    return {
      waypoints: [
        { pos: s.pos.clone(), sigma: SIGMA },
        { pos: mid, sigma: 2 },
        { pos: end, sigma: SIGMA },
      ],
      exit: { pos: end, tan: s.tan.clone(), up: s.up.clone() },
    };
  };
}

/** 垂直落下（SegmentElement 使用）。長さ length、最大ピッチ pitchDeg。 */
function makeVerticalDrop(length: number, pitchDeg: number): (s: Socket) => PieceGeometry {
  return (s) => {
    // SegmentElement にする場合、入口と出口のウェイポイントだけ作り、
    // 間は elements に任せる。出口は length だけ進んで高さが下がった位置。
    const ramp = length * 0.3;
    const top = length * 0.4;
    const segments: ElementSegment[] = [
      { length: ramp, pitch: -pitchDeg },
      { length: top, pitch: 0 },
      { length: ramp, pitch: pitchDeg },
    ];
    // 出口位置を数値的に積分
    let curPos = s.pos.clone();
    let curTan = s.tan.clone();
    let curUp = s.up.clone();
    for (const seg of segments) {
      const r = pitchRotate(curTan, curUp, (seg.pitch ?? 0) / 2);
      // 簡易：半分の角度で length 進む（実際の形は SegmentElement が作る）
      curPos = curPos.addScaledVector(r.tan, seg.length);
      const r2 = pitchRotate(r.tan, r.up, (seg.pitch ?? 0) / 2);
      curTan = r2.tan;
      curUp = r2.up;
    }
    return {
      waypoints: [
        { pos: s.pos.clone(), sigma: SIGMA },
        { pos: curPos, sigma: SIGMA },
      ],
      exit: { pos: curPos, tan: curTan, up: curUp },
      element: { kind: 'segment', segments },
    };
  };
}

/** ゼロGロール（SegmentElement 使用）。 */
function makeZeroGRoll(length: number): (s: Socket) => PieceGeometry {
  return (s) => {
    const end = advance(s.pos, s.tan, length);
    const segments: ElementSegment[] = [
      { length: length * 0.5, roll: 180 },
      { length: length * 0.5, roll: 180 },
    ];
    return {
      waypoints: [
        { pos: s.pos.clone(), sigma: SIGMA },
        { pos: end, sigma: SIGMA },
      ],
      exit: { pos: end, tan: s.tan.clone(), up: s.up.clone() },
      element: { kind: 'segment', segments },
    };
  };
}

/** レイブンターン（inside = 右、outside = 左 とする暫定実装） */
function makeRaven(radius: number, side: 'inside' | 'outside'): (s: Socket) => PieceGeometry {
  return (s) => {
    const halfLoop = Math.PI * radius;
    const roll = side === 'inside' ? 90 : -90;
    const segments: ElementSegment[] = [
      { length: halfLoop * 0.5, pitch: 90, roll },
      { length: halfLoop * 0.5, pitch: 90, roll },
    ];
    // 出口：ピッチ 180°反転 → 進行方向は反対、上向きも反対
    // 水平距離はほぼ 0（宙返り）。高さは radius * 2 ぶん変化。
    // 簡易：入口と同じ位置の上方 2*radius に出口を置く
    const exitPos = s.pos.clone().addScaledVector(s.up, 2 * radius);
    const exitTan = s.tan.clone().multiplyScalar(-1);
    // ロール 90°なので上向きは横になる
    const right = new THREE.Vector3().crossVectors(s.tan, s.up).normalize();
    const exitUp = side === 'inside' ? right.clone() : right.clone().multiplyScalar(-1);
    return {
      waypoints: [
        { pos: s.pos.clone(), sigma: SIGMA },
        { pos: exitPos, sigma: SIGMA },
      ],
      exit: { pos: exitPos, tan: exitTan, up: exitUp },
      element: { kind: 'segment', segments },
    };
  };
}

/** 垂直ループ（LoopElement 使用） */
function makeLoop(height: number): (s: Socket) => PieceGeometry {
  return (s) => {
    const width = height * 0.8;
    const lateralOffset = 5;
    const topRadius = height * 0.3;
    // 出口位置：入口から tan 方向に width 進み、右横に lateralOffset
    const right = new THREE.Vector3().crossVectors(s.tan, s.up).normalize();
    const exitPos = s.pos.clone().addScaledVector(s.tan, width).addScaledVector(right, lateralOffset);
    return {
      waypoints: [
        { pos: s.pos.clone(), sigma: SIGMA },
        { pos: exitPos, sigma: SIGMA },
      ],
      exit: { pos: exitPos, tan: s.tan.clone(), up: s.up.clone() },
      element: {
        kind: 'loop',
        loop: { height, width, lateralOffset, topRadius },
      },
    };
  };
}

// ---------------------------------------------------------------------------
// 全ピース定義
// ---------------------------------------------------------------------------

export const PIECES_3D: Piece3DDef[] = [
  {
    kind: 'station', label: '駅', emoji: '🏁', category: 'basic', color: '#6ea8ff',
    build: makeLine(20, 0),
  },
  {
    kind: 'straight', label: '直線', emoji: '➡️', category: 'basic', color: '#94a3b8',
    build: makeLine(10, 0),
  },
  {
    kind: 'curve_r', label: '右カーブ', emoji: '↪️', category: 'basic', color: '#a78bfa',
    build: makeHorizontalCurve(10, 90),
  },
  {
    kind: 'curve_l', label: '左カーブ', emoji: '↩️', category: 'basic', color: '#a78bfa',
    build: makeHorizontalCurve(10, -90),
  },
  {
    kind: 'up', label: '登り', emoji: '⬆️', category: 'slope', color: '#34d399',
    build: makeLine(20, 5),
  },
  {
    kind: 'down', label: 'くだり', emoji: '⬇️', category: 'slope', color: '#f87171',
    build: makeLine(20, -5),
  },
  {
    kind: 'hill', label: '山', emoji: '⛰️', category: 'slope', color: '#fbbf24',
    build: makeHill(30, 8),
  },
  {
    kind: 'dip', label: '谷', emoji: '🌊', category: 'slope', color: '#38bdf8',
    build: makeHill(30, -8),
  },
  {
    kind: 'lift', label: '巻き上げ', emoji: '⛓️', category: 'special', color: '#fbbf24',
    build: makeLine(30, 20),
  },
  {
    kind: 'brake', label: 'ブレーキ', emoji: '🛑', category: 'special', color: '#f87171',
    build: makeLine(20, 0),
  },
  {
    kind: 'drop_vertical', label: '垂直落下', emoji: '⤵️', category: 'advanced', color: '#ef4444',
    build: makeVerticalDrop(60, 85),
  },
  {
    kind: 'loop', label: 'ループ', emoji: '🔁', category: 'advanced', color: '#f97316',
    build: makeLoop(20),
  },
  {
    kind: 'zero_g_roll', label: 'ゼロGロール', emoji: '🌀', category: 'advanced', color: '#f59e0b',
    build: makeZeroGRoll(40),
  },
  {
    kind: 'raven_r', label: '右レイブン', emoji: '🪶', category: 'advanced', color: '#c084fc',
    build: makeRaven(14, 'inside'),
  },
  {
    kind: 'raven_l', label: '左レイブン', emoji: '🪶', category: 'advanced', color: '#c084fc',
    build: makeRaven(14, 'outside'),
  },
];

export const PIECES_3D_BY_KIND = Object.fromEntries(
  PIECES_3D.map((p) => [p.kind, p]),
) as Record<Piece3DKind, Piece3DDef>;

/** 配置済みピース（コース上の1個） */
export type PlacedPiece = {
  id: string;
  kind: Piece3DKind;
};

/** 初期入口（駅ピースの最初の入口） */
export function initialSocket(): Socket {
  return {
    pos: new THREE.Vector3(0, 2, 0),
    tan: new THREE.Vector3(0, 0, 1),
    up: new THREE.Vector3(0, 1, 0),
  };
}

/**
 * ピース列から各ピースの入口・出口ソケットと wp を積分する。
 * 戻り値はピースごとに { inSock, out, geom }
 */
export type BuiltPiece = {
  piece: PlacedPiece;
  inSock: Socket;
  geom: PieceGeometry;
};

export function buildPieceChain(pieces: PlacedPiece[]): BuiltPiece[] {
  const result: BuiltPiece[] = [];
  let cur = initialSocket();
  for (const piece of pieces) {
    const def = PIECES_3D_BY_KIND[piece.kind];
    if (!def) continue;
    const geom = def.build(cur);
    result.push({ piece, inSock: cur, geom });
    cur = geom.exit;
  }
  return result;
}
