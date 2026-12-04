// The lobby always fits the window: no page scrollbar, whatever the window's size and whichever hero is shown.
//
// At full size the lobby's two columns need about 960 px of height. This module measures the lobby and, while it does not
// fit, makes it denser one step at a time — the classes fit1 … fit5 on #lobby (each keeps the ones before; the rules are at
// the end of css/heroes.css). If the densest step still does not fit (a very small window), <main> is scaled down as a whole.
//
// The step is chosen for the hero with the longest card, not for the one on screen, so that picking another hero never makes
// the layout jump: `eachVariant(probe)` (from ui/heroselect.js) draws every hero's card in turn and calls probe() for each.
// That full measurement runs when the window's size changes or the lobby is shown. When only the content changes (the room
// list, a message, a hero's experience) the live card is left alone: the lobby just gets denser if it stopped fitting.
//
// Only the two-column layout is fitted. Below 861 px of width the lobby is one column, which scrolls like any long page.
const STEPS = ['fit1', 'fit2', 'fit3', 'fit4', 'fit5'];
const MIN_ZOOM = 0.5;                                    // below this the text is unreadable: let the page scroll instead

export function initLobbyFit(eachVariant = (probe) => probe()) {
  const lobby = document.getElementById('lobby'), main = lobby && lobby.querySelector('main');
  if (!main) return;
  const narrow = window.matchMedia('(max-width: 860px)');
  const fits = () => lobby.scrollHeight <= lobby.clientHeight;
  let busy = false, observer = null;

  /** true when every variant fits (all = measure each hero's card; otherwise only what is on screen) */
  const fitsAll = (all) => { if (!all) return fits(); let ok = true; eachVariant(() => (ok = fits())); return ok; };
  /** the densest step is not enough: the largest scale of <main> at which everything fits (scaling re-wraps the text, so search) */
  function shrink(all) {
    let lo = MIN_ZOOM, hi = 1;
    for (let pass = 0; pass < 6; pass++) { const mid = (lo + hi) / 2; main.style.zoom = mid.toFixed(3); if (fitsAll(all)) lo = mid; else hi = mid; }
    main.style.zoom = lo.toFixed(3);
  }
  /** keep = false: start again from the full-size layout and measure every hero; true: keep the current step, only get denser */
  function fit(keep) {
    if (busy || lobby.classList.contains('hidden')) return;
    busy = true;
    try {
      if (!keep) { lobby.classList.remove(...STEPS); main.style.zoom = ''; }
      if (!narrow.matches && !fitsAll(!keep)) {
        let fitted = false;
        for (const step of STEPS) { if (lobby.classList.contains(step)) continue; lobby.classList.add(step); if ((fitted = fitsAll(!keep))) break; }
        if (!fitted) shrink(!keep);
      }
    } finally { busy = false; if (observer) observer.takeRecords(); }      // the measuring redrew the card: those changes are our own
  }

  new ResizeObserver(() => fit(false)).observe(lobby);                      // the window's size; the lobby being shown again
  observer = new MutationObserver(() => fit(true));                         // rooms, messages, experience: content only
  observer.observe(main, { childList: true, subtree: true, characterData: true });
  narrow.addEventListener('change', () => fit(false));
  fit(false);
}
