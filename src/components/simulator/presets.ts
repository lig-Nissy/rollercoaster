import { COURSE, helix, type CourseDesign, type ElementSegment, type SegmentElement, type Waypoint } from '../coasterTrack';
import type { SimSettings } from './simEngine';

// ---------------------------------------------------------------------------
// 立体要素プリセット（ElementSegment[] を返す関数）
// ---------------------------------------------------------------------------

/**
 * ゼロGロール：360°ロールする要素。
 * 頂上付近で上下G が 0 に近くなるよう、丘の区間でロールする。
 * ロールのみ（ピッチなし）で実装することで出口位置のずれをゼロにしている。
 * 丘の高さは前後のウェイポイントの高さ設定で制御する。
 * @param length 全体の長さ [m]（推奨 25〜40m）
 */
export function zeroGRoll(length: number): ElementSegment[] {
  return [
    { length: length * 0.5, roll: 180 },
    { length: length * 0.5, roll: 180 },
  ];
}

/**
 * レイブンターン：ピッチとロールを組み合わせて進む向きを変える要素。
 * inside は乗客がループの内側（下から上へ）、outside は外側（上から下へ）。
 * @param side 'inside' または 'outside'
 * @param radius 半径 [m]（推奨 12〜20m）
 */
export function ravenTurn(side: 'inside' | 'outside', radius: number): ElementSegment[] {
  const halfLoop = Math.PI * radius;
  if (side === 'inside') {
    return [
      { length: halfLoop * 0.5, pitch: 90, roll:  90 },
      { length: halfLoop * 0.5, pitch: 90, roll:  90 },
    ];
  } else {
    return [
      { length: halfLoop * 0.5, pitch: 90, roll: -90 },
      { length: halfLoop * 0.5, pitch: 90, roll: -90 },
    ];
  }
}

/**
 * 垂直上昇：ピッチを maxPitchDeg まで立てて上る区間。
 * 入口・出口は水平に近い状態でつながるように設計。
 * @param length 区間全長 [m]
 * @param maxPitchDeg 最大傾斜角 [deg]（推奨 85〜90）
 */
export function verticalClimb(length: number, maxPitchDeg = 87): ElementSegment[] {
  const ramp = length * 0.3;
  const top  = length * 0.4;
  return [
    { length: ramp, pitch:  maxPitchDeg },
    { length: top,  pitch:  0 },
    { length: ramp, pitch: -maxPitchDeg },
  ];
}

/**
 * 垂直落下：ピッチを maxPitchDeg まで立てて下る区間。
 * 入口・出口は水平に近い状態でつながるように設計。
 * @param length 区間全長 [m]
 * @param maxPitchDeg 最大傾斜角 [deg]（推奨 85〜90）
 */
export function verticalDrop(length: number, maxPitchDeg = 87): ElementSegment[] {
  const ramp = length * 0.3;
  const top  = length * 0.4;
  return [
    { length: ramp, pitch: -maxPitchDeg },
    { length: top,  pitch:  0 },
    { length: ramp, pitch:  maxPitchDeg },
  ];
}

export type PresetExpectation =
  | { kind: 'safe' }
  | { kind: 'eject'; cause: 'gz' | 'gy' }
  | { kind: 'derail' }
  | { kind: 'stall' }
  | { kind: 'gloc' }
  | { kind: 'free' }
  | { kind: 'completes' };

export type Preset = {
  id: string;
  name: string;
  description: string;
  group: 'safe' | 'incident' | 'replica';
  design: CourseDesign;
  settings?: Partial<SimSettings>;
  expect: PresetExpectation;
};

const clone = (d: CourseDesign): CourseDesign => ({
  ...d,
  waypoints: d.waypoints.map((w) => [...w] as Waypoint),
  zones: d.zones.map((z) => ({ ...z })),
});

/** 標準コースをもとに、丘を高く鋭く・カーブを急にした危険なコース */
const CREST_H = 22;
const CREST_S = 3;

function extreme(): CourseDesign {
  const d = clone(COURSE);
  const w = d.waypoints;
  const byLabel = (label: string) => w.findIndex((p) => p[4] === label);
  // キャメルバックを急な坂の鋭い山に作り替える
  const camel = byLabel('trim0');
  w.splice(camel, 2, [-64, 30, 5, 4], [-45, 30, CREST_H, CREST_S, 'trim0'], [-26, 30, 5, 4, 'trim0-end']);
  // ヘリックスを半径 12m に締める
  const start = w.findIndex((p) => p[4] === 'trim-end') + 1;
  const end = w.findIndex((p, i) => i > start && p[0] === 72 && p[1] === 12);
  w.splice(start, end - start, ...helix(100, 39, 12, 90, -540, 11, 3, 6));
  d.zones = d.zones.filter((z) => z.kind !== 'trim'); // トリムなし
  return d;
}

