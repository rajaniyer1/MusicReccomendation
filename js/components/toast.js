import { el } from '../core/dom.js';
import { icon } from './icons.js';

function stack() {
  let node = document.getElementById('toastStack');
  if (!node) {
    node = el('div', { class: 'toast-stack', id: 'toastStack' });
    document.body.append(node);
  }
  return node;
}

export function showToast(message, { icon: iconName = 'check', duration = 2600 } = {}) {
  const node = el('div', { class: 'toast' }, [el('span', { html: icon(iconName) }), message]);
  stack().append(node);
  setTimeout(() => {
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 200);
  }, duration);
}
