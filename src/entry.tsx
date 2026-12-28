if (import.meta.env.DEV && location.pathname === '/practice') void import('./main');
else if (import.meta.env.DEV && location.pathname === '/lab') void import('./network-lab');
else void import('./online');