/** 標準コースをもとに、キャメルバックを低く鋭くして脱線させるコース */
function derail(): CourseDesign {
  const d = clone(COURSE);
  const w = d.waypoints;
  const byLabel = (label: string) => w.findIndex((p) => p[4] === label);
  // キャメルバックを高さ18m・丸め1mの鋭い山に作り替える（速度が落ちず頂上G が -3 を超える）
  const camel = byLabel('trim0');
  w.splice(camel, 2, [-64, 30, 5, 4], [-45, 30, 18, 1, 'trim0'], [-26, 30, 5, 4, 'trim0-end']);
  d.zones = d.zones.filter((z) => z.kind !== 'trim'); // トリムなし
  return d;
}

/**
 * ファミリー向け安全コース（Issue #3）
 * 巻き上げ 12.5m・全長 ~481m・最高速 50km/h 以下
 * 小さな丘 3 個（後ろほど低い）＋バンク付きカーブ
 * ヘリックス・交差・急な頂上なし
 *
 * 細長いD字形レイアウト：駅→直進（南）→巻き上げ→U ターン（右側・大半径）→北上しながら丘×3→ブレーキ→駅
 * 楕円（oval）が横長なのに対し、このコースは縦長で視覚的に異なる
 */
function family(): CourseDesign {
  const pts: Waypoint[] = [
    [-35, -25, 2, 3],               // 駅
    [-35, -25, 2, 3, 'lift'],       // 巻き上げ開始
    [-35, -60, 8, 5],               // 巻き上げ中
    [-35, -90, 12, 5],              // 巻き上げ中
    [-35, -110, 12.5, 6, 'lift-top'], // 巻き上げ頂上（12.5m）
    [-15, -145, 6, 8],              // ファーストドロップ（南東へ）
    [20, -150, 2.5, 12],            // U ターン入口
    [55, -138, 2.5, 14],            // U ターン（右側）
    [65, -112, 2.5, 14],            // U ターン（右側）
    [65, -88, 8, 10],               // 丘1（8m）
    [60, -60, 2.5, 12],             // 丘1 下り
    [55, -30, 2.5, 12],             // 緩い直線
    [50, 0, 6, 10],                 // 丘2（6m）
    [42, 25, 2, 12],                // 丘2 下り
    [25, 36, 4, 10],                // 丘3（4m）
    [5, 38, 2, 9],                  // 丘3 下り
    [-12, 32, 2, 8],                // 緩い左カーブ（大半径確保）
    [-28, 20, 2, 7, 'brake'],       // ブレーキ開始（南西向き）
    [-35, 5, 2, 5, 'brake-end'],    // ブレーキ終了（南向きで駅直前）
  ];
  return {
    ...clone(COURSE),
    waypoints: pts,
    zones: [
      { kind: 'station', from: 'brake-end', to: 'lift' },
      { kind: 'lift', from: 'lift', to: 'lift-top' },
      { kind: 'brake', from: 'brake', to: 'brake-end' },
    ],
    planSmoothing: 15,
    controlPoints: 600,
    maxBankDeg: 40,
    bankSmoothing: 30,
  };
}

/**
 * 標準コースをもとに、ヘリックスを半径9mに締めて意識喪失を再現するコース。
 * バンクで横Gを上下Gに変換する効果により、G 4.8〜5.5 が2秒以上続く。
 */
function gloc(): CourseDesign {
  const d = clone(COURSE);
  const w = d.waypoints;
  // ヘリックス手前のトリムを22m/s（79km/h）に設定して速度を安定させる
  d.zones = d.zones.map((z) => (z.kind === 'trim' && z.from === 'trim' ? { ...z, speed: 22 } : z));
  // 標準ヘリックスを半径9m・1.5周の下りヘリックスに差し替える
  const start = w.findIndex((p) => p[4] === 'trim-end') + 1;
  const end = w.findIndex((p, i) => i > start && p[0] === 72 && p[1] === 12);
  w.splice(start, end - start, ...helix(100, 39, 9, 90, -540, 11, 3, 6));
  return d;
}

/**
 * バンクなしで走ると急カーブで横に投げ出されるコース
 *
 * 設計：標準コースをベースに、谷直後の半径35m Uターンを半径20m に差し替え。
 * バンクなしでファーストドロップ後の約70km/h でUターンに入ると
 * 横G ≈ (70/3.6)² / (20 × 9.81) ≈ 2.14G となり、ラップバー限界(1.8G)を超える。
 * バンクをオンにすると横Gが打ち消されて安全に1周できる。
 */
