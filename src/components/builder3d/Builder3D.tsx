'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PIECES_3D, type Piece3DKind, type PlacedPiece } from './pieces3d';
import { buildCourseFromPieces } from './courseBuilder3d';
import { BuilderScene } from './BuilderScene';
import { pickRandomMissions, type Mission } from './missions';

type Category = 'basic' | 'slope' | 'advanced' | 'special';
const CATEGORY_LABEL: Record<Category, string> = {
  basic: '基本',
  slope: '高低差',
  special: '駅・制動',
  advanced: '立体要素',
};

const DRAG_MIME = 'application/x-piece3d-kind';

let nextId = 2;
function genId() {
  return `p${nextId++}`;
}

export default function Builder3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BuilderScene | null>(null);
  const [pieces, setPieces] = useState<PlacedPiece[]>([
    { id: 'p1', kind: 'station' },
  ]);
  const [ghost, setGhost] = useState<Piece3DKind | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [listOpen, setListOpen] = useState(false);
  const [closed, setClosed] = useState(false);
  const [missions, setMissions] = useState<Mission[]>([]);
  const rerollMissions = useCallback(() => setMissions(pickRandomMissions(2)), []);
  useEffect(() => {
    setMissions(pickRandomMissions(2));
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    const scene = new BuilderScene(containerRef.current);
    sceneRef.current = scene;

    let raf = 0;
    const loop = () => {
      scene.render();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    type DragMode = 'orbit' | 'pan';
    let drag: { mode: DragMode; lastX: number; lastY: number } | null = null;

    const modeFor = (ev: PointerEvent): DragMode => {
      // 右ドラッグ / 中ドラッグ / Shift+左 でパン、左ドラッグで回転
      if (ev.button === 1 || ev.button === 2) return 'pan';
      if (ev.shiftKey) return 'pan';
      return 'orbit';
    };

    const onDown = (ev: PointerEvent) => {
      if (ev.button !== 0 && ev.button !== 1 && ev.button !== 2) return;
      drag = { mode: modeFor(ev), lastX: ev.clientX, lastY: ev.clientY };
      (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId);
    };
    const onMove = (ev: PointerEvent) => {
      if (!drag || !sceneRef.current) return;
      const dx = ev.clientX - drag.lastX;
      const dy = ev.clientY - drag.lastY;
      drag.lastX = ev.clientX;
      drag.lastY = ev.clientY;
      const scene = sceneRef.current;

      if (drag.mode === 'orbit') {
        // ドラッグ方向にシーンが付いてくる（掴んで引っ張る感覚）
        scene.orbit.angle += dx * 0.006;
        // 下へドラッグ = 上から見下ろす方向へ（elevation を上げる）
        scene.orbit.elevation = Math.max(
          0.02,
          Math.min(Math.PI / 2 - 0.02, scene.orbit.elevation + dy * 0.006),
        );
      } else {
        // パン：ドラッグ方向にシーンが付いてくる
        const perPx = scene.orbit.radius * 0.0025;
        const a = scene.orbit.angle;
        const rx = -Math.sin(a);
        const rz = Math.cos(a);
        const fx = -Math.cos(a);
        const fz = -Math.sin(a);
        scene.orbit.target.x += (dx * rx + dy * fx) * perPx;
        scene.orbit.target.z += (dx * rz + dy * fz) * perPx;
      }
      scene.userControlledCamera = true;
    };
    const onUp = () => { drag = null; };
    const onWheel = (ev: WheelEvent) => {
      if (!sceneRef.current) return;
      ev.preventDefault();
      // 1ノッチ(100px)で約 1.08 倍 → 従来の 1/1.3 程度に鈍化
      const s = Math.exp(ev.deltaY * 0.0008);
      sceneRef.current.orbit.radius = Math.max(10, Math.min(500, sceneRef.current.orbit.radius * s));
      sceneRef.current.userControlledCamera = true;
    };
    // 右クリックメニューを抑制（パン操作のため）
    const onContextMenu = (ev: Event) => ev.preventDefault();

    const el = scene.renderer.domElement;
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', onContextMenu);

    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', onContextMenu);
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setPieces(pieces, closed);
    sceneRef.current?.setGhost(pieces, ghost);
  }, [pieces, ghost, closed]);

  // E2E 用：window.__builder3d.setPieces(['station','lift','loop',...]) でピース列を注入できる
  useEffect(() => {
    (window as unknown as { __builder3d?: unknown }).__builder3d = {
      setPieces: (kinds: Piece3DKind[]) => {
        setPieces(kinds.map((k) => ({ id: genId(), kind: k })));
      },
    };
  }, []);

  /** 末尾に追加 or 選択中ピースの直後に挿入 */
  const addPiece = useCallback((kind: Piece3DKind) => {
    setPieces((prev) => {
      if (!selectedId) return [...prev, { id: genId(), kind }];
      const idx = prev.findIndex((p) => p.id === selectedId);
      if (idx < 0) return [...prev, { id: genId(), kind }];
      const next = [...prev];
      next.splice(idx + 1, 0, { id: genId(), kind });
      return next;
    });
    setError(null);
  }, [selectedId]);

  const removeLast = useCallback(() => {
    setPieces((prev) => {
      if (prev.length <= 1) return prev;
      return prev.slice(0, -1);
    });
  }, []);

  const removeSelected = useCallback(() => {
    if (!selectedId) return;
    setPieces((prev) => {
      const target = prev.find((p) => p.id === selectedId);
      if (!target || target.kind === 'station') return prev;
      const next = prev.filter((p) => p.id !== selectedId);
      return next;
    });
    setSelectedId(null);
  }, [selectedId]);

  const reset = useCallback(() => {
    setPieces([{ id: 'p1', kind: 'station' }]);
    setSelectedId(null);
    setError(null);
  }, []);

  useEffect(() => {
    const el = sceneRef.current?.renderer.domElement;
    if (!el) return;
    const onClick = (ev: MouseEvent) => {
      if (!sceneRef.current) return;
      const rect = el.getBoundingClientRect();
      const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      const pickedId = sceneRef.current.pickPiece(ndcX, ndcY);
      setSelectedId(pickedId);
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        if (selectedId) {
          ev.preventDefault();
          removeSelected();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, removeSelected]);

  const simulatorUrl = useMemo(() => {
    if (pieces.length < 2) return null;
    const r = buildCourseFromPieces(pieces, { closed });
    if (!r.ok) return null;
    const missionParam = missions.length > 0 ? `&missions=${missions.map((m) => m.id).join(',')}` : '';
    return `/simulator?course=${encodeURIComponent(JSON.stringify(r.design))}${missionParam}&from=builder`;
  }, [pieces, missions, closed]);

  const checkBuild = useCallback(() => {
    const r = buildCourseFromPieces(pieces, { closed });
    if (!r.ok) setError(r.error);
    else setError(null);
  }, [pieces, closed]);

  const grouped: Record<Category, typeof PIECES_3D> = {
    basic: [],
    slope: [],
    special: [],
    advanced: [],
  };
  for (const p of PIECES_3D) grouped[p.category].push(p);

  // パレットからのドラッグ開始
  const handleDragStart = (ev: React.DragEvent, kind: Piece3DKind) => {
    ev.dataTransfer.setData(DRAG_MIME, kind);
    ev.dataTransfer.effectAllowed = 'copy';
    setGhost(kind);
  };
  const handleDragEnd = () => setGhost(null);

  // 3Dビュー上でドラッグオーバー → ゴースト表示継続
  const handleDragOver = (ev: React.DragEvent) => {
    if (ev.dataTransfer.types.includes(DRAG_MIME)) {
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'copy';
    }
  };
  const handleDrop = (ev: React.DragEvent) => {
    const kind = ev.dataTransfer.getData(DRAG_MIME) as Piece3DKind;
    if (!kind) return;
    ev.preventDefault();
    addPiece(kind);
    setGhost(null);
  };

  return (
    <div className="flex h-dvh flex-col bg-[#0f172a] text-white">
      <header className="flex items-center gap-3 border-b border-white/10 bg-[#1e293b] px-4 py-3">
        <Link href="/" className="rounded-md px-2 py-1 text-sm text-slate-300 hover:bg-white/10">
          ← トップへ
        </Link>
        <h1 className="mr-auto font-bold tracking-tight">🏗️ 3Dビルダー</h1>
        <button
          onClick={() => setPaletteOpen((v) => !v)}
          className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-sky-500"
        >
          {paletteOpen ? 'パレットを隠す' : 'パレットを表示'}
        </button>
      </header>

      <div className="relative flex-1 overflow-hidden">
        {/* 3Dビュー（全面） */}
        <div
          ref={containerRef}
          className="h-full w-full"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        />

        {/* 左上：操作説明 */}
        <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/50 px-3 py-2 text-xs text-slate-300">
          <div>左ドラッグ：視点回転</div>
          <div>右 or Shift+ドラッグ：視点移動</div>
          <div>ホイール：ズーム</div>
          <div>クリック：ピース選択</div>
          <div>パレットからドラッグ&ドロップで配置</div>
          <div>Delete：選択中を削除</div>
        </div>

        {/* ミッション */}
        <div className="absolute left-3 top-32 w-72 rounded-xl border border-amber-400/40 bg-black/70 p-3 text-xs text-slate-200 shadow-lg backdrop-blur">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-sm font-bold text-amber-300">🎯 今回のミッション</div>
            <button
              onClick={rerollMissions}
              className="rounded bg-white/10 px-2 py-0.5 text-[10px] hover:bg-white/20"
              title="お題をシャッフル"
            >
              🔄 ふり直し
            </button>
          </div>
          <ul className="space-y-2">
            {missions.map((m) => (
              <li key={m.id} className="rounded bg-white/5 px-2 py-1.5">
                <div className="font-bold text-amber-200">{m.title}</div>
                <div className="text-slate-300">{m.description}</div>
              </li>
            ))}
          </ul>
        </div>

        {/* 選択表示 */}
        {selectedId && (() => {
          const idx = pieces.findIndex((p) => p.id === selectedId);
          const sel = pieces[idx];
          const def = sel ? PIECES_3D.find((d) => d.kind === sel.kind) : null;
          return (
            <div className="absolute right-3 top-3 w-56 rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-xs shadow-lg backdrop-blur">
              <div className="mb-2 font-bold text-sky-300">
                {def ? `${def.emoji} ${def.label}` : selectedId}
                <span className="ml-1 text-slate-400 font-normal">（{idx + 1} 番目）</span>
              </div>
              <div className="mb-2 text-slate-300">
                パレットからドラッグ&ドロップすると<br />このピースの直後に挿入されます
              </div>
              <div className="flex gap-2">
                {sel?.kind !== 'station' && (
                  <button
                    onClick={removeSelected}
                    className="flex-1 rounded bg-red-600 px-2 py-1 text-white hover:bg-red-500"
                  >
                    削除
                  </button>
                )}
                <button
                  onClick={() => setSelectedId(null)}
                  className="flex-1 rounded border border-white/20 px-2 py-1 text-slate-300 hover:bg-white/10"
                >
                  選択解除
                </button>
              </div>
            </div>
          );
        })()}

        {/* ピースリストパネル */}
        {listOpen && (
          <div className="absolute bottom-16 left-1/2 max-h-60 w-96 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/10 bg-[#1e293b]/95 shadow-2xl backdrop-blur">
            <div className="sticky top-0 flex items-center justify-between border-b border-white/10 bg-[#0f172a]/80 px-3 py-2">
              <span className="text-xs font-bold text-slate-200">📋 ピースリスト</span>
              <button onClick={() => setListOpen(false)} className="text-xs text-slate-400 hover:text-white">✕</button>
            </div>
            <div className="p-2">
              {pieces.map((p, i) => {
                const def = PIECES_3D.find((d) => d.kind === p.kind);
                const isSel = p.id === selectedId;
                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedId(isSel ? null : p.id)}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs transition-colors ${
                      isSel ? 'bg-sky-500/30 text-sky-200' : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <span className="w-5 text-right text-slate-500">{i + 1}.</span>
                    <span>{def?.emoji}</span>
                    <span className="flex-1">{def?.label ?? p.kind}</span>
                    {p.kind !== 'station' && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setPieces((prev) => prev.filter((x) => x.id !== p.id));
                          if (selectedId === p.id) setSelectedId(null);
                        }}
                        className="rounded px-1.5 py-0.5 text-red-400 hover:bg-red-500/20 hover:text-red-300"
                      >
                        削除
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 下部：操作バー */}
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-2 rounded-xl bg-black/60 px-3 py-2 backdrop-blur">
          <div className="self-center text-xs text-slate-300">配置済み: {pieces.length}</div>
          <button
            onClick={() => setListOpen((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${listOpen ? 'border-sky-400/60 bg-sky-500/20 text-sky-200' : 'border-white/10 text-slate-300 hover:border-white/30'}`}
          >
            📋 リスト
          </button>
          <button
            onClick={removeLast}
            disabled={pieces.length <= 1}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs hover:border-white/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            末尾を取り消す
          </button>
          <button
            onClick={checkBuild}
            className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold hover:bg-sky-400"
          >
            コース確認
          </button>
          <button
            onClick={() => setClosed((c) => !c)}
            disabled={pieces.length < 2}
            title={closed ? '駅と末尾を切り離す' : '駅と末尾をつなげる'}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40 ${
              closed
                ? 'bg-emerald-500 text-white hover:bg-emerald-400'
                : 'border border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/20'
            }`}
          >
            {closed ? '🔗 連結中' : '🔗 連結する'}
          </button>
          {simulatorUrl && (
            <Link
              href={simulatorUrl}
              className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold hover:bg-orange-400"
            >
              🚀 試運転する
            </Link>
          )}
          <button
            onClick={() => {
              if (sceneRef.current) {
                sceneRef.current.userControlledCamera = false;
                sceneRef.current.setPieces(pieces, closed);
              }
            }}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:border-white/30 hover:text-white"
          >
            全体表示
          </button>
          <button
            onClick={reset}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:border-white/30 hover:text-white"
          >
            リセット
          </button>
        </div>

        {error && (
          <div className="absolute bottom-16 left-1/2 -translate-x-1/2 rounded-lg border border-red-500/40 bg-red-900/70 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        {/* フローティングパレット */}
        {paletteOpen && (
          <FloatingPalette
            grouped={grouped}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onClose={() => setPaletteOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// フローティングパレット（ドラッグで移動可能・開閉可能）
// -----------------------------------------------------------------------------

function FloatingPalette({
  grouped,
  onDragStart,
  onDragEnd,
  onClose,
}: {
  grouped: Record<Category, typeof PIECES_3D>;
  onDragStart: (ev: React.DragEvent, kind: Piece3DKind) => void;
  onDragEnd: () => void;
  onClose: () => void;
}) {
  const [pos, setPos] = useState({ x: 16, y: 16 });
  const [collapsed, setCollapsed] = useState(false);
  const draggingRef = useRef<{ dx: number; dy: number } | null>(null);

  const onHeaderDown = (ev: React.PointerEvent) => {
    if (ev.target instanceof HTMLButtonElement) return;
    draggingRef.current = { dx: ev.clientX - pos.x, dy: ev.clientY - pos.y };
    (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
  };
  const onHeaderMove = (ev: React.PointerEvent) => {
    if (!draggingRef.current) return;
    setPos({
      x: Math.max(0, ev.clientX - draggingRef.current.dx),
      y: Math.max(0, ev.clientY - draggingRef.current.dy),
    });
  };
  const onHeaderUp = () => { draggingRef.current = null; };

  return (
    <div
      className="absolute w-64 rounded-xl border border-white/10 bg-[#1e293b]/95 shadow-2xl backdrop-blur"
      style={{ right: pos.x, top: pos.y }}
    >
      <div
        onPointerDown={onHeaderDown}
        onPointerMove={onHeaderMove}
        onPointerUp={onHeaderUp}
        onPointerCancel={onHeaderUp}
        className="flex cursor-move items-center justify-between rounded-t-xl border-b border-white/10 bg-[#0f172a]/80 px-3 py-2"
      >
        <span className="text-xs font-bold text-slate-200">🧩 ピースパレット</span>
        <div className="flex gap-1">
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-white/10"
          >
            {collapsed ? '▼' : '▲'}
          </button>
          <button
            onClick={onClose}
            className="rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-white/10"
          >
            ✕
          </button>
        </div>
      </div>
      {!collapsed && (
        <div className="max-h-[70vh] overflow-y-auto p-3">
          {(Object.keys(grouped) as Category[]).map((cat) => (
            <div key={cat} className="mb-3">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">
                {CATEGORY_LABEL[cat]}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {grouped[cat].map((p) => (
                  <div
                    key={p.kind}
                    draggable={p.kind !== 'station'}
                    onDragStart={(ev) => onDragStart(ev, p.kind)}
                    onDragEnd={onDragEnd}
                    className={`flex items-center gap-1.5 rounded-lg border border-white/10 px-2 py-1.5 text-xs transition-colors ${
                      p.kind === 'station'
                        ? 'cursor-default opacity-40'
                        : 'cursor-grab hover:border-sky-400/60 hover:bg-sky-500/10 active:cursor-grabbing'
                    }`}
                    title={p.kind === 'station' ? '駅はコース先頭に固定' : `ドラッグして3Dビューに配置：${p.label}`}
                  >
                    <span className="text-base">{p.emoji}</span>
                    <span className="truncate">{p.label}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
