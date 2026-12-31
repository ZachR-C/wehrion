try {
  if (localStorage.getItem('wehrion-sidebar') === 'collapsed') {
    document.documentElement.dataset.sidebar = 'collapsed';
  }
  const theme = localStorage.getItem('wehrion-theme') || 'system';
  document.documentElement.dataset.theme = theme === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme;
} catch {}
