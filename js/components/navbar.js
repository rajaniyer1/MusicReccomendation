import { icon } from './icons.js';

const LINKS = [
  { href: 'index.html', page: 'home', label: 'Discover' },
  { href: 'search.html', page: 'search', label: 'Search' },
  { href: 'mood.html', page: 'mood', label: 'Moods' },
  { href: 'identity.html', page: 'identity', label: 'Identity' },
  { href: 'library.html', page: 'library', label: 'Library' },
];

export function renderNavbar(activePage) {
  const mount = document.getElementById('site-nav');
  if (!mount) return;

  mount.innerHTML = `
    <div class="nav__inner">
      <a href="index.html" class="nav__brand">
        <span class="nav__brand-mark"></span>
        RJMusic
      </a>
      <button class="btn--icon nav__toggle" id="navToggle" aria-label="Toggle menu">${icon('menu')}</button>
      <nav class="nav__links" id="navLinks">
        ${LINKS.map(
          (l) => `<a href="${l.href}" class="${l.page === activePage ? 'is-active' : ''}">${l.label}</a>`
        ).join('')}
      </nav>
      <div class="nav__actions">
        <a href="search.html" class="btn--icon" aria-label="Search">${icon('search')}</a>
      </div>
    </div>
  `;

  const toggle = document.getElementById('navToggle');
  const links = document.getElementById('navLinks');
  toggle?.addEventListener('click', () => links.classList.toggle('is-open'));
  links?.addEventListener('click', (e) => {
    if (e.target.tagName === 'A') links.classList.remove('is-open');
  });

  window.addEventListener(
    'scroll',
    () => mount.classList.toggle('is-scrolled', window.scrollY > 12),
    { passive: true }
  );
  mount.classList.toggle('is-scrolled', window.scrollY > 12);
}
