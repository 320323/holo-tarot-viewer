const MAX_DISPLAY_EDGE = 1600;
const MAX_LOSSLESS_BYTES = 1.2 * 1024 * 1024;
const THUMB_MAX_WIDTH = 160;

export interface ProcessedCardImage {
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function encodeCanvasBest(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const webp = await canvasToBlob(canvas, "image/webp", quality);
  if (webp && webp.type === "image/webp") {
    return webp;
  }
  const jpeg = await canvasToBlob(canvas, "image/jpeg", quality);
  if (jpeg) {
    return jpeg;
  }
  const png = await canvasToBlob(canvas, "image/png", 1);
  if (png) {
    return png;
  }
  throw new Error("Canvas blob encoding failed");
}

function renderResizedCanvas(
  source: CanvasImageSource,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(targetW));
  canvas.height = Math.max(1, Math.round(targetH));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to acquire 2D context for image resize");
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function processLoadedSource(
  source: CanvasImageSource,
  naturalWidth: number,
  naturalHeight: number,
  originalBlob?: Blob
): Promise<ProcessedCardImage> {
  const nw = Math.max(1, naturalWidth);
  const nh = Math.max(1, naturalHeight);
  const maxEdge = Math.max(nw, nh);

  // 1. 生成主展示图 Blob：小图保留原文件避免二次压缩损失，大图缩放至长边 <= 1600px
  let imageBlob: Blob;
  let outW = nw;
  let outH = nh;

  if (originalBlob && maxEdge <= MAX_DISPLAY_EDGE && originalBlob.size <= MAX_LOSSLESS_BYTES) {
    imageBlob = originalBlob;
  } else {
    const scale = Math.min(1, MAX_DISPLAY_EDGE / maxEdge);
    outW = Math.max(1, Math.round(nw * scale));
    outH = Math.max(1, Math.round(nh * scale));
    const displayCanvas = renderResizedCanvas(source, outW, outH);
    imageBlob = await encodeCanvasBest(displayCanvas, 0.9);
  }

  // 2. 生成卡册轻量缩略图 Blob（宽 <= 160px，彻底消除卡册解码大图开销）
  const thumbScale = Math.min(1, THUMB_MAX_WIDTH / nw);
  const thumbW = Math.max(1, Math.round(nw * thumbScale));
  const thumbH = Math.max(1, Math.round(nh * thumbScale));
  const thumbCanvas = renderResizedCanvas(source, thumbW, thumbH);
  const thumbBlob = await encodeCanvasBest(thumbCanvas, 0.82);

  return { imageBlob, thumbBlob, width: outW, height: outH };
}

/**
 * 将导入的 File 处理为主图 Blob + 缩略图 Blob
 */
export async function processImportedImageFile(file: File): Promise<ProcessedCardImage> {
  if (typeof createImageBitmap === "function") {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      return await processLoadedSource(bitmap, bitmap.width, bitmap.height, file);
    } catch {
      // 某些格式（如 SVG）可能不支持 createImageBitmap，回退到 HTMLImageElement
    } finally {
      bitmap?.close();
    }
  }

  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(tempUrl);
    return await processLoadedSource(img, img.naturalWidth || 600, img.naturalHeight || 900, file);
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

/**
 * 将旧版 v1 base64 dataUrl 迁移为主图 Blob + 缩略图 Blob
 */
export async function migrateDataUrlToBlobs(dataUrl: string): Promise<ProcessedCardImage> {
  const img = await loadImageElement(dataUrl);
  return processLoadedSource(img, img.naturalWidth || 600, img.naturalHeight || 900);
}

/**
 * 将 Blob 转为 base64 Data URL（用于卡册 JSON 备份导出）
 */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Blob read failed"));
      }
    };
    reader.onerror = () => reject(new Error("Blob read failed"));
    reader.readAsDataURL(blob);
  });
}

/**
 * 将备份中的 base64 Data URL 还原为原始 Blob 并重新生成轻量缩略图
 */
export async function processBackupDataUrl(dataUrl: string): Promise<ProcessedCardImage> {
  const res = await fetch(dataUrl);
  const originalBlob = await res.blob();
  const img = await loadImageElement(dataUrl);
  return processLoadedSource(img, img.naturalWidth || 600, img.naturalHeight || 900, originalBlob);
}
