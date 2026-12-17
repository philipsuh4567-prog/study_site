// Keeps the uploaded file in the browser (IndexedDB) so the study page can send it
// with each request. Needed because the server doesn't remember files between requests.

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // must match the server's limit
const MAX_IMAGE_SIDE = 2000; // big phone photos are scaled down to this before uploading

const FileStore = (() => {
  const DB = "study-helper";
  const STORE = "files";
  const KEY = "current";

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function run(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  }

  return {
    save: (file) => run("readwrite", (s) => s.put(file, KEY)),
    load: () => run("readonly", (s) => s.get(KEY)),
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
