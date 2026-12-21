const setId = new URLSearchParams(location.search).get("set"); // this study set's history id
let studyFile = null; // the uploaded file, if it's still saved in this browser
let historyRow = null; // this study set's saved row in the history, once one exists
const statusEl = document.getElementById("status");
const outputEl = document.getElementById("output");
const tabs = [...document.querySelectorAll(".tab")];
const tabIndicator = document.querySelector(".tab-indicator");
const cache = {}; // mode -> result, so switching back doesn't call the AI again
let activeMode = null;

const MODE_INFO = {
  flashcards: {
    title: "Flashcards",
    description: "Flip through cards with a question on the front and short bullet-point answers on the back.",
    loading: ["Reading your notes…", "Picking the key ideas…", "Writing the cards…", "Adding finishing touches…"],
  },
  keywords: {
    title: "Keywords",
    description: "See the most important words from your file, each explained in one simple sentence.",
    loading: ["Reading your notes…", "Spotting the important words…", "Writing simple definitions…", "Almost done…"],
  },
  quiz: {
    title: "Quiz",
    description: "Test yourself with multiple-choice questions and see the right answer after each one.",
    loading: ["Reading your notes…", "Thinking up questions…", "Writing the answer choices…", "Checking the answers…"],
  },
};

// Cycles through a mode's loading messages until stopLoadingMessages() is called.
let messageTimer = null;
function startLoadingMessages(messages) {
  stopLoadingMessages();
  let i = 0;
  setStatus(messages[0], { loading: true });
  messageTimer = setInterval(() => {
    if (i >= messages.length - 1) return stopLoadingMessages(); // stay on the last message
    const text = statusEl.querySelector(".status-text");
    if (!text) return;
    i++;
    text.classList.add("swap");
    setTimeout(() => {
      text.textContent = messages[i];
      text.classList.remove("swap");
    }, 250);
  }, 2800);
}

function stopLoadingMessages() {
  clearInterval(messageTimer);
  messageTimer = null;
}

