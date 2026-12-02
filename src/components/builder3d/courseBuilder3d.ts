/**
 * Piece3D 列 → CourseDesign への変換
 *
 * 各ピースの geom.waypoints を順に CourseDesign.waypoints に積む。
 * 立体要素（SegmentElement / LoopElement）を持つピースは、入口と出口に
 * 自動ラベルを振り、elements に加える。
 */

import type { CourseDesign, SegmentElement, LoopElement, TrackElement, Waypoint } from '../coasterTrack';
import { buildPieceChain, PIECES_3D_BY_KIND, type PlacedPiece } from './pieces3d';

export type BuildResult3D =
  | { ok: true; design: CourseDesign }
  | { ok: false; error: string };

export function buildCourseFromPieces(
  pieces: PlacedPiece[],
  options: { closed?: boolean } = {},
): BuildResult3D {
  const closed = options.closed !== false;
  if (pieces.length === 0) {
    return { ok: false, error: 'ピースがありません' };
  }

  const stationIdx = pieces.findIndex((p) => p.kind === 'station');
  if (stationIdx === -1) {
    return { ok: false, error: '駅ピースがありません' };
  }

  // 駅を先頭にしてローテート
  const rotated = [...pieces.slice(stationIdx), ...pieces.slice(0, stationIdx)];

  const built = buildPieceChain(rotated);
  if (built.length === 0) {
    return { ok: false, error: 'ピースを組み立てられません' };
  }

  const waypoints: Waypoint[] = [];
  const elements: TrackElement[] = [];
  const zones: CourseDesign['zones'] = [];

  // 各ピースの入口・出口にラベルを振る（必要なぶんだけ）
  const labelFor = (i: number, side: 'in' | 'out') => `p${i}-${side}`;

  // 駅ゾーン：先頭 station ピース全体
  const stationOutLabel = labelFor(0, 'out');
  // リフトゾーン：lift ピース
  // ブレーキゾーン：brake ピース

  for (let i = 0; i < built.length; i++) {
    const { piece, geom } = built[i];
    const def = PIECES_3D_BY_KIND[piece.kind];

    // このピースのウェイポイント列（前のピースの最後と重複するので最初は除く）
    const wp = geom.waypoints;
    const startIdx = i === 0 ? 0 : 1;

    // ピース i の実際の「入口ウェイポイント」のラベル
    // i=0 は p0-in、それ以外は前ピースの出口 (p{i-1}-out) が入口と同じ点
    const inLabel = i === 0 ? labelFor(0, 'in') : labelFor(i - 1, 'out');
    const outLabel = labelFor(i, 'out');

    for (let j = startIdx; j < wp.length; j++) {
      const p = wp[j];
      let label: string | undefined;
      if (j === 0 && i === 0) label = inLabel;
      else if (j === wp.length - 1) label = outLabel;

      waypoints.push([p.pos.x, p.pos.z, p.pos.y, p.sigma, label] as Waypoint);
    }

    // ゾーン
    if (piece.kind === 'station' && i === 0) {
      // 駅ゾーンは最後のピース (最後の wp) → 駅入口 で閉じる
      // ここでは暫定で後述
    }
    if (piece.kind === 'lift') {
      zones.push({ kind: 'lift', from: inLabel, to: outLabel });
    }
    if (piece.kind === 'brake') {
      zones.push({ kind: 'brake', from: inLabel, to: outLabel });
    }

    // 立体要素
    if (geom.element) {
      if (geom.element.kind === 'segment' && geom.element.segments) {
        const el: SegmentElement = {
          type: 'segment',
          from: inLabel,
          to: outLabel,
          segments: geom.element.segments,
          label: def.label,
        };
        elements.push(el);
      } else if (geom.element.kind === 'loop' && geom.element.loop) {
        const el: LoopElement = {
          type: 'loop',
          from: inLabel,
          to: outLabel,
          ...geom.element.loop,
        };
        elements.push(el);
      }
    }
  }

  // 駅ゾーン：最後のピースの出口から駅の入口まで
  const lastPieceOutLabel = labelFor(built.length - 1, 'out');

  // 駅出口から到達すべき最高地点までの高度差を見て、乗り越えられる発車速度を決める。
  // lift ピースがあれば巻き上げで解決されるので不要。
  const hasLift = pieces.some((p) => p.kind === 'lift');
  const stationExitY = built[0].geom.waypoints[built[0].geom.waypoints.length - 1].pos.y;
  let maxYAfterStation = stationExitY;
  for (let i = 1; i < built.length; i++) {
    for (const w of built[i].geom.waypoints) {
      if (w.pos.y > maxYAfterStation) maxYAfterStation = w.pos.y;
    }
  }
  const dh = maxYAfterStation - stationExitY;
  // 到達に必要な速度 + 3 m/s のマージン（摩擦と頂上での余裕）
  const stationSpeed = !hasLift && dh > 0.5 ? Math.sqrt(2 * 9.81 * dh) + 3 : undefined;

  if (closed) {
    zones.unshift({ kind: 'station', from: lastPieceOutLabel, to: stationOutLabel, speed: stationSpeed });
  } else {
    // 未連結：末尾の出口方向に線路を少し延ばしてから、空中で切れたように
    // 急降下しつつ駅の裏側に戻るダミー延長を追加（列車は空中から落下する）
    const lastBuilt = built[built.length - 1];
    const exit = lastBuilt.geom.exit;
    const extendLen = 12; // 出口の先にまっすぐ伸ばす距離
    const extTan = exit.tan.clone().normalize();
    const extEnd = exit.pos.clone().addScaledVector(extTan, extendLen);
    const extLabel = 'ext-end';
    waypoints.push([extEnd.x, extEnd.z, extEnd.y, 3, extLabel] as Waypoint);

    // 駅入口の少し手前まで、ゆるやかに降ろして戻る中継点
    const stationEntry = built[0].geom.waypoints[0].pos;
    const mid = extEnd.clone().add(stationEntry).multiplyScalar(0.5);
    mid.y = Math.max(0, Math.min(extEnd.y, stationEntry.y) - 2);
    waypoints.push([mid.x, mid.z, mid.y, 10, undefined] as Waypoint);

    // 「末尾の延長～駅の手前～駅の入口」を駅ゾーン扱いにして減速させる
    zones.unshift({ kind: 'brake', from: extLabel, to: stationOutLabel });
    // 駅ピース本体を station ゾーンにして、必要なら発車速度を上げる
    zones.unshift({ kind: 'station', from: labelFor(0, 'in'), to: stationOutLabel, speed: stationSpeed });
  }

  const design: CourseDesign = {
    waypoints,
    planSmoothing: 5,
    zones,
    controlPoints: Math.max(400, waypoints.length * 8),
    maxBankDeg: 60,
    bankSmoothing: 6,
    elements: elements.length > 0 ? elements : undefined,
  };

  return { ok: true, design };
}
