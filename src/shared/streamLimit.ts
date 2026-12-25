export async function readBodyWithLimit(
  response: Response,
  maxBytes: number,
  onLimit?: () => void,
): Promise<Uint8Array | null> {
  if (!response.body) {
    return null;
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        onLimit?.();
        return null;
      }
      parts.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return null;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  parts.length = 0;
  return merged;
}

export async function readTextWithLimit(
  response: Response,
  maxBytes: number,
): Promise<string | null> {
  const bytes = await readBodyWithLimit(response, maxBytes);
  if (!bytes) {
    return null;
  }
  return new TextDecoder().decode(bytes);
}