// Grey shimmering placeholders shaped like the result that's on its way.
function renderSkeleton(mode) {
  const wrap = el("div", "skeleton pop-in");
  wrap.setAttribute("aria-hidden", "true");
  const sk = (cls, width) => {
    const node = el("div", `sk ${cls}`);
    if (width) node.style.width = width;
    return node;
  };
  wrap.appendChild(sk("sk-title"));

  if (mode === "flashcards") {
    wrap.appendChild(sk("sk-line", "30%"));
    wrap.appendChild(sk("sk-card"));
    const controls = el("div", "sk-controls");
    controls.append(sk("sk-btn"), sk("sk-btn", "50px"), sk("sk-btn"));
    wrap.appendChild(controls);
  }

  if (mode === "keywords") {
    wrap.appendChild(sk("sk-line", "80%"));
    const grid = el("div", "keywords");
    grid.style.marginTop = "20px";
    for (let i = 0; i < 6; i++) {
      const box = el("div", "sk-box");
      box.append(sk("sk-line", "45%"), sk("sk-line", "95%"), sk("sk-line", "70%"));
      grid.appendChild(box);
    }
    wrap.appendChild(grid);
  }

  if (mode === "quiz") {
    for (let q = 0; q < 3; q++) {
      const box = el("div", "sk-box sk-question");
      box.appendChild(sk("sk-line", q % 2 ? "65%" : "85%"));
      for (let c = 0; c < 4; c++) box.appendChild(sk("sk-choice"));
      wrap.appendChild(box);
    }
  }

  outputEl.appendChild(wrap);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Adds the fade-up entrance animation, staggered by position.
function reveal(node, index = 0, step = 60) {
  node.classList.add("reveal");
  node.style.setProperty("--d", `${index * step}ms`);
  return node;
}

function setStatus(message, { loading = false, error = false } = {}) {
  statusEl.hidden = !message;
  statusEl.className = "status" + (error ? " error" : "");
  statusEl.innerHTML = "";
  if (!message) return;
  if (loading) statusEl.appendChild(el("span", "spinner"));
  statusEl.appendChild(el("span", "status-text", message));
  reveal(statusEl);
}

// Fades out whatever is in the output area, then runs `build` to fill it again.
let swapToken = 0;
let cleanupOutput = null; // set by a renderer that adds things outside the output area
function swapOutput(build) {
  const token = ++swapToken;
  cleanupOutput?.();
  cleanupOutput = null;
  const hasContent = outputEl.childElementCount > 0;
  outputEl.classList.add("fading");
  setTimeout(() => {
    if (token !== swapToken) return;
    outputEl.innerHTML = "";
    outputEl.classList.remove("fading");
    build();
  }, hasContent ? 180 : 0);
}

async function loadFileInfo() {
  const [file, row] = await Promise.all([
    setId ? FileStore.load(setId).catch(() => null) : null,
    setId ? History.get(setId).catch((err) => (console.warn("Couldn't load history:", err), null)) : null,
  ]);
  studyFile = file;
  historyRow = row;

  if (!studyFile && !historyRow) {
    setStatus("This study set wasn't found. Upload a file to start a new one.", { error: true });
    tabs.forEach((t) => (t.disabled = true));
    return;
  }

  // Results saved earlier show up straight away, without asking the AI again.
  for (const mode of ["flashcards", "keywords", "quiz"]) {
    if (historyRow?.[mode]) cache[mode] = historyRow[mode];
  }

  if (historyRow) document.title = `${historyRow.title} · Study Helper`;
}

// Saves a new result to the history. Saves run one at a time so the first one
// creates the row and later ones add to it.
let saveQueue = Promise.resolve();
function saveResult(mode, data) {
  saveQueue = saveQueue.then(async () => {
    try {
      if (historyRow) {
        historyRow = await History.update(setId, { [mode]: data });
      } else {
        const title = (data.short_title || studyFile.name).trim().slice(0, 80) || "Untitled notes";
        historyRow = await History.create({ id: setId, title, file_name: studyFile.name, [mode]: data });
        document.title = `${historyRow.title} · Study Helper`;
      }
    } catch (err) {
      console.warn("Couldn't save to history:", err);
    }
  });
  return saveQueue;
}

function selectMode(mode) {
  if (mode === activeMode) return;
  activeMode = mode;
  tabs.forEach((t) => {
    t.classList.toggle("active", t.dataset.mode === mode);
    t.setAttribute("aria-selected", String(t.dataset.mode === mode));
  });
  moveTabIndicator();
  document.getElementById("studyHint").classList.add("gone");
  stopLoadingMessages();
  setStatus("");

  if (cache[mode]) return swapOutput(() => render(mode, cache[mode]));
  if (!studyFile) return swapOutput(() => renderMissingFile(mode));
  swapOutput(() => renderStartPanel(mode));
}

function renderStartPanel(mode) {
  const info = MODE_INFO[mode];
  const panel = el("div", "start-panel pop-in");
  const startBtn = el("button", "start-btn", "Start");
  startBtn.type = "button";
  startBtn.addEventListener("click", () => generate(mode));
  panel.append(el("h2", null, info.title), el("p", null, info.description), startBtn);
  outputEl.appendChild(panel);
}

// For a history item whose file is no longer in this browser: saved results still
// open, but new ones need the file again.
function renderMissingFile(mode) {
  const panel = el("div", "start-panel pop-in");
  const link = el("a", "start-btn", "Upload again");
  link.href = "index.html";
  panel.append(
    el("h2", null, MODE_INFO[mode].title),
    el("p", null, `This file isn't saved on this device anymore, so a new ${MODE_INFO[mode].title.toLowerCase()} can't be made. Upload it again to make one.`),
    link,
  );
  outputEl.appendChild(panel);
}

async function generate(mode) {
  swapOutput(() => renderSkeleton(mode));
  startLoadingMessages(MODE_INFO[mode].loading);

  try {
    const form = new FormData();
    form.append("mode", mode);
    form.append("file", studyFile, studyFile.name);
    const res = await fetch("/api/study", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    cache[mode] = data;
    saveResult(mode, data);
    if (activeMode !== mode) return; // user switched modes while waiting
    stopLoadingMessages();
    setStatus("");
    swapOutput(() => render(mode, data));
  } catch (err) {
    if (activeMode !== mode) return;
    stopLoadingMessages();
    setStatus(err.message, { error: true });
    swapOutput(() => renderStartPanel(mode));
  }
}

function render(mode, data) {
  outputEl.appendChild(reveal(el("h2", "output-title", data.title || "")));
  if (mode === "keywords") renderKeywords(data);
  if (mode === "flashcards") renderFlashcards(data);
  if (mode === "quiz") renderQuiz(data);
}

function renderKeywords({ summary, keywords = [] }) {
  if (!keywords.length) return outputEl.appendChild(el("p", "empty", "No keywords found in this file."));

  // The summary, with any keyword it mentions highlighted.
  if (summary) outputEl.appendChild(reveal(highlightTerms(summary, keywords.map((k) => k.term)), 1));

  const cards = [];

  // Every term at a glance; clicking one jumps to its card.
  const glance = reveal(el("div", "kw-glance"), 2);
  glance.appendChild(el("div", "kw-glance-label", `${keywords.length} key words`));
  const chips = el("div", "kw-chips");
  keywords.forEach(({ term }, i) => {
    const chip = el("button", `kw-chip tone-${i % 2}`, term);
    chip.type = "button";
    chip.addEventListener("click", () => {
      const card = cards[i];
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.remove("flash");
      void card.offsetWidth;
      card.classList.add("flash");
    });
    chips.appendChild(chip);
  });
  glance.appendChild(chips);
  outputEl.appendChild(glance);

  const list = el("ol", "keywords");
  keywords.forEach(({ term, definition }, i) => {
    const li = reveal(el("li", `kw-card tone-${i % 2}`), i + 3, 45);
    const head = el("div", "kw-head");
    head.append(el("span", "kw-num", String(i + 1).padStart(2, "0")), el("span", "kw-term", term));
    li.append(head, el("p", "kw-def", definition));
    list.appendChild(li);
    cards.push(li);
  });
  outputEl.appendChild(list);
}

// Wraps each keyword found in the text in a <mark>.
function highlightTerms(text, terms) {
  const p = el("p", "output-summary kw-summary");
  const escaped = terms
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!escaped.length) return (p.textContent = text), p;
  const pattern = new RegExp(`\\b(${escaped.join("|")})\\b`, "gi");
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    p.append(text.slice(last, match.index), el("mark", null, match[0]));
    last = match.index + match[0].length;
  }
  p.append(text.slice(last));
  return p;
}

