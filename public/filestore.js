// Keeps recently uploaded files in this browser (IndexedDB), keyed by their history id.
// The study page sends the file with each AI request, since the server doesn't keep files.
// Only the most recent few are kept, so old ones are cleaned up automatically.

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // must match the server's limit
const MAX_IMAGE_SIDE = 2000; // big phone photos are scaled down to this before uploading
const KEEP_FILES = 10;

const FileStore = (() => {
  const DB = "study-helper";
  const STORE = "files";

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE); // old single-file layout
        db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function run(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function prune() {
    const entries = await run("readonly", (s) => s.getAll());
    const keys = await run("readonly", (s) => s.getAllKeys());
    const old = keys
      .map((key, i) => ({ key, savedAt: entries[i]?.savedAt || 0 }))
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(KEEP_FILES);
    for (const { key } of old) await run("readwrite", (s) => s.delete(key));
  }

  return {
    async save(id, file) {
      await run("readwrite", (s) => s.put({ file, savedAt: Date.now() }, id));
      await prune().catch(() => {});
    },
    async load(id) {
      const entry = await run("readonly", (s) => s.get(id));
      return entry?.file || null;
    },
    remove: (id) => run("readwrite", (s) => s.delete(id)),
  };
})();

// Shrinks large photos so they fit under the upload limit. Other files are returned unchanged.
async function prepareFile(file) {
  const resizable = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (!resizable) return file;

  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.width, img.height));
  if (scale === 1 && file.size <= MAX_UPLOAD_BYTES) return file;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (blob && blob.size <= MAX_UPLOAD_BYTES) {
      const name = file.name.replace(/\.\w+$/, "") + ".jpg";
      return new File([blob], name, { type: "image/jpeg" });
    }
  }
  return file;
}
