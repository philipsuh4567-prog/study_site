const fileInput = document.getElementById("fileInput");
const uploadBtn = document.getElementById("uploadBtn");
const dropzone = document.getElementById("dropzone");
const dropTitle = document.getElementById("dropTitle");
const statusEl = document.getElementById("status");
let uploading = false;

// The whole drop zone (and the button inside it) opens the file picker.
dropzone.addEventListener("click", () => {
  if (!uploading) fileInput.click();
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  fileInput.value = ""; // allow picking the same file again
  if (file) uploadFile(file);
});

// Drag and drop: a file dragged anywhere over the page lights up the drop zone,
// and dropping it anywhere uploads it.
let dragDepth = 0;

function hasFiles(e) {
  return [...(e.dataTransfer?.types || [])].includes("Files");
}

function setDragging(on) {
  dropzone.classList.toggle("dragging", on);
  dropTitle.textContent = on ? "Drop it to upload" : "Drag and drop your file here";
}

window.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  setDragging(true);
});

window.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); // required so the browser allows the drop
  e.dataTransfer.dropEffect = "copy";
});

window.addEventListener("dragleave", (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) setDragging(false);
});

window.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); // stop the browser from opening the file
  dragDepth = 0;
  setDragging(false);
  const files = e.dataTransfer.files;
  if (files.length > 1) return showError("Drop one file at a time.");
  if (files[0] && !uploading) uploadFile(files[0]);
});

function showError(message) {
  statusEl.hidden = false;
  statusEl.className = "status error";
  void statusEl.offsetWidth; // restart the shake animation
  statusEl.classList.add("shake");
  statusEl.textContent = message;
}

async function uploadFile(file) {
  uploading = true;
  uploadBtn.disabled = true;
  statusEl.hidden = false;
  statusEl.className = "status pop-in";
  statusEl.innerHTML = '<span class="spinner"></span>';
  statusEl.append(`Uploading ${file.name}…`);

  const form = new FormData();
  form.append("file", file);

  try {
    const res = await fetch("/api/upload", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
    leaveTo(`study.html?id=${encodeURIComponent(data.id)}`);
  } catch (err) {
    showError(err.message);
    uploading = false;
    uploadBtn.disabled = false;
  }
}
