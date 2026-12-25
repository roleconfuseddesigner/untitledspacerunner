/** Saves the whole game on the phone, so it opens with no signal. */
export function enableOffline(isIdle: () => boolean): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const updating = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // A new version arrived. Use it now only if nobody has started playing.
    if (updating && isIdle()) location.reload();
  });
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' })
    .catch(() => {
      // Offline saving is unavailable. The game still plays.
    });
}
