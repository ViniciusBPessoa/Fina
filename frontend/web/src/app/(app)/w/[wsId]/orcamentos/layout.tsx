import { titled } from '@/lib/page-title';

export const metadata = titled('Orçamentos');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