function noBank(): CourseDesign {
  const d = clone(COURSE);
  const w = d.waypoints;
  // 谷直後の 35m U ターン（2段ヘリックス）を半径20m・1段に差し替える
  const valleyIdx = w.findIndex((p) => p[0] === -60 && p[1] === -40);
  const trim0Idx = w.findIndex((p) => p[4] === 'trim0');
  // 半径20m・180°の U ターン（center:-85,-5）
  // 中心は元と同じ -85,-5、radius=20（元は35）
  // -90°から -180° スイープ → 1段で折り返す
  w.splice(
    valleyIdx + 1,
    trim0Idx - valleyIdx - 1,
    ...helix(-85, -5, 20, -90, -180, 3, 5, 5, 10),
  );
  // 全トリムを外して速度を維持する
  d.zones = d.zones.filter((z) => z.kind !== 'trim');
  return d;
}

/** 手で編集しやすい、点の少ない楕円コース */
function oval(): CourseDesign {
  const pts: Waypoint[] = [
    [-60, 40, 2, 3],
    [-30, 40, 2, 3, 'lift'],
    [10, 40, 24, 5],
    [30, 38, 25, 6, 'lift-top'],
    [50, 25, 20, 8],
    [58, 0, 3, 10],
    [50, -25, 12, 8],
    [25, -40, 3, 8],
    [-5, -42, 9, 7],
    [-35, -40, 3, 8, 'brake'],
    [-60, -30, 3, 6],
    [-72, 0, 2.5, 5, 'brake-end'],
    [-70, 25, 2, 4],
  ];
  return {
    ...clone(COURSE),
    waypoints: pts,
    zones: [
      { kind: 'station', from: 'brake-end', to: 'lift' },
      { kind: 'lift', from: 'lift', to: 'lift-top' },
      { kind: 'brake', from: 'brake', to: 'brake-end' },
    ],
    controlPoints: 600,
  };
}

/**
 * 巻き上げ頂上（約17m）から1つ目の丘（約13m）は越えられるが、
 * 2つ目の丘（約20m）は越えられずに転がり戻るコース。
 * ロールバック後は1つ目の丘と2つ目の丘の間の谷（free 区間）で止まる。
 * 丘2手前の長い平坦区間で摩擦が大きく、ロールバック後のエネルギーが小さく早期に停止する。
 */
function stall(): CourseDesign {
  const pts: Waypoint[] = [
    // ブレーキ〜駅〜巻き上げ（タイヤ区間）
    [-55, 5, 2, 3, 'brake'],
    [-65, 0, 2, 3, 'brake-end'],
    [-50, -10, 2, 3],
    [-30, -15, 2, 3, 'lift'],
    // 巻き上げ（頂上 20m 設計 → 実際約17m）
    [0, -15, 20, 4, 'lift-top'],
    // ファーストドロップ → 長い低空飛行（摩擦を稼ぐ）
    [30, -5, 3, 5],
    [60, 10, 3, 5],
    [75, 30, 3, 5],
    // 1つ目の丘（15m 設計 → 実際約13m）→ 越えられる
    [70, 55, 15, 3, 'hill1-top'],
    // 2つの丘の間の谷（free 区間 → ロールバック後にここで止まる）
    [55, 65, 2, 4],
    // 2つ目の丘（24m 設計 → 実際約20m）→ 越えられない
    [40, 70, 24, 3, 'hill2-top'],
    // 折り返しカーブ（到達しない）
    [15, 68, 12, 6],
    [-5, 58, 3, 6],
    // 大回りで駅へ戻る
    [-20, 40, 2, 6],
    [-30, 20, 2, 5],
    [-45, 5, 2, 5],
  ];
  return {
    ...clone(COURSE),
    waypoints: pts,
    zones: [
      { kind: 'brake', from: 'brake', to: 'brake-end' },
      { kind: 'station', from: 'brake-end', to: 'lift' },
      { kind: 'lift', from: 'lift', to: 'lift-top' },
    ],
    controlPoints: 700,
    planSmoothing: 5,
  };
}

/**
 * 8の字交差コース（安全）
 *
 * 右半円（CW）と左半円（CCW）が交差部 (0,0) 付近で立体交差する縦型8の字。
 * 交差部：右半円を h=14 で南行き通過（高交差）、左半円前に h=2 で南行き通過（低交差）。
 * 高低差 12m により交差部クリアランス 12m 以上を確保。
 *
 * 経路:
 *   駅(北) → lift(北→南向き) → (0,0,h=14)[高交差] → 右半円CW[center(60,0),r=60]
 *   → trim(北方向→西) → (0,10,h=2)[低交差付近] → trim2(速度調整)
 *   → 左半円CCW[center(-60,20),r=60] → brake → 駅
 */
