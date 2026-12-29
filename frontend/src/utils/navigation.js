// Która zakładka menu jest aktywna dla danego adresu, także na ekranach otwieranych z innych ekranów.
export function activeTab(pathname) {
  if (pathname === '/' || pathname === '/shifts/active') return '/';
  if (pathname === '/history' || pathname.startsWith('/shifts/') || pathname.startsWith('/expenses')) return '/history';
  if (pathname === '/dashboard') return '/dashboard';
  if (pathname === '/more' || pathname === '/settings') return '/more';
  return null;
}
