type ReadResult<T> = {
  data: T;
  error: unknown;
  status: number;
};

function waitForRetry(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, delay);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

// Only use for reads: retrying a write could apply the same change twice.
// Disable the SDK's own retries on each request so the retry budget stays bounded.
export async function readWithRetry<T>(
  read: (signal: AbortSignal) => PromiseLike<ReadResult<T>>,
  signal: AbortSignal,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const request = new AbortController();
    const cancel = () => request.abort(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(() => request.abort(), 12_000);
    let failure: unknown;
    let transient = false;
    try {
      const result = await read(request.signal);
      signal.throwIfAborted();
      if (!result.error) return result.data;
      failure = result.error;
      transient = result.status === 0 || result.status === 408 || result.status === 429
        || (result.status >= 500 && result.status < 600);
    } catch (error) {
      signal.throwIfAborted();
      failure = error;
      transient = request.signal.aborted || error instanceof TypeError;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
    if (!transient || attempt === 2) throw failure;
    await waitForRetry(1000 * 2 ** attempt, signal);
  }
}