function figure8(): CourseDesign {
  const pts: Waypoint[] = [
    // 駅・巻き上げ（北側）
    [0, -120, 2, 3, 'lift'],
    [0, -80, 20, 7],
    [0, -40, 24, 8, 'lift-top'],
    // 高交差部 (0,0,h=14) → 右半円入口（南行きで入るため U-ターンなし）
    [0, 0, 14, 8],
    // 右半円（CW）: center(60,0), r=60, start(0,0) → end(120,0)
    // h=14→12 で entry/exit の高度差 2m により交差部クリアランスを補強
    ...helix(60, 0, 60, 180, -180, 14, 12, 11).slice(1),
    // 右半円 exit(120,0,h=12) → trim（北方向から緩やかに西へ）
    [120, -40, 12, 8, 'trim'],
    [60, -65, 2, 8, 'trim-end'],
    // 南行きで低交差部 (0,0,h=2) 付近を通過 → trim2 で速度調整
    [0, 10, 2, 8, 'trim2'],
    [0, 20, 2, 7, 'trim2-end'],
    // 左半円（CCW）: center(-60,20), r=60, start(0,20) → end(-120,20)
    ...helix(-60, 20, 60, 0, 180, 2, 2, 11).slice(1),
    // 左半円 exit(-120,20,h=2) → brake → 駅
    [-50, -50, 2, 7, 'brake'],
    [-48, -53, 2, 5, 'brake-end'],
  ];

  return {
    waypoints: pts,
    planSmoothing: 7,
    zones: [
      { kind: 'station', from: 'brake-end', to: 'lift' },
      { kind: 'lift', from: 'lift', to: 'lift-top' },
      { kind: 'trim', from: 'trim', to: 'trim-end', speed: 16 },
      { kind: 'trim', from: 'trim2', to: 'trim2-end', speed: 12 },
      { kind: 'brake', from: 'brake', to: 'brake-end' },
    ],
    controlPoints: 1200,
    maxBankDeg: 75,
    bankSmoothing: 10,
  };
}

/**
 * ドドンパ（富士急ハイランド）を参考にしたコース（Issue #23）
 *
 * 公開スペックに近づけたもので、実物の完全な再現ではありません。
 * 圧縮空気発射で 0→180 km/h を約 1.56 秒、高さ 49m の宙返りを回ります。
 *
 * 速度調整：4両編成の実機相当の空気抵抗（dragScale: 1.5）により、
 * 発射から宙返りまでの間に 180→130 km/h 程度まで落ちるよう調整。
 * dragScale を 1.0 に戻すと宙返りで脱線します。
 */
function dodonpa(): CourseDesign {
  // レイアウト（上から見て x が右、z が下）
  //   発射台は「東向き」（x 増加方向）に配置する。
  //   駅 → 西→東向きの直線（発射台）→ 大カーブ（右 90°）→ 南向き直線 → ループ →
  //   左大カーブ → 北向き直線 → ブレーキ → 左カーブ → 駅
  //
  //   東向き発射台のメリット：発射台→大カーブの接続で方向変化が最小限
  const pts: Waypoint[] = [
    // 駅（x=0 付近）→ 東向きの発射台へ（タイヤ区間）
    // ※ brake-end と station の開始は同じ点。
    //    ゾーン判定は u=0 から始まるため、このウェイポイントが基準点になる
    [0, 0, 2, 5, 'station-end'],    // ← 後で brake-end としても使う
    [30, 0, 2, 5],
    [60, 0, 2, 5],
    // 発射台（東向き直線 100m）
    [100, 0, 2, 6, 'launch'],
    [200, 0, 2, 6, 'launch-end'],
    // 右大カーブ（半径160m）→ 南向きへ
    // 180km/h での横G = v²/(r*g) = 50²/(160*9.81) = 1.6G → バンクで吸収可能
    // center=(200, 160), 東向き(200,0) から 時計回り 90° → 南向き(360, 160)
    ...helix(200, 160, 160, 270, 90, 2, 2, 25, 5).slice(1),
    // 南向き直線 → ループ入口
    [360, 160, 2, 25],
    [360, 200, 2, 20, 'loop-in'],
    // ループ出口（横ずれ5m東）
    [365, 380, 2, 15, 'loop-out'],
    [365, 420, 2, 25],
    // 左大カーブ（半径160m）→ 北向きへ
    // center=(205, 420), 東側(365, 420) から 反時計回り 90° → 北向き(205, 260)
    ...helix(205, 420, 160, 0, 90, 2, 2, 25, 5).slice(1),
    // 北向き直線 → ブレーキ → 駅へ
    [205, 260, 2, 20],
    [150, 210, 2, 18],
    [100, 190, 2, 15, 'brake'],      // ブレーキ開始
    [60, 170, 2, 12, 'brake-end'],   // ブレーキ終端（ここから駅ゾーン開始）
    [30, 150, 2, 10],
    [10, 120, 2, 8],
    [3, 80, 2, 6],
    [1, 40, 2, 5],
  ];

  return {
    waypoints: pts,
    planSmoothing: 25,
    zones: [
      { kind: 'station', from: 'brake-end', to: 'launch' },
      { kind: 'launch', from: 'launch', to: 'launch-end', speed: 50, accel: 32, hold: 3 },
      { kind: 'brake', from: 'brake', to: 'brake-end' },
    ],
    elements: [
      {
        type: 'loop',
        from: 'loop-in',
        to: 'loop-out',
        height: 49,
        width: 39.7,
        lateralOffset: 5,
        topRadius: 12,
      },
    ],
    controlPoints: 2000,
    maxBankDeg: 70,
    bankSmoothing: 8,
  };
}

