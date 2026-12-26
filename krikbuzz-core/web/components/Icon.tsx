const PATHS: Record<string, string> = {
  live: 'M4 12a8 8 0 0 1 16 0M7.5 12a4.5 4.5 0 0 1 9 0M12 12h.01',
  feed: 'M4 6h16M4 12h16M4 18h10',
  card: 'M4 5h16v14H4zM4 10h16M10 10v9',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  chat: 'M5 5h14v10H9l-4 4z',
  ask: 'M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01',
  doc: 'M7 3h7l4 4v14H7zM14 3v4h4M9 12h6M9 16h6',
};
export function Icon({ name }: { name: keyof typeof PATHS | string }) {
  return <svg className="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
