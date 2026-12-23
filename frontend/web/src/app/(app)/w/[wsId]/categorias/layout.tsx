import { titled } from '@/lib/page-title';

export const metadata = titled('Categorias');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
