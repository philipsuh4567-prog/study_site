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
  };

  const currentId = new URLSearchParams(location.search).get("set");
  let items = [];

  // ---------- Layout ----------
  const aside = document.createElement("aside");
  aside.className = "sidebar";
  aside.innerHTML = `
    <div class="sidebar-top">
      <a class="brand" href="index.html">Study Helper</a>
      <button class="icon-btn sidebar-close" type="button" aria-label="Close history">${ICONS.close}</button>
    </div>
    <a class="new-btn" href="index.html">${ICONS.plus}<span>New upload</span></a>
    <div class="recents-label">Recents</div>
    <ul class="history-list" aria-label="Study history"></ul>
    <p class="history-note" hidden></p>`;
  document.body.prepend(aside);

  const toggle = document.createElement("button");
  toggle.className = "icon-btn sidebar-toggle";
  toggle.type = "button";
  toggle.setAttribute("aria-label", "Open history");
  toggle.innerHTML = ICONS.menu;
  const backdrop = document.createElement("div");
  backdrop.className = "sidebar-backdrop";
  document.body.append(toggle, backdrop);
  document.body.classList.add("has-sidebar");

  const list = aside.querySelector(".history-list");
  const note = aside.querySelector(".history-note");

  // Mobile: the sidebar slides in over the page.
  const setOpen = (open) => document.body.classList.toggle("sidebar-open", open);
  toggle.addEventListener("click", () => setOpen(true));
  backdrop.addEventListener("click", () => setOpen(false));
  aside.querySelector(".sidebar-close").addEventListener("click", () => setOpen(false));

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
      if (item.id === currentId) document.title = `${title} · Study Helper`;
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
