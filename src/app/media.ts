/** Shrink a camera photo on the phone (to about 1600 px on the long side, JPEG) before saving or sending. */
export async function downscalePhoto(file: Blob, maxSide = 1600, quality = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode photo'))), 'image/jpeg', quality),
  );
}

/**
 * Safari (every browser on iPhone is Safari underneath) can record webm/opus but cannot decode it again for
 * transcription, so WebKit gets mp4 first. Chrome, Edge and Firefox record and decode webm/opus well.
 */
export const isWebKitOnly = (ua: string) => /AppleWebKit/.test(ua) && !/Chrome\/|Chromium|Edg\/|Android/.test(ua);

/** Best MediaRecorder format this browser supports and can also decode for voice-to-text. */
export function pickAudioType(
  ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  supported: (t: string) => boolean = (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t),
): string | undefined {
  const order = isWebKitOnly(ua)
    ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']
    : ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'];
  return order.find(supported);
}

export const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);
