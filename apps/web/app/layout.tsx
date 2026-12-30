import type { Metadata } from 'next';
import './styles.css';
import './admin-layout.css';
import { AppProviders } from '../components/layout/AppProviders';
import '../lib/organization-chart.css';

export const metadata: Metadata = {
  title: 'Northstar HR',
  description: 'Northstar HR · gestão de pessoas, ponto e folha',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body><AppProviders>{children}</AppProviders></body></html>;
}
