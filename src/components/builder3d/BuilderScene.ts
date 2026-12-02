/**
 * 3Dビルダーの Three.js シーン管理
 *
 * - 地面・方位表示
 * - 配置済みピースの線路メッシュを描画
 * - 末尾の出口にゴースト（次に配置されるピース）を半透明で表示
 * - orbit カメラ（マウス/タッチで回転・ズーム）
 * - ドラッグ：ピックされたピースを水平方向にスライド
 */

import * as THREE from 'three';
import { buildPieceChain, type PlacedPiece, type BuiltPiece, PIECES_3D_BY_KIND, initialSocket } from './pieces3d';
import { buildCourseFromPieces } from './courseBuilder3d';
import { buildTrack } from '../coasterTrack';

export type Hover = { pieceId: string | null };

export class BuilderScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);

  private trackGroup = new THREE.Group();
  private ghostGroup = new THREE.Group();
  private marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffdd33 }),
  );
  private resizeObserver: ResizeObserver;

  /** orbit カメラ */
  orbit = { angle: Math.PI / 2, elevation: 0.6, radius: 80, target: new THREE.Vector3(0, 5, 20) };
  /** ユーザーがカメラ操作したら以後の自動フィットは無効化 */
  userControlledCamera = false;
  /** 選択中のピースID */
  selectedId: string | null = null;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';

    this.scene.background = new THREE.Color(0x0a1628);

    // 地面
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: 0x1b2e3f, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    // グリッド
    const grid = new THREE.GridHelper(400, 40, 0x334155, 0x1e293b);
    this.scene.add(grid);

    // 方位コンパス
    const ax = new THREE.AxesHelper(5);
    ax.position.y = 0.05;
    this.scene.add(ax);

    // ライト
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    const dir = new THREE.DirectionalLight(0xffffff, 0.8);
    dir.position.set(40, 80, 30);
    this.scene.add(dir);

    this.scene.add(this.trackGroup);
    this.scene.add(this.ghostGroup);
    this.scene.add(this.marker);
    this.marker.visible = false;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = Math.max(w / h, 0.01);
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.resizeObserver.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** ピース列を反映して線路メッシュを再生成する */
  setPieces(pieces: PlacedPiece[]) {
    this.trackGroup.clear();
    const built = buildPieceChain(pieces);

    // 立体要素（loop / segment）を含む場合は buildTrack の samples で正確に描画する。
    // そうでない場合は、ピースの waypoints を直接 CatmullRom で結ぶ簡易描画で十分。
    const hasElement = built.some((b) => b.geom.element);
    let drawnAsTrack = false;
    if (hasElement && pieces.length >= 3) {
      drawnAsTrack = this.drawAsTrack(pieces, built);
    }
    if (!drawnAsTrack) {
      for (const b of built) {
        const mesh = this.buildPieceMesh(b);
        mesh.userData.pieceId = b.piece.id;
        this.trackGroup.add(mesh);
      }
    }

    // 末尾の出口を黄色マーカーで表示
    if (built.length > 0) {
      const tail = built[built.length - 1].geom.exit;
      this.marker.position.copy(tail.pos);
      this.marker.visible = true;
    } else {
      const init = initialSocket();
      this.marker.position.copy(init.pos);
      this.marker.visible = true;
    }

    // コース全体の重心・サイズに応じて orbit ターゲットと距離を更新
    this.fitCameraToTrack();
  }

  private fitCameraToTrack() {
    if (this.userControlledCamera) return;
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    this.trackGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        tmp.setFromObject(o);
        box.union(tmp);
      }
    });
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const diag = size.length();
    this.orbit.target.copy(center);
    this.orbit.radius = Math.max(30, Math.min(300, diag * 1.2));
    // 斜め前方からの俯瞰視点
    this.orbit.angle = Math.PI * 0.75;
    this.orbit.elevation = 0.5;
  }

  /**
   * CourseDesign → buildTrack で全体の samples を取り、ピースごとに色分けして描画。
   * 立体ループ・ロール・レイブンなどを実物に近い3D形状で表示できる。
   * 成功したら true を返す。
   */
  private drawAsTrack(pieces: PlacedPiece[], built: BuiltPiece[]): boolean {
    const r = buildCourseFromPieces(pieces);
    if (!r.ok) return false;
    let track;
    try {
      track = buildTrack(r.design, 0.5);
    } catch {
      return false;
    }
    // design.waypoints から各ピースの入口・出口ラベルの u 値を取り、ピースごとに samples を切り出す。
    const d = r.design;
    const labelToU = new Map<string, number>();
    const planWaypointU: number[] = [];
    // buildTrack 内の plan.waypointU は track には含まれない。代わりに、
    // ラベル付きウェイポイントの pos と samples.pos との最近傍で u を推定する。
    const labeledIdxs = d.waypoints
      .map((w, i) => ({ i, label: w[4] as string | undefined, pos: new THREE.Vector3(w[0], w[2], w[1]) }))
      .filter((w) => w.label);
    const ss = track.samples;
    for (const lw of labeledIdxs) {
      let bestI = 0;
      let bestD = Infinity;
      for (let j = 0; j < ss.length; j++) {
        const dd = ss[j].pos.distanceTo(lw.pos);
        if (dd < bestD) { bestD = dd; bestI = j; }
      }
      if (lw.label) labelToU.set(lw.label, bestI);
      planWaypointU.push(bestI);
    }

    for (let i = 0; i < built.length; i++) {
      const b = built[i];
      const inKey = i === 0 ? 'p0-in' : `p${i - 1}-out`;
      const inIdx = labelToU.get(inKey);
      const outIdx = labelToU.get(`p${i}-out`);
      if (inIdx === undefined || outIdx === undefined) continue;
      const lo = Math.min(inIdx, outIdx);
      const hi = Math.max(inIdx, outIdx);
      const slice = ss.slice(lo, hi + 1).map((s) => s.pos.clone());
      if (slice.length < 2) continue;
      const def = PIECES_3D_BY_KIND[b.piece.kind];
      const color = new THREE.Color(def.color).getHex();
      const mesh = this.buildTubeFromPoints(slice, color, 1);
      mesh.userData.pieceId = b.piece.id;
      this.trackGroup.add(mesh);
    }
    return true;
  }

  /** ゴースト（次に配置するピースのプレビュー）を表示 */
  setGhost(pieces: PlacedPiece[], ghostKind: string | null) {
    this.ghostGroup.clear();
    if (!ghostKind) return;
    const def = PIECES_3D_BY_KIND[ghostKind as keyof typeof PIECES_3D_BY_KIND];
    if (!def) return;
    const built = buildPieceChain(pieces);
    const tail = built.length > 0 ? built[built.length - 1].geom.exit : initialSocket();
    const geom = def.build(tail);
    const mesh = this.buildPieceMeshRaw(geom.waypoints, 0xffffff, 0.4);
    this.ghostGroup.add(mesh);
  }

  /** ピース1個の線路メッシュを生成 */
  private buildPieceMesh(b: BuiltPiece): THREE.Group {
    const def = PIECES_3D_BY_KIND[b.piece.kind];
    const color = new THREE.Color(def.color).getHex();
    return this.buildPieceMeshRaw(b.geom.waypoints, color, 1);
  }

  private buildPieceMeshRaw(wps: Array<{ pos: THREE.Vector3; sigma: number }>, color: number, opacity: number): THREE.Group {
    const pts = wps.map((w) => w.pos.clone());
    return this.buildTubeFromPoints(pts, color, opacity);
  }

  private buildTubeFromPoints(pts: THREE.Vector3[], color: number, opacity: number): THREE.Group {
    const g = new THREE.Group();
    if (pts.length < 2) return g;
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const tubeGeom = new THREE.TubeGeometry(curve, Math.max(8, pts.length * 2), 0.35, 8, false);
    const mat = new THREE.MeshStandardMaterial({
      color,
      metalness: 0.2,
      roughness: 0.6,
      transparent: opacity < 1,
      opacity,
    });
    const tube = new THREE.Mesh(tubeGeom, mat);
    g.add(tube);
    // 入口の球
    const startDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x66ccff, transparent: opacity < 1, opacity }),
    );
    startDot.position.copy(pts[0]);
    g.add(startDot);
    return g;
  }

  /** orbit カメラ更新 */
  updateCamera() {
    const { angle, elevation, radius, target } = this.orbit;
    const x = target.x + radius * Math.cos(elevation) * Math.cos(angle);
    const y = target.y + radius * Math.sin(elevation);
    const z = target.z + radius * Math.cos(elevation) * Math.sin(angle);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(target);
  }

  render() {
    this.updateCamera();
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * マウス座標 (NDC) から光線を飛ばして、どのピースがピックされたか返す。
   * 戻り値はピースID。空ならnull。
   */
  pickPiece(ndcX: number, ndcY: number): string | null {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hits = raycaster.intersectObjects(this.trackGroup.children, true);
    if (hits.length === 0) return null;
    let cur: THREE.Object3D | null = hits[0].object;
    while (cur && !cur.userData.pieceId) cur = cur.parent;
    return cur?.userData.pieceId ?? null;
  }
}
