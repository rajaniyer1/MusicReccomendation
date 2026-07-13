export function renderFooter() {
  const mount = document.getElementById('site-footer');
  if (!mount) return;

  mount.innerHTML = `
    <div class="container footer__grid">
      <div class="footer__brand">
        <a href="index.html" class="nav__brand" style="margin-bottom:12px;">
          <span class="nav__brand-mark"></span> RJMusic
        </a>
        <p class="text-faint" style="margin-top:14px;">
          A cinematic music discovery platform that helps you find what to listen to
          next — artist stories, moods, and recommendations you can actually trust.
          Not a player — a guide.
        </p>
      </div>
      <div class="footer__cols">
        <div class="footer__col">
          <h4>Explore</h4>
          <a href="search.html">Search</a>
          <a href="mood.html">Moods</a>
          <a href="identity.html">Music Identity</a>
        </div>
        <div class="footer__col">
          <h4>You</h4>
          <a href="library.html">Library</a>
          <a href="library.html#favorites">Favorites</a>
          <a href="library.html#history">History</a>
        </div>
        <div class="footer__col">
          <h4>About</h4>
          <a href="https://developer.apple.com/documentation/applicationservices/itunes_search_api" target="_blank" rel="noopener">iTunes API</a>
          <a href="https://www.last.fm/api" target="_blank" rel="noopener">Last.fm API</a>
          <a href="https://musicbrainz.org/doc/MusicBrainz_API" target="_blank" rel="noopener">MusicBrainz API</a>
          <a href="https://www.wikipedia.org" target="_blank" rel="noopener">Wikipedia</a>
        </div>
      </div>
    </div>
    <div class="container footer__bottom">
      <span>&copy; ${new Date().getFullYear()} RJMusic — built for discovery, not streaming.</span>
      <span>Data via iTunes, Last.fm, MusicBrainz &amp; Wikipedia</span>
    </div>
  `;
}
