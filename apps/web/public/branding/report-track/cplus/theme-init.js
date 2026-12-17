// Runs in the head before the React bundle. This preference never selects the deployment.
(() => {
  const root = document.documentElement;
  if (root.dataset.brand !== 'report-track') return;
  let mode = 'dark';
  try {
    if (localStorage.getItem('report-track.theme.v1') === 'light') mode = 'light';
  } catch { /* Storage is optional. */ }
  root.dataset.rtTheme = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'light' ? '#eaf1f1' : '#0e121b');
})();