function renderFlashcards({ cards = [] }) {
  if (!cards.length) return outputEl.appendChild(el("p", "empty", "No flashcards could be made from this file."));
  let index = 0;

  const card = el("button", "flashcard");
  card.type = "button";
  const inner = el("div", "flashcard-inner");
  const front = el("div", "flashcard-face front");
  const back = el("div", "flashcard-face back");
  inner.append(front, back);
  card.appendChild(inner);
  card.addEventListener("click", () => card.classList.toggle("flipped"));

  const controls = el("div", "flashcard-controls");
  const prev = el("button", "nav-btn", "← Prev");
  const counter = el("span", "counter");
  const next = el("button", "nav-btn", "Next →");
  controls.append(prev, counter, next);

  const progress = el("div", "progress");
  const progressBar = el("div", "progress-bar");
  progress.appendChild(progressBar);

  function fillBack(points) {
    back.innerHTML = "";
    const list = el("ul", "points");
    const items = Array.isArray(points) ? points : [points];
    items.forEach((p, i) => {
      const li = el("li", "point", p);
      li.style.setProperty("--d", `${i * 90 + 200}ms`);
      list.appendChild(li);
    });
    back.appendChild(list);
  }

  function show(direction = 0) {
    card.classList.remove("flipped");
    const update = () => {
      front.textContent = cards[index].front;
      fillBack(cards[index].back);
      counter.textContent = `${index + 1} / ${cards.length}`;
      progressBar.style.width = `${((index + 1) / cards.length) * 100}%`;
      prev.disabled = index === 0;
      next.disabled = index === cards.length - 1;
    };
    if (!direction) return update();
    card.classList.remove("slide-left", "slide-right");
    void card.offsetWidth; // restart the animation
    card.classList.add(direction > 0 ? "slide-left" : "slide-right");
    setTimeout(update, 150); // swap text while the card is out of view
  }
  prev.addEventListener("click", () => { index--; show(-1); });
  next.addEventListener("click", () => { index++; show(1); });

  outputEl.append(
    reveal(el("p", "output-summary", "Click the card to flip it."), 1),
    reveal(card, 2),
    reveal(controls, 3),
    reveal(progress, 4),
  );
  show();
}

