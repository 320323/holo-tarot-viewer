import { state } from "../state";
import type { ArtworkAnalysis, ThemePalette } from "../types";

// ==================== RGB -> HSL 与实时色相直方图主题色提取 ====================
export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  return { h, s, l };
}

export function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(1, s));
  l = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
    b = 0;
  } else if (h < 120) {
    r = x;
    g = c;
    b = 0;
  } else if (h < 180) {
    r = 0;
    g = c;
    b = x;
  } else if (h < 240) {
    r = 0;
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    g = 0;
    b = c;
  } else {
    r = c;
    g = 0;
    b = x;
  }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

export function extractThemePalette(imgEl: HTMLImageElement): ThemePalette {
  try {
    const sw = 64;
    const sh = 96;
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return { h: 222, s: 68, accent1: "#6ee7ff", accent2: "#b4a0ff" };
    }
    ctx.drawImage(imgEl, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;

    // 36 个 10° 色相分桶直方图
    const bins = new Float32Array(36);
    const binSatSum = new Float32Array(36);
    const binSinSum = new Float32Array(36);
    const binCosSum = new Float32Array(36);

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const { h, s, l } = rgbToHsl(data[i], data[i + 1], data[i + 2]);

      // 严格过滤纯黑剪影 (L < 0.10)、纯白高光 (L > 0.86) 与低饱和灰 (S < 0.14)
      if (l < 0.10 || l > 0.86 || s < 0.14) continue;

      // 偏向饱满鲜明的主色相，并轻微降低纯金边框色 (38°~54°) 的权重以防喧宾夺主
      const midLWeight = 1.0 - Math.abs(l - 0.45) * 1.1;
      let weight = Math.pow(s, 1.55) * Math.max(0.2, midLWeight);
      if (h >= 36 && h <= 54 && l > 0.42 && s < 0.72) {
        weight *= 0.42;
      }

      const binIdx = Math.floor(h / 10) % 36;
      const rad = (h * Math.PI) / 180;
      bins[binIdx] += weight;
      binSatSum[binIdx] += s * weight;
      binSinSum[binIdx] += Math.sin(rad) * weight;
      binCosSum[binIdx] += Math.cos(rad) * weight;
    }

    // 3-bin 环形平滑寻找主峰，避免边界抖动
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < 36; i++) {
      const prev = (i + 35) % 36;
      const next = (i + 1) % 36;
      const score = bins[i] + (bins[prev] + bins[next]) * 0.45;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx === -1 || bestScore < 0.5) {
      return { h: 222, s: 68, accent1: "#6ee7ff", accent2: "#b4a0ff" };
    }

    // 融合主峰与邻近分桶的精确色相角
    const prev = (bestIdx + 35) % 36;
    const next = (bestIdx + 1) % 36;
    const sinTotal = binSinSum[bestIdx] + (binSinSum[prev] + binSinSum[next]) * 0.45;
    const cosTotal = binCosSum[bestIdx] + (binCosSum[prev] + binCosSum[next]) * 0.45;
    const satTotal = binSatSum[bestIdx] + (binSatSum[prev] + binSatSum[next]) * 0.45;
    const h = ((Math.atan2(sinTotal, cosTotal) * 180) / Math.PI + 360) % 360;
    const avgSat = Math.max(0.42, Math.min(0.92, satTotal / Math.max(0.001, bestScore)));
    const sPct = Math.round(avgSat * 100);
    const h1 = Math.round(h);
    const h2 = Math.round((h + 32) % 360);

    return {
      h: h1,
      s: sPct,
      accent1: `hsl(${h1}, ${Math.min(94, sPct + 16)}%, 68%)`,
      accent2: `hsl(${h2}, ${Math.min(88, sPct + 8)}%, 72%)`,
    };
  } catch {
    return { h: 222, s: 68, accent1: "#6ee7ff", accent2: "#b4a0ff" };
  }
}

export function applyAuroraVars(targetEl: HTMLElement, palette: ThemePalette): void {
  const h = palette.h;
  const s = palette.s;
  const hPlus = (h + 26) % 360;
  const hMinus = (h + 336) % 360;
  const auroraSat = Math.max(58, Math.min(94, s + 12));
  targetEl.style.setProperty("--aurora-c1", `hsla(${h}, ${auroraSat}%, 65%, 0.72)`);
  targetEl.style.setProperty("--aurora-c2", `hsla(${hPlus}, ${Math.max(52, auroraSat - 6)}%, 68%, 0.66)`);
  targetEl.style.setProperty("--aurora-c3", `hsla(${hMinus}, ${Math.max(52, auroraSat - 8)}%, 61%, 0.62)`);
  targetEl.style.setProperty("--aurora-pearl", `hsla(${(h + 10) % 360}, 45%, 92%, 0.78)`);
}

