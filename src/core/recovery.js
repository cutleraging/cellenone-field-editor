/* IndexedDB transactions serialize competing writes across tabs. Large source files
   and undo histories are stored here rather than in quota-limited localStorage. */
const ProjectRecovery = (() => {
  let database;
  function open() {
    if (database) return database;
    let blocked = false;
    const pending = new Promise((resolve, reject) => {
      const request = indexedDB.open("cellenone-field-editor", 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("sessions")) db.createObjectStore("sessions");
        if (!db.objectStoreNames.contains("templates")) db.createObjectStore("templates", { keyPath: "id" });
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => {
          db.close();
          if (database === pending) database = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(Error("Close other editor tabs to upgrade local storage."));
      };
    });
    database = pending;
    pending.catch(() => { if (database === pending) database = null; });
    return pending;
  }
  async function read() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("sessions", "readonly"),
        r = tx.objectStore("sessions").get("latest");
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    });
  }
  async function write(expected, payload) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("sessions", "readwrite"),
        store = tx.objectStore("sessions");
      let result;
      const r = store.get("latest");
      r.onsuccess = () => {
        const token = r.result?.token || null;
        if (token !== expected) {
          result = { conflict: true, token };
          return;
        }
        const next = crypto.randomUUID();
        store.put({ token: next, payload }, "latest");
        result = { conflict: false, token: next };
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () =>
        reject(tx.error || Error("Recovery transaction aborted"));
    });
  }
  async function templates() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const request = db.transaction("templates").objectStore("templates").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function updateTemplates(update) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("templates", "readwrite");
      let failure;
      update(tx.objectStore("templates"), (error) => {
        failure = error;
        tx.abort();
      });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(failure || tx.error || Error("Could not update the template library."));
    });
  }
  const saveTemplate = (template) => updateTemplates((store) => store.add(template));
  function updateTemplate(template, bundled) {
    return updateTemplates((store, abort) => {
      const request = store.get(template.id);
      request.onsuccess = () => {
        const saved = request.result;
        if (saved?.deleted || (!saved && !bundled)) {
          abort(Error("This template was deleted in another tab. Reopen the editor to refresh the library."));
          return;
        }
        store.put(template);
      };
    });
  }
  const deleteTemplate = (id) => updateTemplates((store) => store.delete(id));
  const hideBundledTemplate = (id) => updateTemplates((store) => store.put({ id, deleted: true }));
  return { read, write, templates, saveTemplate, updateTemplate, deleteTemplate, hideBundledTemplate };
})();
