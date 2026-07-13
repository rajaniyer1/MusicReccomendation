/** Tiny DOM helpers to keep component code readable without a framework. */

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([key, value]) => {
    if (value === null || value === undefined || value === false) return;
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'dataset') {
      Object.entries(value).forEach(([dk, dv]) => (node.dataset[dk] = dv));
    } else {
      node.setAttribute(key, value);
    }
  });
  [].concat(children).forEach((child) => {
    if (child === null || child === undefined) return;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });
  return node;
}

/**
 * Lazily loads an <img>, fading it in once decoded; falls back to a
 * placeholder tile on error. Pass `eager: true` for above-the-fold
 * hero art — it skips native lazy-loading and requests the browser's
 * highest fetch priority so the first thing users see never waits
 * behind the rest of the page's images.
 */
export function lazyImage(src, alt = '', className = '', { eager = false } = {}) {
  const img = el('img', {
    class: `lazy-img ${className}`.trim(),
    alt,
    loading: eager ? 'eager' : 'lazy',
    decoding: eager ? 'sync' : 'async',
    fetchpriority: eager ? 'high' : 'low',
  });
  if (src) {
    img.src = src;
    img.addEventListener('load', () => img.classList.add('is-loaded'));
    img.addEventListener('error', () => img.classList.add('is-error'));
  } else {
    img.classList.add('is-error');
  }
  return img;
}

/** Adds a <link rel="preload"> hint for an image the app is about to render as a hero
 *  (artist/album hero art), which we don't know the URL of until an API call resolves. */
export function preloadImage(src) {
  if (!src) return;
  if (document.querySelector(`link[rel="preload"][href="${src}"]`)) return;
  const link = el('link', { rel: 'preload', as: 'image', href: src });
  document.head.appendChild(link);
}