export function clearAuroraVars(targetEl: HTMLElement): void {
  targetEl.style.removeProperty("--aurora-c1");
  targetEl.style.removeProperty("--aurora-c2");
  targetEl.style.removeProperty("--aurora-c3");
  targetEl.style.removeProperty("--aurora-pearl");
}

export function applyThemePalette(root: HTMLElement, palette: ThemePalette, includeAurora = true): void {
  state.themePalette = palette;
  const h = palette.h;
  const s = palette.s;
  const h2 = (h + 32) % 360;

  // 派生深邃富丽且不刺眼的牌背暗调色阶与光晕
  const backSat = Math.max(36, Math.min(72, Math.round(s * 0.82)));
  root.style.setProperty("--theme-h", `${h}`);
  root.style.setProperty("--theme-s", `${s}%`);
  root.style.setProperty("--back-bg-top", `hsl(${h}, ${backSat}%, 18%)`);
  root.style.setProperty("--back-bg-mid", `hsl(${h}, ${Math.min(76, backSat + 4)}%, 10%)`);
  root.style.setProperty("--back-bg-bottom", `hsl(${h}, ${Math.min(80, backSat + 8)}%, 5%)`);
  root.style.setProperty("--theme-glow", `hsla(${h}, ${Math.min(95, s + 16)}%, 62%, 0.44)`);
  root.style.setProperty("--theme-accent", palette.accent1);
  root.style.setProperty("--theme-accent-2", palette.accent2);

  // 同步主题极光同色系流光色阶（转场中可延迟到结束提交，避免旧卡极光突变）
  if (includeAurora) {
    applyAuroraVars(root, palette);
  }

  // 同步舞台背景呼吸氛围光（通过主循环平滑插值，避免径向渐变跳色）
  const primaryRgb = hslToRgb(h, Math.max(0.45, Math.min(0.85, s / 100)), 0.52);
  const accentRgb = hslToRgb(h2, Math.max(0.45, Math.min(0.82, s / 100)), 0.62);
  state.haloTarget.r = primaryRgb.r;
  state.haloTarget.g = primaryRgb.g;
  state.haloTarget.b = primaryRgb.b;
  state.haloTarget.ar = accentRgb.r;
  state.haloTarget.ag = accentRgb.g;
  state.haloTarget.ab = accentRgb.b;
}

// ==================== 离屏 Canvas：分区防过曝镀膜遮罩 & 实时主题色同步 ====================
interface CachedArtworkEntry {
  analysis: ArtworkAnalysis;
  holoMaskImg: HTMLImageElement | null;
  goldMaskImg: HTMLImageElement | null;
}

const artworkAnalysisCache = new Map<string, CachedArtworkEntry>();
let cachedBackGoldMaskImg: HTMLImageElement | null = null;

export function getCachedMaskImages(cacheKey: string): {
  holoMaskImg: HTMLImageElement | null;
  goldMaskImg: HTMLImageElement | null;
} {
  const entry = artworkAnalysisCache.get(cacheKey);
  return {
    holoMaskImg: entry?.holoMaskImg ?? null,
    goldMaskImg: entry?.goldMaskImg ?? null,
  };
}

export function getBackGoldMaskImage(): HTMLImageElement | null {
  return cachedBackGoldMaskImg;
}

function predecodeMaskUrl(url: string): HTMLImageElement {
  const img = new Image();
  img.src = url;
  if (typeof img.decode === "function") {
    void img.decode().catch(() => {});
  }
  return img;
}

