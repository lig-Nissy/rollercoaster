/**
 * 3Dビルダーのデータ構造・接続ロジック・CourseDesign 変換を検証する
 *
 *   npx tsx scripts/validateBuilder3d.ts
 *
 * 判定:
 *   - 各 Piece3DKind について、入口から出口への連続性（位置が離れすぎない）
 *   - 代表的な組み合わせ（駅→直線→右カーブ→...→駅）が CourseDesign に変換できる
 *   - 変換結果の CourseDesign が buildSimTrack で成功する
 */

import * as THREE from 'three';
import { PIECES_3D, initialSocket, buildPieceChain, type PlacedPiece } from '../src/components/builder3d/pieces3d';
import { buildCourseFromPieces } from '../src/components/builder3d/courseBuilder3d';
import { buildSimTrack, DEFAULT_SETTINGS } from '../src/components/simulator/simEngine';

let failed = 0;

function check(name: string, cond: boolean, details?: string) {
  if (cond) {
    process.stdout.write(`  ✅ ${name}\n`);
  } else {
    process.stdout.write(`  ❌ ${name}${details ? '：' + details : ''}\n`);
    failed++;
  }
}

// -----------------------------------------------------------------------------
// 1. 各ピースの単体テスト
// -----------------------------------------------------------------------------

process.stdout.write('\n[1] 各ピース種別の単体テスト\n');
for (const def of PIECES_3D) {
  const inSock = initialSocket();
  const geom = def.build(inSock);

  const name = `${def.label}（${def.kind}）`;
  // ウェイポイントが最低2点
  if (geom.waypoints.length < 2) {
    check(name + '：ウェイポイント2点以上', false);
    continue;
  }
  // 入口のウェイポイントは入口と一致
  const start = geom.waypoints[0].pos;
  const okStart = start.distanceTo(inSock.pos) < 0.01;
  // 出口の tan が単位ベクトル
  const okTan = Math.abs(geom.exit.tan.length() - 1) < 0.01;
  // 出口の up が単位ベクトル
  const okUp = Math.abs(geom.exit.up.length() - 1) < 0.01;
  check(name, okStart && okTan && okUp,
    `start=${okStart} tan=${okTan}(${geom.exit.tan.length().toFixed(2)}) up=${okUp}(${geom.exit.up.length().toFixed(2)})`);
}

// -----------------------------------------------------------------------------
// 2. ピース列の連続性
// -----------------------------------------------------------------------------

process.stdout.write('\n[2] 連続配置の連続性\n');
{
  const pieces: PlacedPiece[] = [
    { id: '1', kind: 'station' },
    { id: '2', kind: 'straight' },
    { id: '3', kind: 'curve_r' },
    { id: '4', kind: 'straight' },
    { id: '5', kind: 'curve_r' },
    { id: '6', kind: 'straight' },
    { id: '7', kind: 'curve_r' },
    { id: '8', kind: 'straight' },
    { id: '9', kind: 'curve_r' },
  ];
  const built = buildPieceChain(pieces);
  check('ピース数一致', built.length === pieces.length);

  // 隣接ピースの出口と入口が一致
  let allConnect = true;
  for (let i = 1; i < built.length; i++) {
    const prev = built[i - 1].geom.exit.pos;
    const next = built[i].inSock.pos;
    if (prev.distanceTo(next) > 0.01) {
      allConnect = false;
      break;
    }
  }
  check('隣接ピースの接続が連続', allConnect);
}

// -----------------------------------------------------------------------------
// 3. 代表コースの CourseDesign 変換
// -----------------------------------------------------------------------------

process.stdout.write('\n[3] CourseDesign への変換\n');
{
  // 駅 → 巻き上げ → 直線 → 右4回 → ブレーキ の単純なコース
  const pieces: PlacedPiece[] = [
    { id: '1', kind: 'station' },
    { id: '2', kind: 'lift' },
    { id: '3', kind: 'down' },
    { id: '4', kind: 'straight' },
    { id: '5', kind: 'curve_r' },
    { id: '6', kind: 'straight' },
    { id: '7', kind: 'curve_r' },
    { id: '8', kind: 'straight' },
    { id: '9', kind: 'curve_r' },
    { id: '10', kind: 'straight' },
    { id: '11', kind: 'curve_r' },
    { id: '12', kind: 'straight' },
    { id: '13', kind: 'brake' },
  ];

  const r = buildCourseFromPieces(pieces);
  check('変換が成功する', r.ok, !r.ok ? r.error : undefined);

  if (r.ok) {
    const d = r.design;
    check('ウェイポイント数 > 10', d.waypoints.length > 10);
    check('zones に station が含まれる', d.zones.some((z) => z.kind === 'station'));
    check('zones に lift が含まれる', d.zones.some((z) => z.kind === 'lift'));
    check('zones に brake が含まれる', d.zones.some((z) => z.kind === 'brake'));
  }
}

// -----------------------------------------------------------------------------
// 4. 立体要素を含む変換
// -----------------------------------------------------------------------------

process.stdout.write('\n[4] 立体要素を含む変換\n');
{
  const pieces: PlacedPiece[] = [
    { id: '1', kind: 'station' },
    { id: '2', kind: 'lift' },
    { id: '3', kind: 'down' },
    { id: '4', kind: 'loop' },
    { id: '5', kind: 'straight' },
    { id: '6', kind: 'zero_g_roll' },
    { id: '7', kind: 'straight' },
    { id: '8', kind: 'brake' },
  ];

  const r = buildCourseFromPieces(pieces);
  check('変換が成功する', r.ok, !r.ok ? r.error : undefined);
  if (r.ok) {
    const d = r.design;
    const loops = d.elements?.filter((e) => e.type === 'loop') ?? [];
    const segs = d.elements?.filter((e) => e.type === 'segment') ?? [];
    check('loop 要素が含まれる', loops.length === 1);
    check('segment 要素が含まれる（ゼロGロール）', segs.length === 1);
  }
}

// -----------------------------------------------------------------------------
// 5. 変換結果が buildSimTrack で通る
// -----------------------------------------------------------------------------

process.stdout.write('\n[5] buildSimTrack が成功する\n');
{
  // ループを閉じるため、方向が一周戻るピース列を使う
  const pieces: PlacedPiece[] = [
    { id: '1', kind: 'station' },
    { id: '2', kind: 'lift' },
    { id: '3', kind: 'down' },
    { id: '4', kind: 'straight' },
    { id: '5', kind: 'curve_r' },
    { id: '6', kind: 'straight' },
    { id: '7', kind: 'curve_r' },
    { id: '8', kind: 'straight' },
    { id: '9', kind: 'curve_r' },
    { id: '10', kind: 'straight' },
    { id: '11', kind: 'curve_r' },
    { id: '12', kind: 'brake' },
  ];
  const r = buildCourseFromPieces(pieces);
  if (!r.ok) {
    check('buildSimTrack 以前に変換失敗', false, r.error);
  } else {
    try {
      const track = buildSimTrack(r.design, DEFAULT_SETTINGS);
      check('buildSimTrack が成功', track.length > 0, `length=${track.length.toFixed(1)}m`);
    } catch (e) {
      check('buildSimTrack が例外なし', false, (e as Error).message);
    }
  }
}

// -----------------------------------------------------------------------------

process.stdout.write(`\n${failed === 0 ? '✅ すべてのチェックが通過' : `❌ ${failed} 件のチェック失敗`}\n`);
process.exit(failed === 0 ? 0 : 1);
