/** Extract a human-readable message from an unknown catch value. */
export function extractErrorMessage(err: unknown, fallback?: string): string {
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (
      typeof message === 'string' &&
      (message.trim() || fallback === undefined)
    )
      return message;
  }
  return fallback ?? String(err);
}
