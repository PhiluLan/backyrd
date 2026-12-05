export type DecisionAppLifecycle = {
  currentState: string;
  addEventListener(event: "change", listener: (state: string) => void): { remove(): void };
};

/** iOS may discard a network task while suspended. Resume at most once, using
 * the caller's unchanged idempotency key. Never retry a server/semantic error.
 * The native background service is not extended and no new Decision is minted.
 */
export async function runForegroundDecisionRequest<T>(input: {
  lifecycle: DecisionAppLifecycle;
  execute: () => Promise<T>;
  isTransportFailure: (error: unknown) => boolean;
  resumeWindowMs?: number;
}): Promise<T> {
  const expiresAt = Date.now() + (input.resumeWindowMs ?? 120_000);
  let leftForeground = input.lifecycle.currentState !== "active";
  let wake: (() => void) | undefined;
  const subscription = input.lifecycle.addEventListener("change", state => {
    if (state !== "active") leftForeground = true;
    else wake?.();
  });
  try {
    try { return await input.execute(); }
    catch (error) {
      if (!leftForeground || !input.isTransportFailure(error) || Date.now() >= expiresAt) throw error;
      if (input.lifecycle.currentState !== "active") {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => { wake = undefined; reject(error); }, expiresAt - Date.now());
          wake = () => { clearTimeout(timer); wake = undefined; resolve(); };
        });
      }
      if (Date.now() >= expiresAt) throw error;
      return await input.execute();
    }
  } finally { subscription.remove(); }
}

/** Share a pending native request across duplicate consumers/remounts. Entries
 * are caller-scoped and removed on settlement; no result or token is persisted.
 */
export function createPendingDecisionRequests() {
  const pending = new Map<string, Promise<unknown>>();
  return <T>(key: string, execute: () => Promise<T>): Promise<T> => {
    const existing = pending.get(key);
    if (existing) return existing as Promise<T>;
    const result = Promise.resolve().then(execute);
    pending.set(key, result);
    void result.then(() => pending.delete(key), () => pending.delete(key));
    return result;
  };
}
