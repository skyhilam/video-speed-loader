export async function notifyTabsToClear(
  targetOrigin: string | null,
  clearTimestamp: number,
): Promise<{ notified: number; failed: number }> {
  const tabs = await chrome.tabs.query({});
  let notified = 0;
  let failed = 0;
  const tasks: Array<Promise<void>> = [];

  for (const tab of tabs) {
    if (tab.id === undefined) {
      continue;
    }
    if (targetOrigin && tab.url) {
      try {
        if (new URL(tab.url).origin !== targetOrigin) {
          continue;
        }
      } catch {
        continue;
      }
    }
    const tabId = tab.id;
    tasks.push(
      new Promise<void>((resolve) => {
        chrome.tabs.sendMessage(
          tabId,
          { type: 'CLEAR_SITE_CACHE', targetOrigin, clearTimestamp },
          () => {
            if (chrome.runtime.lastError) {
              failed += 1;
            } else {
              notified += 1;
            }
            resolve();
          },
        );
      }),
    );
  }
  await Promise.all(tasks);
  return { notified, failed };
}

export function withoutKey<T>(record: Record<string, T>, keyToDrop: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== keyToDrop));
}
