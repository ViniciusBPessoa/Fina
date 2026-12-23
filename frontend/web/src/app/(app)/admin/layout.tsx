import { titled } from '@/lib/page-title';

export const metadata = titled('Administração');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
