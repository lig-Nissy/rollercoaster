import type { Metadata } from 'next';
import Builder3D from '@/components/builder3d/Builder3D';

export const metadata: Metadata = {
  title: '3Dビルダー',
  description: '3Dでピースを組み合わせてジェットコースターを組み立てる',
};

export default function Builder3DPage() {
  return <Builder3D />;
}