/**
 * ええじゃないか（富士急ハイランド）を参考にした4次元コースターひな形
 *
 * 公開スペック（RCDB）:
 *   高さ 76m、最高速 126 km/h、全長 1,153m、要素数 14（線路+座席）
 *
 * 要素の順番（Issue #33 の仕様）:
 *   1. 駅 → 巻き上げ（76m、背中から上る：座席 0° → 180°）
 *   2. 頂上 → 垂直落下（頭から落ちる：座席 180° → 360°）
 *   3. インサイドレイブンターン
 *   4. ゼロGロール
 *   5. フライ・トゥ・ライ（座席の回転：寝姿勢 ↔ 飛ぶ姿勢）
 *   6. アウトサイドレイブンターン
 *   7. フライ・トゥ・ライ
 *   8. ブレーキ → 駅
 *
 * 速度調整：
 *   実機の空気抵抗は公開されていないため、dragScale は概算値（公開スペックに合わせる調整）。
 *   トリムブレーキは実機にないため置かない。
 */
function eejanaika(): CourseDesign {
  // レイアウト（+x 右、+z 下）: 南北に長く、巻き上げ→南へ各要素を通過して北へ戻る周回
  const pts: Waypoint[] = [
    // 駅（北側）→ 巻き上げ開始
    [0,   0, 2, 5, 'station-end'],
    [0,  40, 2, 5, 'lift'],
    [0,  90, 20, 8],
    [0, 140, 45, 8],
    [0, 190, 70, 8],
    [0, 230, 76, 6, 'lift-top'],   // 頂上 76m（巻き上げ完了ポイント、水平プラトー）
    // 垂直落下（頭から落ちる）
    [0, 260, 76, 6, 'vdrop-in'],
    [0, 340,  8, 10, 'vdrop-out'], // 落下完了（低空）
    // 巡航 → インサイドレイブンターン入口
    [0, 420, 8, 12, 'raven-in-in'],
    // インサイドレイブンターン（半径28m、180°で向きが東へ）
    [56, 420 + Math.PI * 28, 8, 12, 'raven-in-out'],
    // 直線 → ゼロGロール
    [100, 420 + Math.PI * 28, 8, 12, 'zgroll-in'],
    [160, 420 + Math.PI * 28, 8, 12, 'zgroll-out'],
    // フライ・トゥ・ライ区間（座席回転のみ、線路はゆるい直線）
    [210, 420 + Math.PI * 28, 8, 14, 'fly1-in'],
    [260, 410 + Math.PI * 28, 8, 14, 'fly1-out'],
    // ゆるい左カーブ → アウトサイドレイブンターン
    [300, 370 + Math.PI * 28, 8, 14],
    [300, 300, 8, 14, 'raven-out-in'],
    // アウトサイドレイブンターン（半径28m、180°で向きが北へ）
    [300 - 56, 300 - Math.PI * 28, 8, 12, 'raven-out-out'],
    // フライ・トゥ・ライ 2
    [244, 170, 8, 14, 'fly2-in'],
    [244, 110, 8, 16, 'fly2-out'],
    // 戻り → ゆるい左カーブ → ブレーキ
    [220,  70, 7, 18],
    [180,  30, 6, 18],
    [140,  10, 5, 18, 'brake'],
    [70,   0, 3, 12, 'brake-end'],
    [30,   0, 2, 6],
  ];

  return {
    waypoints: pts,
    planSmoothing: 15,
    zones: [
      { kind: 'station', from: 'brake-end', to: 'lift' },
      { kind: 'lift', from: 'lift', to: 'lift-top' },
      { kind: 'brake', from: 'brake', to: 'brake-end' },
    ],
    elements: [
      {
        type: 'segment',
        from: 'vdrop-in',
        to: 'vdrop-out',
        segments: verticalDrop(140, 80),
        label: '垂直落下',
      } as SegmentElement,
      {
        type: 'segment',
        from: 'raven-in-in',
        to: 'raven-in-out',
        segments: ravenTurn('inside', 28),
        label: 'インサイドレイブン',
      } as SegmentElement,
      {
        type: 'segment',
        from: 'zgroll-in',
        to: 'zgroll-out',
        segments: zeroGRoll(40),
        label: 'ゼロGロール',
      } as SegmentElement,
      {
        type: 'segment',
        from: 'raven-out-in',
        to: 'raven-out-out',
        segments: ravenTurn('outside', 28),
        label: 'アウトサイドレイブン',
      } as SegmentElement,
    ],
    // 座席の回転（0° = 前向き。+ は頭が前へ倒れる向き）
    seatKeys: [
      { at: 'station-end', angle:   0 },  // 駅：前向き
      { at: 'lift',        angle:   0 },
      { at: 'lift-top',    angle: 180 },  // 巻き上げ頂上：背中から上る→仰向け
      { at: 'vdrop-in',    angle: 180 },
      { at: 'vdrop-out',   angle: 360 },  // 落下で頭から落ちる（1回転完了）
      { at: 'raven-in-in', angle: 360 },
      { at: 'raven-in-out',angle: 360 },
      { at: 'zgroll-in',   angle: 360 },
      { at: 'zgroll-out',  angle: 360 },
      // フライ・トゥ・ライ：寝姿勢(360)→飛ぶ姿勢(540)で半回転
      { at: 'fly1-in',     angle: 360 },
      { at: 'fly1-out',    angle: 540 },
      // アウトサイドレイブンでは乗客が外へ押し出されないよう回す（720で逆向きに1回転）
      { at: 'raven-out-in',  angle: 540 },
      { at: 'raven-out-out', angle: 720 },
      // フライ・トゥ・ライ 2：720 → 720（姿勢キープ）→ 駅直前で 720 のまま
      { at: 'fly2-in',     angle: 720 },
      { at: 'fly2-out',    angle: 720 },
      { at: 'brake',       angle: 720 },
      { at: 'brake-end',   angle: 720 },
    ],
    controlPoints: 2200,
    maxBankDeg: 70,
    bankSmoothing: 10,
  };
}

