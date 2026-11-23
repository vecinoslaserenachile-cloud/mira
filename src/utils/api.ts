export function getAppBasePath(): string {
  if (typeof window === 'undefined') return '';
  const p = window.location.pathname;
  if (p === '/mira' || p.startsWith('/mira/')) {
    return '/mira';
  }
  return '';
}

export function apiUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${getAppBasePath()}${clean}`;
}

export const NETWORK_OPTIONS = [
  'Instagram',
  'Facebook',
  'TikTok',
  'X (Twitter)',
  'YouTube',
  'Noticias / Prensa',
  'Radio Regional',
  'Televisión',
  'Portal Web',
] as const;

export type NetworkOption = (typeof NETWORK_OPTIONS)[number];

export function getNetworkBadgeStyle(network: string): string {
  const n = network.toLowerCase();
  if (n.includes('instagram')) return 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/35';
  if (n.includes('facebook')) return 'bg-blue-500/15 text-blue-300 border-blue-400/35';
  if (n.includes('tiktok')) return 'bg-cyan-400/15 text-cyan-200 border-cyan-400/40';
  if (n.includes('twitter') || n === 'x' || n.startsWith('x ')) return 'bg-slate-400/15 text-slate-200 border-slate-500/40';
  if (n.includes('youtube')) return 'bg-rose-500/15 text-rose-300 border-rose-400/35';
  if (n.includes('noticia') || n.includes('prensa') || n.includes('rss')) return 'bg-amber-400/15 text-amber-300 border-amber-400/35';
  if (n.includes('radio')) return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35';
  if (n.includes('telev')) return 'bg-indigo-500/15 text-indigo-300 border-indigo-400/35';
  return 'bg-slate-800 text-slate-300 border-slate-700';
}
