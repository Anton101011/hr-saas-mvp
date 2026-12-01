import type { Metadata } from 'next';
import './styles.css';
import './admin-layout.css';
import { AppProviders } from '../components/layout/AppProviders';
import '../../../web/organization-chart.css';

export const metadata: Metadata = {
  title: 'Northstar HR',
  description: '人事 SaaS 管理端',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body><AppProviders>{children}</AppProviders></body></html>;
}
