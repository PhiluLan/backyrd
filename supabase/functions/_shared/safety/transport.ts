/** Every backend round-trip is bounded; queue leases recover process termination. */
export const safetyBackendFetch: typeof fetch = (input, init) => {
  const inherited = init?.signal ??
    (input instanceof Request ? input.signal : undefined);
  return fetch(input, {
    ...init,
    signal: inherited
      ? AbortSignal.any([inherited, AbortSignal.timeout(8_000)])
      : AbortSignal.timeout(8_000),
  });
};
