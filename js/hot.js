// Keeps open form drafts and the current view across a republish of the artifact (claude.hot).
export const hot = { drafts: {} };

export function snapshotState() {
  return { route: location.hash, drafts: hot.drafts };
}
export function pushSnapshot() {
  try { window.claude?.hot?.snapshot?.(snapshotState); } catch {}
}
export function restoreHot(data) {
  if (data && typeof data === 'object') {
    hot.drafts = data.drafts && typeof data.drafts === 'object' ? { ...data.drafts } : {};
    if (data.route && typeof data.route === 'string' && /^#[a-z0-9-]*$/i.test(data.route) && !location.hash) {
      history.replaceState(null, '', data.route);
    }
  }
}
