window.RIDMemoryStore = (() => {
  const DB_NAME = "rid-next-spin-memory";
  const DB_VERSION = 1;
  const STORE_NAME = "memory";
  const RECORD_KEY = "historical-transition-memory";
  const FALLBACK_KEY = "ridHistoricalTransitionMemoryV1";

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB is not available."));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open dashboard memory."));
    });
  }

  async function save(memory) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(memory, RECORD_KEY);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("Could not save dashboard memory."));
      });
      db.close();
      localStorage.removeItem(FALLBACK_KEY);
    } catch (error) {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(memory));
    }
  }

  async function load() {
    try {
      const db = await openDb();
      const value = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const request = tx.objectStore(STORE_NAME).get(RECORD_KEY);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error("Could not read dashboard memory."));
      });
      db.close();
      if (value) return value;
    } catch (error) {
      // Continue to localStorage fallback.
    }
    const fallback = localStorage.getItem(FALLBACK_KEY);
    if (!fallback) return null;
    try { return JSON.parse(fallback); } catch { return null; }
  }

  async function clear() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(RECORD_KEY);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("Could not clear dashboard memory."));
      });
      db.close();
    } catch (error) {
      // Ignore and still clear fallback.
    }
    localStorage.removeItem(FALLBACK_KEY);
  }

  return { save, load, clear };
})();
