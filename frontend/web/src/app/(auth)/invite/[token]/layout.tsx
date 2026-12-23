import { titled } from '@/lib/page-title';

export const metadata = titled('Convite');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