// ---------- Quiz ----------
// One question at a time, like a game show. Answers aren't marked until the end,
// then the quiz turns into a scrollable review with the right answers.

const SHAPES = [
  '<svg viewBox="0 0 24 24"><path d="M12 3 22 20H2z"/></svg>',
  '<svg viewBox="0 0 24 24"><path d="M12 2 22 12 12 22 2 12z"/></svg>',
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>',
  '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>',
];
const LETTERS = ["A", "B", "C", "D", "E", "F"];

function renderQuiz(data) {
  const questions = data.questions || [];
  if (!questions.length) return outputEl.appendChild(el("p", "empty", "No quiz questions could be made from this file."));

  const answers = new Array(questions.length).fill(null);
  let index = 0;
  let locked = false;

  // The question card, with a liquid-filled progress bar right under it.
  const stage = reveal(el("div", "quiz-stage"), 1);
  const slot = el("div", "quiz-slot");
  const progress = el("div", "liquid-progress");
  const track = el("div", "liquid-track");
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", "Quiz progress");
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", String(questions.length));
  const fill = el("div", "liquid-fill");
  fill.appendChild(el("span", "liquid-bubbles"));
  track.appendChild(fill);
  const progressLabel = el("div", "liquid-label");
  progress.append(track, progressLabel);
  stage.append(slot, progress);
  outputEl.appendChild(stage);

  function setProgress() {
    const done = answers.filter((a) => a !== null).length;
    const percent = Math.round((done / questions.length) * 100);
    fill.style.width = `${percent}%`;
    fill.classList.toggle("empty", done === 0);
    track.setAttribute("aria-valuenow", String(done));
    progressLabel.textContent = `${done} of ${questions.length} answered · ${percent}%`;
  }
  setProgress();

  function showQuestion() {
    const q = questions[index];
    const card = el("div", "quiz-card enter");
    card.appendChild(el("div", "quiz-count", `Question ${index + 1} of ${questions.length}`));
    card.appendChild(el("h3", "quiz-question", q.question));
    const grid = el("div", "quiz-tiles");
    q.choices.forEach((choice, ci) => {
      const tile = el("button", `quiz-tile tile-${ci % 4}`);
      tile.type = "button";
      const shape = el("span", "tile-shape");
      shape.innerHTML = SHAPES[ci % 4];
      tile.append(shape, el("span", "tile-text", choice), el("span", "tile-key", String(ci + 1)));
      tile.addEventListener("click", () => answer(ci, tile));
      grid.appendChild(tile);
    });
    card.appendChild(grid);
    slot.replaceChildren(card);
    locked = false;
  }

  function answer(ci, tile) {
    if (locked) return;
    locked = true;
    answers[index] = ci;
    setProgress();
    const card = slot.firstElementChild;
    tile.classList.add("picked");
    setTimeout(() => card.classList.add("leave"), 180);
    setTimeout(() => {
      index++;
      if (index < questions.length) showQuestion();
      else finish();
    }, 520);
  }

  function onKey(e) {
    if (index >= questions.length || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.("input, textarea") || document.querySelector(".deep-view, .dialog-backdrop")) return;
    const n = Number(e.key);
    const tiles = stage.querySelectorAll(".quiz-tile");
    if (n >= 1 && n <= tiles.length) tiles[n - 1].click();
  }
  document.addEventListener("keydown", onKey);

  function finish() {
    document.removeEventListener("keydown", onKey);
    progressLabel.textContent = "All done! Here are your results…";
    // Let the full bar show for a moment, then fade it out and show the results.
    setTimeout(() => stage.classList.add("finished"), 700);
    setTimeout(() => {
      stage.remove();
      renderQuizResults(data, answers, () => swapOutput(() => render("quiz", data))); // retake
    }, 1050);
  }

  cleanupOutput = () => document.removeEventListener("keydown", onKey);
  showQuestion();
}

