import { showToast } from '../components/toast.js';

/**
 * Last-resort safety net, wired once per page. A genuinely uncaught exception (a typo in
 * a rarely-hit branch, an unexpected null) should never leave a page silently stuck on a
 * skeleton with no feedback — that's the actual "Something went wrong" failure mode this
 * fixes. Everything else in the app already degrades gracefully via try/catch and
 * Promise.allSettled; this only fires when something slips past that.
 *
 * Deliberately does not touch the console — a blocked cross-origin request's network-error
 * log line is the browser's own security logging and can't be (and shouldn't be) suppressed
 * from JS. This only ever reacts to errors the *app* itself failed to handle.
 */
let installed = false;
let lastToastAt = 0;

function notifyOnce() {
  const now = Date.now();
  if (now - lastToastAt < 4000) return; // don't spam the user if several errors land at once
  lastToastAt = now;
  showToast('Some content on this page couldn’t load. The rest of the page still works.', { icon: 'bolt' });
}

export function installErrorBoundary() {
  if (installed) return;
  installed = true;

  window.addEventListener('error', (event) => {
    notifyOnce();
    // Let the browser still log it for local debugging — just make sure the user isn't
    // left staring at a frozen skeleton with zero feedback.
    console.warn('[RJMusic] unhandled error', event.error || event.message);
  });

  window.addEventListener('unhandledrejection', (event) => {
    notifyOnce();
    console.warn('[RJMusic] unhandled promise rejection', event.reason);
  });
}
