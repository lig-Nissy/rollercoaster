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

export function buildCourseFromPieces(pieces: PlacedPiece[]): BuildResult3D {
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
  const stationInLabel = labelFor(0, 'in');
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
  zones.unshift({ kind: 'station', from: lastPieceOutLabel, to: stationOutLabel });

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
