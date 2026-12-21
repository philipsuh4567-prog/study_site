// Left sidebar with the study history, styled after Claude's chat list.
// Each item has a ⋯ menu to rename or delete it.

const Sidebar = (() => {
  const ICONS = {
    plus: '<svg class="i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    dots: '<svg class="i" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
    pencil: '<svg class="i" viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/></svg>',
    trash: '<svg class="i" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
    menu: '<svg class="i" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    close: '<svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    moon: '<svg class="i" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
    panel: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>',
  };

  const currentId = new URLSearchParams(location.search).get("set");
  let items = [];

  // ---------- Layout ----------
  const aside = document.createElement("aside");
  aside.className = "sidebar";
  aside.innerHTML = `
    <div class="sidebar-top">
      <a class="brand" href="index.html"><img class="brand-logo" src="favicon.svg" alt="" width="26" height="26" /><span>StudyLeaf</span></a>
      <button class="icon-btn sidebar-close" type="button" aria-label="Close sidebar" title="Close sidebar">${ICONS.panel}</button>
    </div>
    <a class="new-btn" href="index.html">${ICONS.plus}<span>New upload</span></a>
    <div class="recents-label">Recents</div>
    <ul class="history-list" aria-label="Study history"></ul>
    <p class="history-note" hidden></p>
    <div class="theme-row">
      <span class="theme-label" id="themeLabel">${ICONS.moon}Dark mode</span>
      <button class="theme-switch" type="button" role="switch" aria-labelledby="themeLabel" aria-checked="false"></button>
    </div>
    <div class="sidebar-resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize · double-click to reset"></div>`;

  // Restore the width and collapsed state from last time, before the sidebar shows.
  const WIDTH_KEY = "sidebar-width";
  const COLLAPSED_KEY = "sidebar-collapsed";
  const MIN_W = 200;
  const MAX_W = 440;
  const DEFAULT_W = 264;
  const clampWidth = (w) => Math.min(MAX_W, Math.max(MIN_W, w));
  const savedWidth = Number(localStorage.getItem(WIDTH_KEY));
  if (savedWidth) document.documentElement.style.setProperty("--sidebar-w", `${clampWidth(savedWidth)}px`);
  if (localStorage.getItem(COLLAPSED_KEY) === "1") document.body.classList.add("sidebar-collapsed");
  document.body.prepend(aside);

  const toggle = document.createElement("button");
  toggle.className = "icon-btn sidebar-toggle";
  toggle.type = "button";
  toggle.setAttribute("aria-label", "Open sidebar");
  toggle.title = "Open sidebar";
  toggle.innerHTML = ICONS.menu;
  const backdrop = document.createElement("div");
  backdrop.className = "sidebar-backdrop";
  document.body.append(toggle, backdrop);
  document.body.classList.add("has-sidebar");

  const list = aside.querySelector(".history-list");
  const note = aside.querySelector(".history-note");

  // Small screens: the sidebar slides in over the page.
  // Large screens: it sits beside the page and can be collapsed or resized.
  const small = window.matchMedia("(max-width: 860px)");
  const setOpen = (open) => document.body.classList.toggle("sidebar-open", open);
  const setCollapsed = (collapsed) => {
    document.body.classList.toggle("sidebar-collapsed", collapsed);
    localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    window.dispatchEvent(new Event("resize")); // let the page re-measure (e.g. the tab underline)
  };
  toggle.addEventListener("click", () => (small.matches ? setOpen(true) : setCollapsed(false)));
  backdrop.addEventListener("click", () => setOpen(false));
  aside.querySelector(".sidebar-close").addEventListener("click", () =>
    small.matches ? setOpen(false) : setCollapsed(true),
  );

  // Light / dark switch. Until someone flips it, the site follows the device setting.
  const THEME_KEY = "theme";
  const themeSwitch = aside.querySelector(".theme-switch");
  const deviceDark = window.matchMedia("(prefers-color-scheme: dark)");
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const applyTheme = (theme, fade) => {
    const root = document.documentElement;
    if (fade) {
      root.classList.add("theme-fade");
      setTimeout(() => root.classList.remove("theme-fade"), 350);
    }
    root.dataset.theme = theme;
    themeSwitch.setAttribute("aria-checked", String(theme === "dark"));
    if (themeMeta) themeMeta.content = theme === "dark" ? "#11180a" : "#f5f4ee";
  };
  const savedTheme = () => {
    const t = localStorage.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : null;
  };
  applyTheme(savedTheme() || (deviceDark.matches ? "dark" : "light"), false);
  themeSwitch.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next, true);
  });
  deviceDark.addEventListener("change", (e) => {
    if (!savedTheme()) applyTheme(e.matches ? "dark" : "light", true);
  });

  // Drag the right edge to change the width; drag it far left to collapse.
  const resizer = aside.querySelector(".sidebar-resizer");
  resizer.addEventListener("pointerdown", (e) => {
    if (small.matches || e.button !== 0) return;
    e.preventDefault();
    resizer.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    const onMove = (ev) => {
      if (ev.clientX < MIN_W - 70) return document.body.classList.add("will-collapse");
      document.body.classList.remove("will-collapse");
      document.documentElement.style.setProperty("--sidebar-w", `${clampWidth(ev.clientX)}px`);
    };
    const onUp = (ev) => {
      resizer.removeEventListener("pointermove", onMove);
      resizer.removeEventListener("pointerup", onUp);
      resizer.removeEventListener("pointercancel", onUp);
      document.body.classList.remove("resizing", "will-collapse");
      if (ev.clientX < MIN_W - 70) setCollapsed(true);
      const width = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--sidebar-w"), 10);
      if (width) localStorage.setItem(WIDTH_KEY, String(width));
      window.dispatchEvent(new Event("resize"));
    };
    resizer.addEventListener("pointermove", onMove);
    resizer.addEventListener("pointerup", onUp);
    resizer.addEventListener("pointercancel", onUp);
  });
  resizer.addEventListener("dblclick", () => {
    document.documentElement.style.setProperty("--sidebar-w", `${DEFAULT_W}px`);
    localStorage.setItem(WIDTH_KEY, String(DEFAULT_W));
    window.dispatchEvent(new Event("resize"));
  });

  // ---------- List ----------
  function showNote(text) {
    note.hidden = !text;
    note.textContent = text || "";
  }

  function showLoading() {
    list.innerHTML = "";
    for (let i = 0; i < 4; i++) {
      const li = document.createElement("li");
      li.className = "history-skeleton";
      li.innerHTML = `<div class="sk" style="width:${[80, 65, 72, 55][i]}%"></div>`;
      list.appendChild(li);
    }
  }

  function renderList() {
    list.innerHTML = "";
    showNote(items.length ? "" : "Your study history will show up here.");
    items.forEach((item, i) => {
      const li = document.createElement("li");
      li.className = "history-item" + (item.id === currentId ? " active" : "");
      li.style.setProperty("--d", `${Math.min(i, 10) * 30}ms`);
      li.dataset.id = item.id;

      const link = document.createElement("a");
      link.className = "history-link";
      link.href = `study.html?set=${encodeURIComponent(item.id)}`;
      link.textContent = item.title;
      link.title = item.title;
      link.addEventListener("click", () => setOpen(false));

      const dots = document.createElement("button");
      dots.className = "icon-btn dots";
      dots.type = "button";
      dots.setAttribute("aria-label", `Options for ${item.title}`);
      dots.setAttribute("aria-haspopup", "menu");
      dots.innerHTML = ICONS.dots;
      dots.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openMenu(item, dots, li);
      });

      li.append(link, dots);
      list.appendChild(li);
    });
  }

  async function refresh({ quiet = false } = {}) {
    if (!quiet) showLoading();
    try {
      items = await History.list();
      renderList();
    } catch (err) {
      console.warn("History unavailable:", err);
      list.innerHTML = "";
      showNote("History isn't available right now.");
    }
  }

  // ---------- ⋯ menu ----------
  const menu = document.createElement("div");
  menu.className = "history-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  menu.innerHTML = `
    <button type="button" role="menuitem" data-action="rename">${ICONS.pencil}<span>Rename</span></button>
    <button type="button" role="menuitem" data-action="delete" class="danger">${ICONS.trash}<span>Delete</span></button>`;
  document.body.appendChild(menu);
  let menuItem = null;
  let menuRow = null;

  function openMenu(item, button, row) {
    if (menuItem === item && !menu.hidden) return closeMenu();
    closeMenu();
    menuItem = item;
    menuRow = row;
    row.classList.add("menu-open");
    const box = button.getBoundingClientRect();
    menu.hidden = false;
    const top = Math.min(box.bottom + 4, window.innerHeight - menu.offsetHeight - 8);
    menu.style.top = `${top}px`;
    menu.style.left = `${Math.max(8, box.right - menu.offsetWidth)}px`;
    menu.classList.remove("pop-in");
    void menu.offsetWidth;
    menu.classList.add("pop-in");
    menu.querySelector("button").focus();
  }

  function closeMenu() {
    menu.hidden = true;
    menuRow?.classList.remove("menu-open");
    menuItem = menuRow = null;
  }

  menu.addEventListener("click", (e) => {
    const action = e.target.closest("button")?.dataset.action;
    const item = menuItem;
    const row = menuRow;
    closeMenu();
    if (action === "rename") startRename(item, row);
    if (action === "delete") confirmDelete(item);
  });
  document.addEventListener("click", (e) => {
    if (!menu.hidden && !menu.contains(e.target)) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
  });
  list.addEventListener("scroll", closeMenu);
  window.addEventListener("resize", closeMenu);

  // ---------- Rename ----------
  function startRename(item, row) {
    const link = row.querySelector(".history-link");
    const input = document.createElement("input");
    input.className = "rename-input";
    input.value = item.title;
    input.maxLength = 80;
    input.setAttribute("aria-label", "New name");
    link.replaceWith(input);
    row.classList.add("renaming");
    input.focus();
    input.select();

    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const title = input.value.trim();
      row.classList.remove("renaming");
      if (!save || !title || title === item.title) return renderList();
      const old = item.title;
      item.title = title; // show the new name right away
      if (item.id === currentId) document.title = `${title} · StudyLeaf`;
      renderList();
      try {
        await History.update(item.id, { title });
      } catch (err) {
        console.warn("Rename failed:", err);
        item.title = old;
        renderList();
        showNote("Couldn't rename that. Try again.");
      }
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
  }

  // ---------- Delete ----------
  function confirmDelete(item) {
    const overlay = document.createElement("div");
    overlay.className = "dialog-backdrop";
    overlay.innerHTML = `
      <div class="dialog pop-in" role="dialog" aria-modal="true" aria-labelledby="dialogTitle">
        <h2 id="dialogTitle">Delete study set?</h2>
        <p></p>
        <div class="dialog-actions">
          <button type="button" class="btn-secondary" data-action="cancel">Cancel</button>
          <button type="button" class="btn-danger" data-action="delete">Delete</button>
        </div>
      </div>`;
    overlay.querySelector("p").textContent =
      `"${item.title}" and its flashcards, keywords, and quiz will be deleted. This can't be undone.`;
    document.body.appendChild(overlay);
    const deleteBtn = overlay.querySelector('[data-action="delete"]');
    overlay.querySelector('[data-action="cancel"]').focus();

    const close = () => {
      overlay.remove();
      document.removeEventListener("keydown", onKey);
    };
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);

    overlay.addEventListener("click", async (e) => {
      const action = e.target.closest("button")?.dataset.action;
      if (e.target === overlay || action === "cancel") return close();
      if (action !== "delete") return;
      deleteBtn.disabled = true;
      deleteBtn.textContent = "Deleting…";
      try {
        await History.remove(item.id);
        await FileStore.remove(item.id).catch(() => {});
        close();
        if (item.id === currentId) return leaveTo("index.html");
        items = items.filter((i) => i.id !== item.id);
        renderList();
      } catch (err) {
        console.warn("Delete failed:", err);
        deleteBtn.disabled = false;
        deleteBtn.textContent = "Delete";
        overlay.querySelector("p").textContent = "Couldn't delete that. Try again.";
      }
    });
  }

  window.addEventListener("history-changed", () => refresh({ quiet: true }));
  refresh();

  return { refresh };
})();
