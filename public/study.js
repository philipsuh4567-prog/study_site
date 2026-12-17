const setId = new URLSearchParams(location.search).get("set"); // this study set's history id
let studyFile = null; // the uploaded file, if it's still saved in this browser
let historyRow = null; // this study set's saved row in the history, once one exists
const statusEl = document.getElementById("status");
const outputEl = document.getElementById("output");
const pills = [...document.querySelectorAll(".pill")];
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
function swapOutput(build) {
  const token = ++swapToken;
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
    document.getElementById("fileName").textContent = "No file";
    setStatus("This study set wasn't found. Upload a file to start a new one.", { error: true });
    pills.forEach((p) => (p.disabled = true));
    return;
  }

  // Results saved earlier show up straight away, without asking the AI again.
  for (const mode of ["flashcards", "keywords", "quiz"]) {
    if (historyRow?.[mode]) cache[mode] = historyRow[mode];
  }

  document.getElementById("fileName").textContent = historyRow?.file_name || studyFile.name;
  if (historyRow) document.title = `${historyRow.title} · Study Helper`;
  if (studyFile?.type.startsWith("image/")) {
    const img = document.getElementById("preview");
    img.onload = () => img.classList.add("loaded");
    img.src = URL.createObjectURL(studyFile);
    img.hidden = false;
  }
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
  pills.forEach((p) => p.classList.toggle("active", p.dataset.mode === mode));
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
  if (summary) outputEl.appendChild(reveal(el("p", "output-summary", summary), 1));
  if (!keywords.length) return outputEl.appendChild(el("p", "empty", "No keywords found in this file."));
  const list = el("ul", "keywords");
  keywords.forEach(({ term, definition }, i) => {
    const li = reveal(el("li"), i + 2, 50);
    li.append(el("div", "term", term), el("div", "definition", definition));
    list.appendChild(li);
  });
  outputEl.appendChild(list);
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

function renderQuiz({ questions = [] }) {
  if (!questions.length) return outputEl.appendChild(el("p", "empty", "No quiz questions could be made from this file."));
  let answered = 0;
  let correct = 0;
  const score = el("p", "quiz-score");

  questions.forEach((q, qi) => {
    const box = reveal(el("div", "question"), qi + 1, 70);
    box.appendChild(el("div", "question-text", `${qi + 1}. ${q.question}`));
    const choices = el("div", "choices");
    const explanation = el("p", "explanation", q.explanation);
    explanation.hidden = true;

    q.choices.forEach((choice, ci) => {
      const btn = el("button", "choice", choice);
      btn.type = "button";
      btn.addEventListener("click", () => {
        choices.querySelectorAll("button").forEach((b, bi) => {
          b.disabled = true;
          if (bi === q.answer_index) b.classList.add("correct");
        });
        if (ci !== q.answer_index) btn.classList.add("wrong");
        else correct++;
        answered++;
        explanation.hidden = false;
        explanation.classList.add("pop-in");
        if (answered === questions.length) {
          score.textContent = `You got ${correct} out of ${questions.length} right.`;
          score.classList.add("pop-in");
        }
      });
      choices.appendChild(btn);
    });

    box.append(choices, explanation);
    outputEl.appendChild(box);
  });
  outputEl.appendChild(score);
}

pills.forEach((p) => p.addEventListener("click", () => selectMode(p.dataset.mode)));
loadFileInfo();