function renderQuizResults(data, answers, retake) {
  const questions = data.questions;
  const correct = questions.filter((q, i) => answers[i] === q.answer_index).length;
  const percent = Math.round((correct / questions.length) * 100);
  const message =
    percent === 100 ? "Perfect score! You really know this." :
    percent >= 80 ? "Great job! Just a few to review." :
    percent >= 50 ? "Good start. Review the ones you missed below." :
    "Keep going! Read through the answers below, then try again.";

  const results = el("section", "quiz-results pop-in");
  const ring = el("div", "score-ring");
  ring.style.setProperty("--p", percent);
  ring.append(el("span", "score-percent", `${percent}%`));
  const text = el("div", "score-text");
  text.append(
    el("div", "score-label", "Your results"),
    el("div", "score-big", `${correct} of ${questions.length} correct`),
    el("p", "score-message", message),
  );
  const again = el("button", "start-btn retake-btn", "Retake quiz");
  again.type = "button";
  again.addEventListener("click", retake);
  text.appendChild(again);
  results.append(ring, text);
  outputEl.appendChild(results);

  outputEl.appendChild(reveal(el("h3", "review-heading", "Review your answers"), 2));

  questions.forEach((q, qi) => {
    const chosen = answers[qi];
    const right = chosen === q.answer_index;
    const box = reveal(el("article", `question review ${right ? "is-right" : "is-wrong"}`), qi + 3, 60);

    const top = el("div", "review-top");
    top.append(
      el("span", "review-num", `Question ${qi + 1}`),
      el("span", `review-badge ${right ? "right" : "wrong"}`, right ? "✓ Correct" : "✗ Incorrect"),
    );
    box.append(top, el("div", "question-text", q.question));

    const choices = el("div", "choices");
    q.choices.forEach((choice, ci) => {
      const row = el("div", "choice");
      row.appendChild(el("span", "choice-letter", LETTERS[ci]));
      row.appendChild(el("span", "choice-text", choice));
      if (ci === q.answer_index) {
        row.classList.add("correct");
        row.appendChild(el("span", "choice-tag", ci === chosen ? "Your answer" : "Right answer"));
      } else if (ci === chosen) {
        row.classList.add("wrong");
        row.appendChild(el("span", "choice-tag", "Your answer"));
      }
      choices.appendChild(row);
    });
    box.append(choices, el("p", "explanation", q.explanation));

    const explore = el("button", "explore-link", "Explore deeper");
    explore.type = "button";
    explore.addEventListener("click", () => openDeepView(box, data, qi, chosen));
    box.appendChild(explore);

    outputEl.appendChild(box);
  });
}

// ---------- Explore deeper ----------
// The question card grows to fill the screen and shows a fuller AI explanation.
const deepCache = new Map(); // "question index:chosen" -> explanation

function openDeepView(card, data, qi, chosen) {
  const q = data.questions[qi];
  const right = chosen === q.answer_index;
  const from = card.getBoundingClientRect();

  const view = el("div", "deep-view");
  view.setAttribute("role", "dialog");
  view.setAttribute("aria-modal", "true");
  view.setAttribute("aria-label", "Deeper explanation");
  Object.assign(view.style, { top: `${from.top}px`, left: `${from.left}px`, width: `${from.width}px`, height: `${from.height}px` });

  const backdrop = el("div", "deep-backdrop");

  const close = el("button", "deep-close");
  close.type = "button";
  close.setAttribute("aria-label", "Close explanation");
  close.title = "Close (Esc)";
  close.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg><span>Close</span>';

  const inner = el("div", "deep-inner");
  const head = el("div", "deep-head");
  head.append(
    el("div", "deep-kicker", `Question ${qi + 1} · Explore deeper`),
    el("h2", "deep-question", q.question),
  );
  const answersRow = el("div", "deep-answers");
  if (!right && chosen !== null) answersRow.appendChild(answerChip("Your answer", q.choices[chosen], "wrong"));
  answersRow.appendChild(answerChip(right ? "Your answer (correct)" : "Right answer", q.choices[q.answer_index], "right"));
  head.appendChild(answersRow);

  const body = el("div", "deep-body");
  inner.append(head, body);
  view.append(close, inner);
  document.body.append(backdrop, view);
  document.body.classList.add("deep-open");

  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      backdrop.classList.add("open");
      view.classList.add("open");
    }),
  );
  close.focus();

  function shut() {
    document.removeEventListener("keydown", onKey);
    const to = card.getBoundingClientRect();
    view.classList.remove("open");
    backdrop.classList.remove("open");
    Object.assign(view.style, { top: `${to.top}px`, left: `${to.left}px`, width: `${to.width}px`, height: `${to.height}px` });
    view.classList.add("closing");
    document.body.classList.remove("deep-open");
    setTimeout(() => {
      view.remove();
      backdrop.remove();
    }, 400);
  }
  const onKey = (e) => e.key === "Escape" && shut();
  document.addEventListener("keydown", onKey);
  close.addEventListener("click", shut);
  backdrop.addEventListener("click", shut);

  loadDeep(body, data, qi, chosen);
}

