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

/** Largest video the server takes (matches MAX_VIDEO_BYTES in the worker). */
export const MAX_VIDEO_BYTES = 40 * 1024 * 1024;

/** Best MediaRecorder format for a short video. iPhone Safari records MP4 only; others prefer WebM. */
export function pickVideoType(
  ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  supported: (t: string) => boolean = (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t),
): string | undefined {
  const mp4 = ['video/mp4;codecs=avc1,mp4a', 'video/mp4'];
  const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return (isWebKitOnly(ua) ? [...mp4, ...webm] : [...webm, ...mp4]).find(supported);
}

/** The type the server stores: video/mp4, video/webm or video/quicktime, without codecs. */
export function videoUploadType(type: string): string | null {
  const t = type.split(';')[0].trim().toLowerCase();
  return ['video/mp4', 'video/webm', 'video/quicktime'].includes(t) ? t : null;
}

/** How long a video is, in seconds (NaN if the browser can't tell). */
export function videoSeconds(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    const done = (s: number) => {
      URL.revokeObjectURL(url);
      resolve(s);
    };
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => {
      // Chrome reports Infinity for its own WebM recordings until it seeks to the end.
      if (Number.isFinite(v.duration)) return done(v.duration);
      v.ontimeupdate = () => {
        v.ontimeupdate = null;
        done(v.duration);
      };
      v.currentTime = 1e9;
    };
    v.onerror = () => done(Number.NaN);
    v.src = url;
  });
}

/** Why a picked video can't be sent, or null if it's fine. */
export async function videoProblem(file: Blob, maxSeconds: number): Promise<string | null> {
  if (!videoUploadType(file.type)) return 'That video type can’t be sent. Record it in the app instead.';
  if (file.size > MAX_VIDEO_BYTES) return `That video is ${Math.round(file.size / 1024 / 1024)} MB; the most is ${MAX_VIDEO_BYTES / 1024 / 1024} MB. Trim it, or record a short one in the app.`;
  const s = await videoSeconds(file);
  if (Number.isFinite(s) && s > maxSeconds + 0.5) return `That video is ${Math.round(s)} seconds; the most is ${maxSeconds}. Trim it, or record a short one in the app.`;
  return null;
}
