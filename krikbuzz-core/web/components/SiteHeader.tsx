'use client';
import { useInstall } from '../lib/install';
import type { useSession } from './Account';

export type Tab = { id: string; label: string };
type Props = { session: ReturnType<typeof useSession>; tabs?: Tab[]; view?: string; onView?: (id: string) => void; badge?: string; onLogin?: () => void };

export function SiteHeader({ session, tabs, view, onView, badge, onLogin }: Props) {
  const { canInstall, install } = useInstall();
  return (
    <header className="site">
      <div className="bar">
        <a className="brand" href="/"><span className="logo" aria-hidden="true" /><span>KRIK<span>BUZZ</span></span><em>{badge ?? 'LIVE'}</em></a>
        {tabs && <nav className="tabs" aria-label="Match views">
          {tabs.map(t => <button key={t.id} aria-pressed={view === t.id} onClick={() => onView?.(t.id)}>{t.label}</button>)}
        </nav>}
        <div className="actions">
          {canInstall && <button className="install" onClick={install} aria-label="Install Krikbuzz Live as an app">Install</button>}
          {session.value
            ? <><span className="who" title={session.value.user.name}>{session.value.user.name}</span>
                <button onClick={() => session.call('/api/auth/logout', {}).catch(() => {}).finally(() => session.save(null))}>Log out</button></>
            : onLogin && <button onClick={onLogin}>Log in</button>}
        </div>
      </div>
    </header>
  );
}