export function computeArtworkAnalysis(imgEl: HTMLImageElement, cacheKey: string | null = null): ArtworkAnalysis {
  if (cacheKey) {
    const cached = artworkAnalysisCache.get(cacheKey);
    if (cached) return cached.analysis;
  }

  const palette = extractThemePalette(imgEl);
  let holoMask =
    "radial-gradient(ellipse 56% 54% at 50% 48%, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0.88) 62%, rgba(255,255,255,1) 100%)";
  let goldMask =
    "radial-gradient(ellipse 72% 76% at 50% 50%, rgba(255,255,255,0.12) 48%, rgba(255,255,255,0.92) 96%)";
  let holoMaskImg: HTMLImageElement | null = null;
  let goldMaskImg: HTMLImageElement | null = null;

  try {
    const maxDim = 320;
    const nw = imgEl.naturalWidth || 400;
    const nh = imgEl.naturalHeight || 600;
    const scale = Math.min(1, maxDim / Math.max(nw, nh));
    const cw = Math.max(32, Math.round(nw * scale));
    const ch = Math.max(32, Math.round(nh * scale));

    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = cw;
    srcCanvas.height = ch;
    const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });

    const holoCanvas = document.createElement("canvas");
    holoCanvas.width = cw;
    holoCanvas.height = ch;
    const holoCtx = holoCanvas.getContext("2d");

    const goldCanvas = document.createElement("canvas");
    goldCanvas.width = cw;
    goldCanvas.height = ch;
    const goldCtx = goldCanvas.getContext("2d");

    if (srcCtx && holoCtx && goldCtx) {
      srcCtx.drawImage(imgEl, 0, 0, cw, ch);
      const imgData = srcCtx.getImageData(0, 0, cw, ch).data;
      const holoBuf = holoCtx.createImageData(cw, ch);
      const goldBuf = goldCtx.createImageData(cw, ch);

      const borderThick = Math.min(cw, ch) * 0.13;

      for (let y = 0; y < ch; y++) {
        const distY = Math.min(y, ch - 1 - y);
        for (let x = 0; x < cw; x++) {
          const idx = (y * cw + x) * 4;
          const r = imgData[idx];
          const g = imgData[idx + 1];
          const b = imgData[idx + 2];

          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

          // 1. holoMask：保护亮白礼服与纯黑剪影，增强暗部星空与彩色区全息通透度
          let whiteGuard = 1.0;
          if (lum > 0.58) {
            const highFactor = Math.min(1, (lum - 0.58) / 0.30);
            const lowSatFactor = Math.max(0, 1 - sat * 2.4);
            whiteGuard = 1.0 - highFactor * lowSatFactor * 0.90;
          }
          const blackGuard = lum < 0.055 ? 0.16 + (lum / 0.055) * 0.84 : 1.0;
          const colorBoost = 0.72 + Math.min(0.28, sat * 0.55);
          const holoAlpha = Math.max(0.06, Math.min(1.0, whiteGuard * blackGuard * colorBoost));

          holoBuf.data[idx] = 255;
          holoBuf.data[idx + 1] = 255;
          holoBuf.data[idx + 2] = 255;
          holoBuf.data[idx + 3] = Math.round(holoAlpha * 255);

          // 2. goldMask：提取暖金花纹、弯月、罗马数字与边框
          const distX = Math.min(x, cw - 1 - x);
          const edgeDist = Math.min(distX, distY);
          const borderProximity = Math.max(0, 1 - edgeDist / borderThick);
          const warmth = (r - b) / 255;
          const gBalance = (g - b * 0.85) / 255;

          let goldScore = 0;
          if (warmth > 0.10 && gBalance > 0.05 && r > 95 && lum > 0.24 && sat > 0.18) {
            goldScore = Math.min(1, (warmth * 2.4 + sat * 0.65) * (0.68 + borderProximity * 0.55));
          } else if (borderProximity > 0.55 && lum > 0.45 && warmth > 0.04) {
            goldScore = borderProximity * 0.55;
          }

          goldBuf.data[idx] = 255;
          goldBuf.data[idx + 1] = 255;
          goldBuf.data[idx + 2] = 255;
          goldBuf.data[idx + 3] = Math.round(Math.min(1, goldScore) * 255);
        }
      }

      holoCtx.putImageData(holoBuf, 0, 0);
      goldCtx.putImageData(goldBuf, 0, 0);

      const featherMask = (sourceCanvas: HTMLCanvasElement, blurPx: number): string => {
        const out = document.createElement("canvas");
        out.width = cw;
        out.height = ch;
        const ctx = out.getContext("2d");
        if (!ctx) return "";
        ctx.filter = `blur(${blurPx}px)`;
        ctx.drawImage(sourceCanvas, 0, 0);
        return out.toDataURL("image/png");
      };

      const holoUrl = featherMask(holoCanvas, 3.2);
      const goldUrl = featherMask(goldCanvas, 1.8);
      if (holoUrl) {
        holoMask = `url("${holoUrl}")`;
        holoMaskImg = predecodeMaskUrl(holoUrl);
      }
      if (goldUrl) {
        goldMask = `url("${goldUrl}")`;
        goldMaskImg = predecodeMaskUrl(goldUrl);
      }
    }
  } catch {
    // 保留默认径向回退遮罩
  }

  const result: ArtworkAnalysis = { palette, holoMask, goldMask };
  if (cacheKey) {
    if (artworkAnalysisCache.size >= 24) {
      const oldestKey = artworkAnalysisCache.keys().next().value;
      if (oldestKey !== undefined) {
        artworkAnalysisCache.delete(oldestKey);
      }
    }
    artworkAnalysisCache.set(cacheKey, { analysis: result, holoMaskImg, goldMaskImg });
  }
  return result;
}

