import type { ScoreMetrics } from '../simulator/scoring';

export type Mission = {
  id: string;
  title: string;
  description: string;
  check: (m: ScoreMetrics) => boolean;
};

export const MISSIONS: Mission[] = [
  {
    id: 'loop1',
    title: 'ループ職人',
    description: 'ループを1つ以上入れて完走する',
    check: (m) => m.completed && m.loopCount >= 1,
  },
  {
    id: 'loop2',
    title: '二連ループ',
    description: 'ループを2つ以上入れて完走する',
    check: (m) => m.completed && m.loopCount >= 2,
  },
  {
    id: 'fast60',
    title: 'スピードスター',
    description: '最高速度 60km/h を超える',
    check: (m) => m.maxSpeedKmh >= 60,
  },
  {
    id: 'fast80',
    title: '超高速コース',
    description: '最高速度 80km/h を超えて完走する',
    check: (m) => m.completed && m.maxSpeedKmh >= 80,
  },
  {
    id: 'long400',
    title: '長距離ランナー',
    description: '全長 400m 以上のコースを完走する',
    check: (m) => m.completed && m.courseLengthM >= 400,
  },
  {
    id: 'highG',
    title: 'G フォース体験',
    description: '最大上下 G 3.0 以上を記録して完走する',
    check: (m) => m.completed && m.maxGz >= 3.0,
  },
  {
    id: 'float',
    title: '浮遊感マスター',
    description: 'マイナス G 0.5 以下を記録して完走する',
    check: (m) => m.completed && m.minGz <= 0.5,
  },
  {
    id: 'variety',
    title: '多彩なコース',
    description: 'ループと立体要素を合わせて 3 つ以上入れて完走する',
    check: (m) => m.completed && m.loopCount + m.segmentCount >= 3,
  },
  {
    id: 'safe',
    title: '安全運転',
    description: '上下 G 2.5 以下・横 G 1.0 以下で完走する',
    check: (m) => m.completed && m.maxGz <= 2.5 && m.maxGy <= 1.0 && m.minGz >= 0,
  },
  {
    id: 'complete',
    title: '完走チャレンジ',
    description: 'とにかく無事に駅まで戻ってくる',
    check: (m) => m.completed && !m.derailed,
  },
];

export const MISSIONS_BY_ID: Record<string, Mission> = Object.fromEntries(
  MISSIONS.map((m) => [m.id, m]),
);

/** シード付き pseudo-random でミッションを選ぶ（日替わりなど用）。簡易版は Math.random */
export function pickRandomMissions(count: number): Mission[] {
  const shuffled = [...MISSIONS].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

export function missionById(id: string | null | undefined): Mission | null {
  if (!id) return null;
  return MISSIONS_BY_ID[id] ?? null;
}
