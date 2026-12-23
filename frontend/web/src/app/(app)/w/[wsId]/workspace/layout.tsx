import { titled } from '@/lib/page-title';

export const metadata = titled('Espaço');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