export function evictArtworkCache(cacheKey: string): void {
  artworkAnalysisCache.delete(cacheKey);
}

export function applyBaseMasks(sceneEl: HTMLElement, analysis: ArtworkAnalysis): void {
  sceneEl.style.setProperty("--holo-mask", analysis.holoMask);
  sceneEl.style.setProperty("--gold-mask", analysis.goldMask);
}

export function applyNextMasks(sceneEl: HTMLElement, analysis: ArtworkAnalysis): void {
  sceneEl.style.setProperty("--holo-mask-next", analysis.holoMask);
  sceneEl.style.setProperty("--gold-mask-next", analysis.goldMask);
}

export function analyzeArtworkAndGenerateMasks(
  root: HTMLElement,
  sceneEl: HTMLElement,
  imgEl: HTMLImageElement,
  cacheKey: string | null = null
): ArtworkAnalysis {
  const analysis = computeArtworkAnalysis(imgEl, cacheKey);
  applyThemePalette(root, analysis.palette);
  applyBaseMasks(sceneEl, analysis);
  return analysis;
}

// ==================== 牌背专属烫金线稿遮罩提取（仅运行一次） ====================
export function computeBackGoldMask(imgEl: HTMLImageElement): string {
  try {
    const maxDim = 480;
    const nw = imgEl.naturalWidth || 686;
    const nh = imgEl.naturalHeight || 1024;
    const scale = Math.min(1, maxDim / Math.max(nw, nh));
    const cw = Math.max(32, Math.round(nw * scale));
    const ch = Math.max(32, Math.round(nh * scale));

    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = cw;
    srcCanvas.height = ch;
    const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });

    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = cw;
    maskCanvas.height = ch;
    const maskCtx = maskCanvas.getContext("2d");

    if (!srcCtx || !maskCtx) return "none";

    srcCtx.drawImage(imgEl, 0, 0, cw, ch);
    const data = srcCtx.getImageData(0, 0, cw, ch).data;
    const outBuf = maskCtx.createImageData(cw, ch);

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const warmth = (r - b) / 255;
      const gBalance = (g - b * 0.88) / 255;

      let goldScore = 0;
      if (warmth > 0.08 && gBalance > 0.04 && r > 85 && lum > 0.20) {
        // 精准命中暖金蕾丝、四向弯月、星座连线与中央星盘
        goldScore = Math.min(1, warmth * 3.1 + Math.max(0, lum - 0.20) * 1.15);
      } else if (lum > 0.72 && warmth > 0.01) {
        // 命中高光星芒核心
        goldScore = Math.min(1, (lum - 0.65) * 3.0);
      }

      outBuf.data[i] = 255;
      outBuf.data[i + 1] = 255;
      outBuf.data[i + 2] = 255;
      outBuf.data[i + 3] = Math.round(goldScore * 255);
    }

    maskCtx.putImageData(outBuf, 0, 0);

    const out = document.createElement("canvas");
    out.width = cw;
    out.height = ch;
    const outCtx = out.getContext("2d");
    if (!outCtx) return "none";
    outCtx.filter = "blur(0.75px)";
    outCtx.drawImage(maskCanvas, 0, 0);
    const dataUrl = out.toDataURL("image/png");
    cachedBackGoldMaskImg = predecodeMaskUrl(dataUrl);
    return `url("${dataUrl}")`;
  } catch {
    return "none";
  }
}

export function initCardBackArtwork(sceneEl: HTMLElement, backImgEl: HTMLImageElement, src: string): void {
  const applyMask = () => {
    const mask = computeBackGoldMask(backImgEl);
    sceneEl.style.setProperty("--back-gold-mask", mask);
  };

  backImgEl.addEventListener("load", applyMask, { once: true });
  backImgEl.src = src;
  if (backImgEl.complete && backImgEl.naturalWidth > 0) {
    applyMask();
  }
}
