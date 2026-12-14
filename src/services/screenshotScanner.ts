/**
 * On-device screenshot thumbnail generator & QR code URL detector.
 * Zero bytes uploaded to any cloud server; 100% Chrome MV3 CSP compliant.
 */

export interface ScannedScreenshotResult {
  thumbnailDataUrl: string;
  detectedUrl: string | null;
  detectedText: string | null;
  fileName: string;
}

interface BarcodeDetectorInstance {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

interface WindowWithBarcodeDetector extends Window {
  BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorInstance;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = src;
  });
}

function createCompressedThumbnail(img: HTMLImageElement, maxWidth = 560): string {
  const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return img.src;
  ctx.drawImage(img, 0, 0, w, h);
  try {
    return canvas.toDataURL('image/jpeg', 0.78);
  } catch {
    return img.src;
  }
}

async function detectQrPayloadOnDevice(img: HTMLImageElement): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const Detector = (window as WindowWithBarcodeDetector).BarcodeDetector;
  if (!Detector) return null;

  try {
    const detector = new Detector({ formats: ['qr_code'] });
    const barcodes = await detector.detect(img);
    for (const code of barcodes) {
      const val = (code.rawValue ?? '').trim();
      if (val) return val;
    }
  } catch {
    // BarcodeDetector may not support qr_code on some desktop OSes; fail silently
  }
  return null;
}

export async function scanScreenshotOnDevice(file: File): Promise<ScannedScreenshotResult> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);
  const thumbnailDataUrl = createCompressedThumbnail(img, 560);
  const qrPayload = await detectQrPayloadOnDevice(img);

  let detectedUrl: string | null = null;
  if (qrPayload) {
    const urlMatch = qrPayload.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
      detectedUrl = urlMatch[0];
    } else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(qrPayload)) {
      detectedUrl = `https://${qrPayload}`;
    }
  }

  return {
    thumbnailDataUrl,
    detectedUrl,
    detectedText: qrPayload && !detectedUrl ? qrPayload : null,
    fileName: file.name || `screenshot-${new Date().toLocaleTimeString()}.png`,
  };
}