export const EXPECT_LABEL: Record<PresetExpectation['kind'], string> = {
  safe: '安全に1周できる',
  eject: '乗客が投げ出される',
  derail: '列車が脱線する',
  stall: '途中で止まる',
  gloc: '乗客が意識を失う',
  free: '自由に試せる',
  completes: '1周できる（安全基準は問わない）',
};

/**
 * エアタイムヒルズ（安全）：標準コースをベースに直線 3 丘を組み込んだコース
 *
 * 設計メモ
 *   標準コースの骨格（西側 U ターン後の z=30 直線）に丘 3 つを配置。
 *   S 字カーブはそのまま維持。ヘリックスを 1.5 周 → 0.5 周に短縮して
 *   悪条件のエネルギー消費を削減する。
 *
 *   変更点:
 *   1. U ターン出口〜trim（ヘリックス手前）の区間を差し替え
 *      - トリムゾーン（speed=17 m/s, 37m 制動区間）
 *      - 丘 1（h=13m, σ=7）・谷・丘 2（h=10m, σ=7）・S 字カーブ再利用
 *   2. ヘリックス区間を 1.5 周 → 0.5 周 (180°) に短縮
 *   3. ヘリックス後の最終区間は標準コースをそのまま使用
 */
function airtimeHills(): CourseDesign {
  const d = clone(COURSE);
  const w = d.waypoints;
  const idx = (label: string) => w.findIndex((p) => p[4] === label);

  // ── 1. U ターン出口〜trim の区間を 3 丘＋S 字に置換 ──
  const iFrom = w.findIndex((p) => p[0] === -85 && p[1] === 30);
  const iTo   = idx('trim');

  const replacement: Waypoint[] = [
    // トリムブレーキ（速度上限 17 m/s）
    [-85, 30, 4, 8, 'trim-at'],
    [-48, 30, 3, 8, 'trim-at-end'],
    // 丘 1（h=13m）― z=30 の直線上
    [-36, 30, 13, 7],
    [-24, 30, 3, 7],
    // 丘 2（h=10m）― 直線上
    [-12, 30, 10, 7],
    // S 字カーブ入口 → 標準コースの waypoint [17]〜[22] を再利用
    [-10, 30, 3, 10],
    ...(COURSE.waypoints.slice(18, 23) as Waypoint[]),
    [50.6, 65, 3, 8, 'trim'],
  ];
  w.splice(iFrom, iTo - iFrom + 1, ...replacement);
  d.zones = d.zones.filter((z) => z.from !== 'trim0');
  d.zones.push({ kind: 'trim', from: 'trim-at', to: 'trim-at-end', speed: 17 });

  // ── 2. 1.5 周ヘリックスを 0.5 周（180°）に短縮 ──
  // 標準コースのヘリックス: helix(100, 39, 26, 90, -540, 11, 3, 10)
  // → 0.5 周: helix(100, 39, 26, 90, -180, 11, 3, 10)
  // 置換対象: trim-end の次 〜 ホップ（waypoint [44] = [72, 12, 7, 7]）
  const iTrimEnd  = w.findIndex((p) => p[4] === 'trim-end') + 1;
  const iHop     = w.findIndex((p, i) => i > iTrimEnd && p[0] === 72 && p[1] === 12);
  const shortHelix: Waypoint[] = helix(100, 39, 26, 90, -180, 11, 3, 10);
  w.splice(iTrimEnd, iHop - iTrimEnd, ...shortHelix);

  return d;
}

