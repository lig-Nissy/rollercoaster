'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo, Suspense } from 'react';
import CoasterSimulator from '@/components/simulator/CoasterSimulator';
import type { CourseDesign } from '@/components/coasterTrack';

function SimulatorWithParams() {
  const params = useSearchParams();
  const courseRaw = params.get('course');

  const initialDesign = useMemo<CourseDesign | undefined>(() => {
    if (!courseRaw) return undefined;
    try {
      return JSON.parse(courseRaw) as CourseDesign;
    } catch {
      return undefined;
    }
  }, [courseRaw]);

  const missionIds = useMemo<string[]>(() => {
    const raw = params.get('missions');
    if (!raw) return [];
    return raw.split(',').filter(Boolean);
  }, [params]);

  const fromBuilder = params.get('from') === 'builder';

  // course パラメータが変わったら CoasterSimulator を完全に作り直す
  return <CoasterSimulator key={courseRaw ?? 'default'} initialDesign={initialDesign} missionIds={missionIds} fromBuilder={fromBuilder} />;
}

export default function SimulatorClient() {
  return (
    <Suspense fallback={null}>
      <SimulatorWithParams />
    </Suspense>
  );
}
