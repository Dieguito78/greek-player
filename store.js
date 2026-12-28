// Opens a new connection each time: iOS can drop a held one while the app is in the background.
export async function withStore(database, name, mode, action) {
  const db = await new Promise((ok, fail) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(name);
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });
  try {
    return await new Promise((ok, fail) => {
      const transaction = db.transaction(name, mode);
      const request = action(transaction.objectStore(name));
      // Wait for the whole transaction: a full phone can fail it after the request succeeds.
      transaction.oncomplete = () => ok(request.result);
      transaction.onabort = () => fail(transaction.error ?? new Error('Storage failed'));
    });
  } finally { db.close(); }
}

// Gives the user a file to keep: the share sheet on a phone, a download elsewhere.
export async function handOver(name, data) {
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (error) { if (error.name !== 'AbortError') throw error; }
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
