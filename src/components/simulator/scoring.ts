import type { CoasterSim } from './simEngine';

export type ScoreMetrics = {
  maxSpeedKmh: number;
  maxGz: number;
  minGz: number;
  maxGy: number;
  loopCount: number;
  segmentCount: number;
  courseLengthM: number;
  seatRotations: number;
  completed: boolean;
  derailed: boolean;
};

export type ScoreBreakdown = {
  thrill: number;
  variety: number;
  length: number;
  safety: number;
};

export type ScoreResult = {
  metrics: ScoreMetrics;
  breakdown: ScoreBreakdown;
  total: number;
  stars: number;
  title: string;
};

export function collectMetrics(sim: CoasterSim): ScoreMetrics {
  const elements = sim.design.elements ?? [];
  const loopCount = elements.filter((e) => e.type === 'loop').length;
  const segmentCount = elements.filter((e) => e.type === 'segment').length;
  return {
    maxSpeedKmh: sim.peak.speed * 3.6,
    maxGz: sim.peak.gzMax,
    minGz: sim.peak.gzMin,
    maxGy: sim.peak.gyAbs,
    loopCount,
    segmentCount,
    courseLengthM: sim.track.length,
    seatRotations: sim.seatRotations,
    completed: sim.laps >= 1,
    derailed: sim.status === 'derailed' || sim.status === 'wrecked',
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function computeScore(m: ScoreMetrics): ScoreResult {
  // スリル度: 最大速度・最大G・最小G（マイナスG）を合算
  const speedScore = clamp((m.maxSpeedKmh - 20) / 80, 0, 1) * 40;
  const gUpScore = clamp((m.maxGz - 1.5) / 3, 0, 1) * 25;
  const gDownScore = clamp((1 - m.minGz) / 2, 0, 1) * 15;
  const thrill = Math.round(speedScore + gUpScore + gDownScore);

  // 多彩さ: ループ・立体要素数・座席回転
  const variety = Math.round(
    clamp(m.loopCount * 20 + m.segmentCount * 10 + m.seatRotations * 5, 0, 60),
  );

  // コース長: 100m を 10点、500m で満点 40点
  const length = Math.round(clamp((m.courseLengthM - 100) / 400, 0, 1) * 40);

  // 安定度: 脱線・未完走で減点
  let safety = 40;
  if (m.derailed) safety -= 30;
  if (!m.completed) safety -= 10;
  safety = Math.max(0, safety);

  const total = thrill + variety + length + safety;
  const stars = total >= 160 ? 5 : total >= 130 ? 4 : total >= 100 ? 3 : total >= 60 ? 2 : 1;

  const title = chooseTitle({ thrill, variety, length, safety, total, metrics: m });

  return {
    metrics: m,
    breakdown: { thrill, variety, length, safety },
    total,
    stars,
    title,
  };
}

function chooseTitle(args: {
  thrill: number;
  variety: number;
  length: number;
  safety: number;
  total: number;
  metrics: ScoreMetrics;
}): string {
  const { thrill, variety, safety, metrics } = args;
  if (metrics.derailed) return '💥 大惨事クリエイター';
  if (!metrics.completed) return '🚧 迷子のコースター';
  if (thrill >= 60 && safety >= 30) return '🔥 絶叫マシンの申し子';
  if (variety >= 40) return '🎨 トリック王';
  if (thrill >= 50) return '⚡ スリル狂';
  if (safety >= 35 && thrill < 30) return '🕊️ 安全運転マスター';
  if (metrics.courseLengthM >= 400) return '🛤️ 長距離の達人';
  return '🎢 新米ビルダー';
}
