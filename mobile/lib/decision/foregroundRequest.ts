export type DecisionAppLifecycle = {
  currentState: string;
  addEventListener(event: "change", listener: (state: string) => void): { remove(): void };
};

/** iOS may discard a network task while suspended. Recovery reads the existing
 * result; it must never submit another evaluation. Further App switches while
 * reading remain foreground-gated inside the same bounded recovery window.
 */
export async function runForegroundDecisionRequest<T>(input: {
  lifecycle: DecisionAppLifecycle;
  execute: () => Promise<T>;
  recover: (context: { waitForForeground: () => Promise<void>; remainingMs: () => number }) => Promise<T>;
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
  const waitForForeground = async (originalError?: unknown) => {
    if (Date.now() >= expiresAt) throw originalError ?? new Error("decision_request_recovery_timeout");
    if (input.lifecycle.currentState === "active") return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { wake = undefined; reject(originalError ?? new Error("decision_request_recovery_timeout")); }, expiresAt - Date.now());
      wake = () => { clearTimeout(timer); wake = undefined; resolve(); };
    });
  };
  try {
    try { return await input.execute(); }
    catch (error) {
      if (!leftForeground || !input.isTransportFailure(error) || Date.now() >= expiresAt) throw error;
      await waitForForeground(error);
      return await input.recover({ waitForForeground, remainingMs: () => Math.max(0, expiresAt - Date.now()) });
    }
  } finally { subscription.remove(); }
}

export async function readPendingDecisionResult<T>(input: {
  read: () => Promise<{ pending: true } | { pending: false; value: T }>;
  waitForForeground: () => Promise<void>;
  remainingMs: () => number;
  isTransportFailure: (error: unknown) => boolean;
  pauseMs?: number;
}): Promise<T> {
  const expiresAt = Date.now() + Math.min(35_000, input.remainingMs());
  for (let poll = 0; poll < 10 && Date.now() < expiresAt; poll++) {
    await input.waitForForeground();
    if (Date.now() >= expiresAt) break;
    try {
      const result = await input.read();
      if (!result.pending) return result.value;
    } catch (error) {
      if (!input.isTransportFailure(error)) throw error;
    }
    if (poll < 9) await new Promise<void>(resolve => setTimeout(resolve, Math.min(input.pauseMs ?? 3000, Math.max(0, expiresAt - Date.now()))));
  }
  throw new Error("decision_request_recovery_unavailable");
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
