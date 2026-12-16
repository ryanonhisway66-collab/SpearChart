'use client';

import dynamic from 'next/dynamic';
import { Compass } from 'lucide-react';

const MapCanvas = dynamic(() => import('@/components/MapCanvas'), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 flex flex-col items-center justify-center bg-slate-950 text-slate-200 gap-3">
      <Compass className="h-8 w-8 animate-spin text-cyan-400" />
      <p className="text-sm font-medium tracking-wide text-slate-300">
        正在初始化 SpearChart 海图引擎...
      </p>
    </div>
  ),
});

export default function HomePage() {
  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-950">
      <MapCanvas />
    </main>
  );
}
