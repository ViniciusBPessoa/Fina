import { titled } from '@/lib/page-title';

export const metadata = titled('Avisos');

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
