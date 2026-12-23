import { titled } from '@/lib/page-title';

export const metadata = titled('Novo espaço');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
