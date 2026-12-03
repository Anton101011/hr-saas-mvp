import type { Metadata } from 'next';

export const metadata: Metadata = { title: '课程学习', robots: { index: false, follow: false } };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', color: '#172033', background: '#f5f7fb' }}>{children}</body></html>;
}
