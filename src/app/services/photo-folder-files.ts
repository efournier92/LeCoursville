// Folder picks and drops share one filter/traversal path so the page and the
// upload dialog agree on what counts as an image and which folder was chosen.

export function filterImageFiles(files: File[]): File[] {
  // Firefox folder picks can arrive with an empty MIME type; fall back to
  // the file extension so the upload flow works cross-browser.
  const imageExt = /\.(png|jpe?g|gif|webp|avif|bmp|heic|tiff?)$/i;
  return files.filter(f => f.type.startsWith('image/') || (!f.type && imageExt.test(f.name)));
}

export function basenameOfPickedFolder(files: File[]): string {
  if (files.length === 0) {
    return '';
  }
  const first = files[0];
  const path = (first as any).webkitRelativePath || first.name;
  const parts = String(path).split('/');
  return parts[0] || first.name;
}

export function collectFilesFromDataTransfer(items: DataTransferItemList, cb: (files: File[]) => void): void {
  const files: File[] = [];
  let pending = 0;
  let finishedInitialScan = false;
  const checkDone = () => {
    if (finishedInitialScan && pending === 0) {
      cb(files);
    }
  };
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind !== 'file') {
      continue;
    }
    const entry = (item as any).webkitGetAsEntry?.();
    if (!entry) {
      const file = item.getAsFile();
      if (file) {
        files.push(file);
      }
      continue;
    }
    pending++;
    walkEntry(entry, files, () => {
      pending--;
      checkDone();
    });
  }
  finishedInitialScan = true;
  checkDone();
}

function walkEntry(entry: any, files: File[], done: () => void): void {
  if (entry.isFile) {
    entry.file((file: File) => {
      files.push(file);
      done();
    }, done);
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    let pendingEntries = 1;
    const finishEntry = () => {
      pendingEntries--;
      if (pendingEntries === 0) {
        done();
      }
    };
    const readBatch = () => {
      reader.readEntries((entries: any[]) => {
        if (!entries || entries.length === 0) {
          finishEntry();
          return;
        }
        pendingEntries += entries.length;
        entries.forEach((child: any) => walkEntry(child, files, finishEntry));
        readBatch();
      }, finishEntry);
    };
    readBatch();
  } else {
    done();
  }
}
