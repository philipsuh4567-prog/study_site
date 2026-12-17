// Shared page transitions: fade the page out before following an internal link,
// and make sure it is visible again when the browser restores it from the back/forward cache.

function leaveTo(url) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return void (window.location.href = url);
  document.body.classList.add("leaving");
  setTimeout(() => (window.location.href = url), 280);
}

document.addEventListener("click", (e) => {
  const link = e.target.closest("a[href]");
  if (!link || link.target || e.metaKey || e.ctrlKey || e.shiftKey) return;
  if (link.origin !== location.origin) return;
  e.preventDefault();
  leaveTo(link.href);
});

window.addEventListener("pageshow", () => document.body.classList.remove("leaving"));
