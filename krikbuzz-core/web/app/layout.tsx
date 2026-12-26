import './globals.css';
import { Pwa } from '../components/Pwa';
export const metadata = { title: 'Krikbuzz Live', manifest: '/manifest.webmanifest' };
export const viewport = { themeColor: '#07101f' };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Pwa />{children}</body></html>;
}