/**
 * 立体要素テストコース（Issue #25）
 * 平らな周回コースにゼロGロール・垂直落下を配置したテスト用コース。
 * 各要素を通り抜けて一周できることを確認するためのコース。
 *
 * レイアウト：楕円形周回コース（東向き直線にゼロGロール、南向き直線に垂直落下）
 *   駅（南西） → 巻き上げ（36m） → ファーストドロップ → トリム → ゼロGロール
 *   → 東側Uターン → 垂直落下（高さ30m→3m） → ブレーキ → 駅
 *
 * 設計メモ：
 * - ゼロGロールは純粋なロール（ピッチなし）で出口ずれゼロ
 * - 垂直落下は約20m 下るため、入口ウェイポイント h=22 / 出口 h=3 と設定
 */
function testElements(): CourseDesign {
  const pts: Waypoint[] = [
    // 駅・巻き上げ（西側）
    [-80, 0, 2, 4],                       // 駅
    [-80, 0, 2, 4, 'lift'],               // 巻き上げ開始
    [-80, -50, 20, 6],
    [-80, -90, 36, 7, 'lift-top'],        // 巻き上げ頂上（36m）
    // 東向きへUターン → 長い直線
    [-40, -120, 5, 12],
    [0, -130, 3, 15],
    [30, -120, 3, 12, 'trim'],            // トリムブレーキ（速度 21 m/s で制限）
    [50, -100, 3, 10, 'trim-end'],
    // 東向き直線：ゼロGロール区間（要素長さ35mに合わせて入出口を設定）
    [70, -60, 3, 8, 'zgroll-in'],         // ゼロGロール入口
    [105, -55, 3, 8, 'zgroll-out'],       // ゼロGロール出口（35m離れた位置）
    // 東側Uターン
    [150, -20, 3, 10],
    [160, 20, 3, 12],
    // 南向き直線：垂直落下（h=14m から h=3m へ約11m 下る）
    [140, 60, 14, 8, 'vdrop-in'],         // 垂直落下入口
    [120, 90, 3, 8, 'vdrop-out'],         // 垂直落下出口
    // ブレーキ → 西向きで駅へ
    [60, 100, 3, 7, 'brake'],
    [0, 95, 2.5, 6, 'brake-end'],
    [-40, 80, 2.5, 8],
    [-70, 40, 2, 6],
  ];

  return {
    waypoints: pts,
    planSmoothing: 10,
    zones: [
      { kind: 'station', from: 'brake-end', to: 'lift' },
      { kind: 'lift', from: 'lift', to: 'lift-top' },
      { kind: 'trim', from: 'trim', to: 'trim-end', speed: 21 },
      { kind: 'brake', from: 'brake', to: 'brake-end' },
    ],
    elements: [
      {
        type: 'segment',
        from: 'zgroll-in',
        to: 'zgroll-out',
        segments: zeroGRoll(35),
        label: 'ゼロGロール',
      } as SegmentElement,
      {
        type: 'segment',
        from: 'vdrop-in',
        to: 'vdrop-out',
        segments: verticalDrop(25),
        label: '垂直落下',
      } as SegmentElement,
    ],
    controlPoints: 2000,
    maxBankDeg: 70,
    bankSmoothing: 8,
  };
}

