export interface DiagnosticEntry {
  code: string;
  detail: string;
  ts: number;
}

export interface DiagnosticsTracker {
  record: (code: string, error?: unknown) => void;
  getSummary: () => { errorCount: number; lastError: string | null };
  getRecent: () => DiagnosticEntry[];
  reset: () => void;
}

const MAX_RECENT_ENTRIES = 10;

function formatErrorDetail(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`.slice(0, 120);
  }
  if (typeof error === 'string') {
    return error.slice(0, 120);
  }
  return '';
}

export function createDiagnostics(): DiagnosticsTracker {
  const recent: DiagnosticEntry[] = [];
  let errorCount = 0;
  let lastError: string | null = null;

  const record = (code: string, error?: unknown): void => {
    const detail = formatErrorDetail(error);
    errorCount += 1;
    lastError = detail ? `${code} (${detail})` : code;
    recent.push({ code, detail, ts: Date.now() });
    if (recent.length > MAX_RECENT_ENTRIES) {
      recent.shift();
    }
  };

  return {
    record,
    getSummary: () => ({ errorCount, lastError }),
    getRecent: () => [...recent],
    reset: () => {
      recent.length = 0;
      errorCount = 0;
      lastError = null;
    },
  };
}
