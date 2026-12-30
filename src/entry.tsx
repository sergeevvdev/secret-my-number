if (import.meta.env.DEV && location.pathname === '/practice') void import('./main');
else if (import.meta.env.DEV && location.pathname === '/lab') void import('./network-lab');
else if (import.meta.env.DEV && /^\/developer\/?$/.test(location.pathname))
  void import('./developer-mode');
else void import('./online');
