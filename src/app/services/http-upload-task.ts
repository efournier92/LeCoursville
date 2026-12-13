import { Observable, Subject } from 'rxjs';

/**
 * XHR-backed upload task exposing the AngularFire-era API the UI uses
 * (`percentageChanges()`, `cancel()`, and a thenable) now that writes go to a
 * server-minted PUT URL instead of the Storage SDK.
 */
export class HttpUploadTask {
  private progress = new Subject<number>();
  private xhr: XMLHttpRequest;
  private promise: Promise<void>;

  constructor(file: File, url: string, headers: Record<string, string>) {
    const xhr = new XMLHttpRequest();
    this.xhr = xhr;
    this.promise = new Promise<void>((resolve, reject) => {
      xhr.open('PUT', url, true);
      for (const [name, value] of Object.entries(headers)) {
        xhr.setRequestHeader(name, value);
      }
      xhr.upload.onprogress = event => {
        const total = event.lengthComputable ? event.total : file.size;
        this.progress.next(total > 0 ? Math.round((event.loaded / total) * 100) : 0);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          this.progress.complete();
          resolve();
        } else {
          reject(new Error(`Upload failed with status ${xhr.status}.`));
        }
      };
      xhr.onerror = () => reject(new Error('Upload failed.'));
      xhr.onabort = () => reject(new Error('Upload cancelled.'));
      xhr.send(file);
    });
  }

  percentageChanges(): Observable<number> {
    return this.progress.asObservable();
  }

  cancel(): void {
    this.xhr.abort();
  }

  then<TResult1 = void, TResult2 = never>(
    onfulfilled?: ((value: void) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.promise.then(onfulfilled, onrejected);
  }
}
