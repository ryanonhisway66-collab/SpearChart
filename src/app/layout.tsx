import type { Metadata, Viewport } from 'next';
import PwaRegistrar from '@/components/PwaRegistrar';
import './globals.css';

export const metadata: Metadata = {
  title: 'SpearChart — 近岸渔猎高精度海图',
  description:
    '高精度近岸渔猎海图 Web App / PWA，集成 NSW 高清航拍、5m 水深地形、岩礁边界、海洋保护区、私人潜点与离线海域缓存。',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'SpearChart',
  },
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#020617',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full w-full">
      <body className="h-full w-full antialiased overflow-hidden bg-slate-950 text-slate-100">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