export const PRESETS: Preset[] = [
  {
    id: 'standard',
    name: '標準コース',
    description: '安全基準をすべて満たすコース',
    group: 'safe',
    design: clone(COURSE),
    expect: { kind: 'safe' },
  },
  {
    id: 'extreme',
    name: '過激コース',
    description: '高く鋭い丘・半径12mのヘリックス・トリムなし',
    group: 'incident',
    design: extreme(),
    settings: { restraint: 'lapbar' },
    expect: { kind: 'eject', cause: 'gz' },
  },
  {
    id: 'derail',
    name: '事故の再現：鋭い山で脱線する',
    description: '高さ18m・丸め1mの鋭い山。頂上で45km/h以上の速度が残り、上下Gが補助輪の限界を超えて脱線する',
    group: 'incident',
    design: derail(),
    settings: { restraint: 'harness' },
    expect: { kind: 'derail' },
  },
  {
    id: 'family',
    name: 'ファミリーコース',
    description: '小さな丘とバンク付きカーブだけの安全なコース',
    group: 'safe',
    design: family(),
    expect: { kind: 'safe' },
  },
  {
    id: 'no-bank',
    name: 'ノーバンクカーブ',
    description: 'バンクなしの急カーブで横に投げ出されるコース。バンクをオンにすると走り切れます。',
    group: 'incident',
    design: noBank(),
    settings: { banking: false, restraint: 'lapbar' },
    expect: { kind: 'eject', cause: 'gy' },
  },
  {
    id: 'oval',
    name: '小さな楕円',
    description: '点が少なく、編集して試しやすいコース',
    group: 'safe',
    design: oval(),
    expect: { kind: 'free' },
  },
  {
    id: 'stall',
    name: '登り切れずに転がり戻る',
    description: '2つ目の丘を登り切れず、転がり戻って止まります',
    group: 'incident',
    design: stall(),
    expect: { kind: 'stall' },
  },
  {
    id: 'airtime',
    name: 'エアタイムヒルズ',
    description: '直線上に3つの丘が並ぶ、浮遊感のある安全なコース',
    group: 'safe',
    design: airtimeHills(),
    expect: { kind: 'safe' },
  },
  {
    id: 'figure8',
    name: '8の字交差コース',
    description: '右回りと左回りの輪を持つ立体交差コース。交差部の高低差は12m',
    group: 'safe',
    design: figure8(),
    expect: { kind: 'safe' },
  },
  {
    id: 'gloc',
    name: '高G ヘリックス',
    description: 'ヘリックスで強いGが続き、乗客が意識を失います。視点は「乗客」がおすすめです',
    group: 'incident',
    design: gloc(),
    settings: { restraint: 'harness', frictionScale: 0.1, dragScale: 0.1 },
    expect: { kind: 'gloc' },
  },
  {
    id: 'dodonpa',
    name: 'ドドンパ（富士急ハイランド）を参考',
    description: '圧縮空気で 1.56 秒で 180 km/h まで加速し、高さ 49m の宙返りを回ります。公開スペックに近づけたもので、実物の完全な再現ではありません。実機は 2021 年に運休し、2024 年に営業終了が発表されています。',
    group: 'replica',
    design: dodonpa(),
    // 4両編成の実機相当の空気抵抗。1.0 に戻すと宙返りで脱線します
    settings: { restraint: 'harness', dragScale: 1.5 },
    expect: { kind: 'completes' },
  },
  {
    id: 'eejanaika',
    name: 'ええじゃないか（富士急ハイランド）を参考',
    description: '座席が前後に回る4次元コースター。高さ 76m から頭を下にして落ちます。公開スペックと要素の順番に合わせたもので、実物の再現ではありません。おすすめの視点は「乗客」です。',
    group: 'replica',
    design: eejanaika(),
    // 4次元座席・ショルダーハーネス。実機の拘束装置は確認できなかったためシミュレーター上の選択
    settings: { vehicle: 'wing4d', restraint: 'harness', seatRotation: true },
    expect: { kind: 'completes' },
  },
  {
    id: 'test-elements',
    name: '立体要素テストコース',
    description: 'ゼロGロール・インサイドレイブンターン・垂直落下を1つずつ配置したテスト用コース（Issue #25）',
    group: 'safe',
    design: testElements(),
    settings: { restraint: 'harness' },
    expect: { kind: 'completes' },
  },
];

export const clonePreset = (id: string) => clone(PRESETS.find((p) => p.id === id)!.design);
