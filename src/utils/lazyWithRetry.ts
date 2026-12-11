const DEFAULT_RETRY_DELAYS_MS = [250, 650, 1200];

export function isDynamicImportFetchError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('outdated optimize dep') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror') ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror')
  );
}

/**
 * Retries transient Vite/network dynamic `import()` failures before propagating to an ErrorBoundary.
 * Preserves standard static `import('...')` call sites inside `React.lazy(() => retryDynamicImport(() => import('...')))`.
 */
export async function retryDynamicImport<T>(
  importer: () => Promise<T>,
  retryDelaysMs: number[] = DEFAULT_RETRY_DELAYS_MS
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      return await importer();
    } catch (error) {
      lastError = error;
      const canRetry = attempt < retryDelaysMs.length && isDynamicImportFetchError(error);
      if (!canRetry) {
        throw error;
      }
      const delayMs = retryDelaysMs[attempt] ?? 300;
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}
