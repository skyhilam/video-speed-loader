import { parseTotalSizeFromRange } from '../shared/urlNormalizer.ts';

export { parseTotalSizeFromRange };

export function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  } catch {
    return null;
  }
}

export function applyCachedBlobToVideo(
  video: HTMLVideoElement,
  blob: Blob,
  blobByVideo: WeakMap<HTMLVideoElement, string>,
  activeBlobUrls: Set<string>,
  requireUnplayedInit: boolean,
): boolean {
  const previousSrc = video.currentSrc || video.src;
  if (previousSrc.startsWith('blob:')) {
    return false;
  }
  if (requireUnplayedInit && (!video.paused || video.currentTime > 0)) {
    return false;
  }
  const oldUrl = blobByVideo.get(video);
  if (oldUrl) {
    URL.revokeObjectURL(oldUrl);
    activeBlobUrls.delete(oldUrl);
  }
  const objectUrl = URL.createObjectURL(blob);
  blobByVideo.set(video, objectUrl);
  activeBlobUrls.add(objectUrl);

  const savedRate = video.playbackRate;
  const savedVolume = video.volume;
  const savedMuted = video.muted;
  const onMetadata = (): void => {
    video.removeEventListener('error', onError);
    video.playbackRate = savedRate;
    video.volume = savedVolume;
    video.muted = savedMuted;
  };
  const onError = (): void => {
    video.removeEventListener('loadedmetadata', onMetadata);
    URL.revokeObjectURL(objectUrl);
    activeBlobUrls.delete(objectUrl);
    blobByVideo.delete(video);
    if (previousSrc) {
      video.src = previousSrc;
      video.load();
    }
  };
  video.addEventListener('error', onError, { once: true });
  video.addEventListener('loadedmetadata', onMetadata, { once: true });
  video.src = objectUrl;
  video.load();
  return true;
}

export function revokeAllBlobUrls(activeBlobUrls: Set<string>): void {
  for (const url of activeBlobUrls) {
    URL.revokeObjectURL(url);
  }
  activeBlobUrls.clear();
}

export function resolveVideoSourceUrl(video: HTMLVideoElement): string {
  const direct = video.currentSrc || video.getAttribute('src');
  return direct || video.querySelector('source[src]')?.getAttribute('src') || '';
}

export function mutationTouchesVideo(mutations: readonly MutationRecord[]): boolean {
  for (const m of mutations) {
    if (m.type === 'attributes') {
      if (m.target instanceof HTMLVideoElement || m.target instanceof HTMLSourceElement) {
        return true;
      }
      continue;
    }
    for (const node of m.addedNodes) {
      if (node instanceof HTMLVideoElement || node instanceof HTMLSourceElement) {
        return true;
      }
    }
    for (const node of m.removedNodes) {
      if (node instanceof HTMLVideoElement) {
        return true;
      }
    }
  }
  return false;
}