function answerChip(label, text, kind) {
  const chip = el("div", `deep-chip ${kind}`);
  chip.append(el("span", "deep-chip-label", label), el("span", "deep-chip-text", text));
  return chip;
}

async function loadDeep(body, data, qi, chosen) {
  const q = data.questions[qi];
  const key = `${qi}:${chosen}`;
  body.replaceChildren(deepSkeleton());
  try {
    let info = deepCache.get(key);
    if (!info) {
      const res = await fetch("/api/explore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: data.title,
          question: q.question,
          choices: q.choices,
          answer_index: q.answer_index,
          chosen_index: chosen,
        }),
      });
      info = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(info.error || `Request failed (${res.status})`);
      deepCache.set(key, info);
    }
    body.replaceChildren(...deepSections(info, chosen !== q.answer_index));
  } catch (err) {
    const retry = el("button", "start-btn", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => loadDeep(body, data, qi, chosen));
    const box = el("div", "deep-error pop-in");
    box.append(el("p", null, err.message), retry);
    body.replaceChildren(box);
  }
}

function deepSections(info, wasWrong) {
  const parts = [];
  let n = 0;
  const section = (cls, title, content) => {
    const s = reveal(el("section", `deep-section ${cls}`), n++, 90);
    s.appendChild(el("h3", null, title));
    (Array.isArray(content) ? content : [content]).forEach((t) => s.appendChild(el("p", null, t)));
    parts.push(s);
  };
  section("big-idea", "The big idea", info.big_idea);
  if (wasWrong && info.why_wrong) section("why-wrong", "Why your answer was incorrect", info.why_wrong);
  section("explain", "Let's dig in", info.explanation || []);
  if (info.example) section("example", "Think of it like this", info.example);
  if (info.remember) section("remember", "Remember it", info.remember);
  return parts;
}

function deepSkeleton() {
  const wrap = el("div", "skeleton deep-skeleton");
  wrap.setAttribute("aria-hidden", "true");
  ["40%", "95%", "88%", "92%", "35%", "90%", "70%"].forEach((w, i) => {
    const line = el("div", `sk ${i === 0 || i === 4 ? "sk-title" : "sk-line"}`);
    line.style.width = w;
    wrap.appendChild(line);
  });
  const status = el("p", "deep-loading");
  status.append(el("span", "spinner"), el("span", null, "Writing a deeper explanation…"));
  const box = el("div");
  box.append(status, wrap);
  return box;
}

// Slides the highlight under the active tab.
function moveTabIndicator() {
  const active = tabs.find((t) => t.classList.contains("active"));
  if (!active) return;
  tabIndicator.style.width = `${active.offsetWidth}px`;
  tabIndicator.style.transform = `translateX(${active.offsetLeft}px)`;
  tabIndicator.classList.add("visible");
}
new ResizeObserver(moveTabIndicator).observe(document.querySelector(".tabs")); // follows sidebar and window changes

tabs.forEach((t) => t.addEventListener("click", () => selectMode(t.dataset.mode)));
loadFileInfo();
