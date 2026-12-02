/**
 * 3Dビルダーの Three.js シーン管理
 *
 * - シミュレーターと同じ見た目（空・地面・3本線路・枕木・支柱・ループ骨組み）
 * - 配置済みピースのメッシュを描画
 * - 末尾の出口にゴースト（次に配置されるピース）を半透明で表示
 * - orbit カメラ（マウス/タッチで回転・ズーム）
 */

import * as THREE from 'three';
import { buildPieceChain, type PlacedPiece, PIECES_3D_BY_KIND, initialSocket } from './pieces3d';
import { buildCourseFromPieces } from './courseBuilder3d';
import { buildTrack, type Track, type Zone } from '../coasterTrack';

const ZONE_COLORS: Record<Zone, number> = {
  free: 0x8b6914,
  station: 0x3a7bd5,
  lift: 0x3d434a,
  trim: 0xe0a030,
  brake: 0xc0392b,
  launch: 0xff6600,
};

function disposeTree(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}

export class BuilderScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);

  private trackGroup: THREE.Group | null = null;
  private ghostGroup = new THREE.Group();
  private marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffdd33 }),
  );
  private resizeObserver: ResizeObserver;

  /** orbit カメラ */
  orbit = { angle: Math.PI / 2, elevation: 0.55, radius: 120, target: new THREE.Vector3(0, 5, 0) };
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

    // シミュレーターと同じ空色背景・フォグ
    this.scene.background = new THREE.Color(0x9fcbe3);
    this.scene.fog = new THREE.FogExp2(0x9fcbe3, 0.0035);
    this.scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a6b3a, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(120, 200, 80);
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1600, 1600),
      new THREE.MeshStandardMaterial({ color: 0x5c8a4a, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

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
  setPieces(pieces: PlacedPiece[], closed = false) {
    if (this.trackGroup) {
      this.scene.remove(this.trackGroup);
      disposeTree(this.trackGroup);
      this.trackGroup = null;
    }
    const built = buildPieceChain(pieces);

    // CourseDesign → Track を試みる。失敗（ピース数不足など）したら簡易描画にフォールバック。
    // 未連結モードでは buildTrack の閉ループ描画はせず、open 描画にする。
    const r = closed && pieces.length >= 3
      ? buildCourseFromPieces(pieces, { closed: true })
      : { ok: false as const, error: 'open' };
    let track: Track | null = null;
    if (r.ok) {
      try { track = buildTrack(r.design, 0.5); } catch { track = null; }
    }

    const g = new THREE.Group();
    if (track) {
      this.buildSimLikeTrack(g, track);
    } else {
      // 簡易描画：ピースが少ない時や buildTrack が失敗した時でも
      // レール 3 本 + 枕木の「それっぽい線路」を描く
      this.buildOpenTrack(g, built);
    }
    this.trackGroup = g;
    this.scene.add(g);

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

    this.fitCameraToTrack();
  }

  /** SimScene と同じ見た目で線路を描く */
  private buildSimLikeTrack(g: THREE.Group, track: Track) {
    const steel = new THREE.MeshStandardMaterial({ color: 0xaab4bd, metalness: 0.8, roughness: 0.3 });
    const samples = track.samples;

    // 中央チューブ
    g.add(new THREE.Mesh(new THREE.TubeGeometry(track.curve, Math.round(track.length * 2), 0.08, 6, true), steel));

    // 左右レール
    const left: THREE.Vector3[] = [];
    const right: THREE.Vector3[] = [];
    for (let i = 0; i < samples.length; i += 2) {
      const { pos, bin } = samples[i];
      left.push(pos.clone().addScaledVector(bin, -0.5));
      right.push(pos.clone().addScaledVector(bin, 0.5));
    }
    for (const pts of [left, right]) {
      g.add(new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), pts.length * 2, 0.07, 5, true),
        steel,
      ));
    }

    // 枕木（ゾーンごとに色分け）
    const tieStep = 3;
    const tieCount = Math.ceil(samples.length / tieStep);
    const ties = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.4, 0.1, 0.25),
      new THREE.MeshStandardMaterial(),
      tieCount,
    );
    const m = new THREE.Matrix4();
    const back = new THREE.Vector3();
    const color = new THREE.Color();
    for (let k = 0; k < tieCount; k++) {
      const p = samples[k * tieStep];
      m.makeBasis(p.bin, p.nor, back.copy(p.tan).negate()).setPosition(p.pos);
      ties.setMatrixAt(k, m);
      ties.setColorAt(k, color.setHex(ZONE_COLORS[track.at(p.s).zone]));
    }
    g.add(ties);

    // 支柱
    const minGap = Math.round(20 / track.sampleStep);
    const hasTrackBelow = (i: number) => {
      const p = samples[i].pos;
      for (let j = 0; j < samples.length; j += 2) {
        const d = Math.abs(i - j);
        if (Math.min(d, samples.length - d) < minGap) continue;
        const q = samples[j].pos;
        if (q.y < p.y && Math.hypot(q.x - p.x, q.z - p.z) < 1.5) return true;
      }
      return false;
    };
    const poleIdx: number[] = [];
    for (let i = 0; i < samples.length; i += 16) {
      if (samples[i].pos.y > 1.5 && !hasTrackBelow(i)) poleIdx.push(i);
    }
    const poles = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.08, 0.11, 1, 6),
      new THREE.MeshStandardMaterial({ color: 0x8d969e }),
      Math.max(1, poleIdx.length),
    );
    poleIdx.forEach((i, k) => {
      const p = samples[i].pos;
      m.makeScale(1, p.y, 1).setPosition(p.x, p.y / 2, p.z);
      poles.setMatrixAt(k, m);
    });
    poles.count = poleIdx.length;
    g.add(poles);

    // ループ骨組み
    if (track.loopRanges && track.loopRanges.length > 0) {
      const ringMat = new THREE.MeshStandardMaterial({ color: 0x8d969e });
      for (const lr of track.loopRanges) {
        const loopSamples = samples.filter((s) => {
          const u = s.u;
          return lr.uFrom <= lr.uTo ? u >= lr.uFrom && u < lr.uTo : u >= lr.uFrom || u < lr.uTo;
        });
        if (loopSamples.length < 4) continue;
        const topSample = loopSamples.reduce((a, b) => (a.pos.y > b.pos.y ? a : b));
        const entrySample = loopSamples[0];
        const radius = topSample.pos.distanceTo(entrySample.pos) / 2;
        const supportPositions = [
          loopSamples[Math.floor(loopSamples.length * 0.1)],
          loopSamples[Math.floor(loopSamples.length * 0.9)],
        ];
        for (const sp of supportPositions) {
          if (sp.pos.y > 1.5) {
            const poleH = sp.pos.y;
            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, poleH, 6), ringMat);
            pole.position.set(sp.pos.x, poleH / 2, sp.pos.z);
            g.add(pole);
          }
        }
        const archCount = 4;
        for (let ai = 0; ai < archCount; ai++) {
          const t = (ai + 0.5) / archCount;
          const sp = loopSamples[Math.floor(t * loopSamples.length)];
          if (sp.pos.y < 2) continue;
          for (const sign of [1, -1]) {
            const groundPt = sp.pos.clone().addScaledVector(sp.bin, sign * radius * 0.6);
            groundPt.y = 0;
            const archLen = sp.pos.distanceTo(groundPt);
            const midPt = sp.pos.clone().add(groundPt).multiplyScalar(0.5);
            const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, archLen, 5), ringMat);
            arch.position.copy(midPt);
            const up2 = new THREE.Vector3(0, 1, 0);
            const dir2 = groundPt.clone().sub(sp.pos).normalize();
            arch.quaternion.setFromUnitVectors(up2, dir2);
            g.add(arch);
          }
        }
      }
    }
  }

  /**
   * 未完成コース用の簡易線路描画。
   * 各ピースの waypoints を繋いで CatmullRom でカーブ化し、
   * 中央チューブ + 左右レール + 枕木を Frenet フレームで配置する。
   */
  private buildOpenTrack(g: THREE.Group, built: ReturnType<typeof buildPieceChain>) {
    if (built.length === 0) return;
    // ピースごとの入口 zone ラベル（駅/リフト/ブレーキのみ色分け）
    const pieceZones: Zone[] = built.map((b) => {
      if (b.piece.kind === 'station') return 'station';
      if (b.piece.kind === 'lift') return 'lift';
      if (b.piece.kind === 'brake') return 'brake';
      return 'free';
    });

    // 全 waypoints を連結（ピース境界の重複は除去）
    const pts: THREE.Vector3[] = [];
    const ptsZone: Zone[] = [];
    for (let i = 0; i < built.length; i++) {
      const wp = built[i].geom.waypoints;
      const startIdx = i === 0 ? 0 : 1;
      for (let j = startIdx; j < wp.length; j++) {
        pts.push(wp[j].pos.clone());
        ptsZone.push(pieceZones[i]);
      }
    }
    if (pts.length < 2) return;

    const steel = new THREE.MeshStandardMaterial({ color: 0xaab4bd, metalness: 0.8, roughness: 0.3 });
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const segCount = Math.max(32, pts.length * 8);

    // 中央チューブ
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segCount, 0.08, 6, false), steel));

    // Frenet フレームでレール・枕木位置を決める
    const samples: { pos: THREE.Vector3; tan: THREE.Vector3; bin: THREE.Vector3; nor: THREE.Vector3; zone: Zone }[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i <= segCount; i++) {
      const t = i / segCount;
      const pos = curve.getPoint(t);
      const tan = curve.getTangent(t).normalize();
      // 右方向ベクトル（水平方向を優先）
      const bin = new THREE.Vector3().crossVectors(up, tan).normalize();
      if (bin.lengthSq() < 0.1) bin.set(1, 0, 0);
      const nor = new THREE.Vector3().crossVectors(tan, bin).normalize();
      // 現在位置に最も近い waypoint の zone を適用
      const nearestIdx = Math.min(ptsZone.length - 1, Math.floor(t * (ptsZone.length - 1) + 0.5));
      samples.push({ pos, tan, bin, nor, zone: ptsZone[nearestIdx] });
    }

    // 左右レール
    const left: THREE.Vector3[] = [];
    const right: THREE.Vector3[] = [];
    for (let i = 0; i < samples.length; i += 2) {
      const { pos, bin } = samples[i];
      left.push(pos.clone().addScaledVector(bin, -0.5));
      right.push(pos.clone().addScaledVector(bin, 0.5));
    }
    for (const list of [left, right]) {
      if (list.length < 2) continue;
      g.add(new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(list, false, 'centripetal'), list.length * 2, 0.07, 5, false),
        steel,
      ));
    }

    // 枕木（ゾーン色分け）
    const tieStep = 4;
    const tieCount = Math.ceil(samples.length / tieStep);
    const ties = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.4, 0.1, 0.25),
      new THREE.MeshStandardMaterial(),
      tieCount,
    );
    const m = new THREE.Matrix4();
    const back = new THREE.Vector3();
    const color = new THREE.Color();
    let k = 0;
    for (let i = 0; i < samples.length && k < tieCount; i += tieStep, k++) {
      const s = samples[i];
      m.makeBasis(s.bin, s.nor, back.copy(s.tan).negate()).setPosition(s.pos);
      ties.setMatrixAt(k, m);
      ties.setColorAt(k, color.setHex(ZONE_COLORS[s.zone]));
    }
    ties.count = k;
    g.add(ties);

    // 支柱（高さ 1.5m 以上の点に 20 サンプルおきに立てる）
    const poleIdx: number[] = [];
    for (let i = 0; i < samples.length; i += 20) {
      if (samples[i].pos.y > 1.5) poleIdx.push(i);
    }
    if (poleIdx.length > 0) {
      const poles = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.08, 0.11, 1, 6),
        new THREE.MeshStandardMaterial({ color: 0x8d969e }),
        poleIdx.length,
      );
      poleIdx.forEach((i, idx) => {
        const p = samples[i].pos;
        m.makeScale(1, p.y, 1).setPosition(p.x, p.y / 2, p.z);
        poles.setMatrixAt(idx, m);
      });
      g.add(poles);
    }
  }

  private fitCameraToTrack() {
    if (this.userControlledCamera) return;
    if (!this.trackGroup) return;
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    this.trackGroup.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.InstancedMesh) {
        tmp.setFromObject(o);
        box.union(tmp);
      }
    });
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const diag = size.length();
    this.orbit.target.copy(center);
    this.orbit.radius = Math.max(40, Math.min(400, diag * 1.3));
    this.orbit.angle = Math.PI * 0.75;
    this.orbit.elevation = 0.45;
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
    const pts = geom.waypoints.map((w) => w.pos.clone());
    if (pts.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.max(8, pts.length * 2), 0.25, 8, false),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.45,
        emissive: 0x6ea8ff,
        emissiveIntensity: 0.4,
      }),
    );
    this.ghostGroup.add(tube);
  }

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

  pickPiece(ndcX: number, ndcY: number): string | null {
    if (!this.trackGroup) return null;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hits = raycaster.intersectObjects(this.trackGroup.children, true);
    if (hits.length === 0) return null;
    let cur: THREE.Object3D | null = hits[0].object;
    while (cur && !cur.userData.pieceId) cur = cur.parent;
    return cur?.userData.pieceId ?? null;
  }
}
