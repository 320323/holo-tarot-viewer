import { showToast, springs, state } from "../state";
import type { ArtworkAnalysis, DomRefs, EdgeFinish, HoloMode } from "../types";
import {
  applyAuroraVars,
  applyBaseMasks,
  applyNextMasks,
  applyThemePalette,
  clearAuroraVars,
  computeArtworkAnalysis,
} from "./artwork";
import { updateCardSize } from "./physics";

interface SweepParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  flickerPhase: number;
}

interface DiagonalGeometry {
  clipPath: string;
  p1: { u: number; v: number };
  p2: { u: number; v: number };
  trailDir: { x: number; y: number };
}

export interface SweepIncomingPreset {
  mode: HoloMode;
  intensity: number;
  edgeFinish: EdgeFinish;
}

const MODE_CLASSES = [
  "mode-cosmos",
  "mode-prism",
  "mode-aurora",
  "mode-gold",
  "mode-stardust",
  "mode-laser",
] as const;

const EDGE_CLASSES = [
  "edge-gold",
  "edge-silver",
  "edge-rosegold",
  "edge-holo",
  "edge-obsidian",
] as const;

function setElementModeClass(el: HTMLElement, mode: HoloMode): void {
  el.classList.remove(...MODE_CLASSES);
  el.classList.add(`mode-${mode}`);
}

function setElementEdgeClass(el: HTMLElement, edge: EdgeFinish): void {
  el.classList.remove(...EDGE_CLASSES);
  el.classList.add(`edge-${edge}`);
}

function clearNextLayerVisuals(dom: DomRefs): void {
  dom.cardNextLayer.classList.remove(...MODE_CLASSES);
  dom.cardNextLayer.style.removeProperty("--intensity");
  clearAuroraVars(dom.cardNextLayer);
}

// 斜向裁切多边形与扫光线段几何计算
function getDiagonalGeometry(corner: number, progress: number): DiagonalGeometry {
  const s = Math.max(0, Math.min(2, progress * 2));
  let poly: Array<[number, number]>;
  let p1: { u: number; v: number };
  let p2: { u: number; v: number };
  let trailDir: { x: number; y: number };

  if (corner === 0) {
    // 左上 -> 右下
    trailDir = { x: -0.707, y: -0.707 };
    if (s <= 1) {
      poly = [[0, 0], [s, 0], [0, s]];
      p1 = { u: s, v: 0 };
      p2 = { u: 0, v: s };
    } else {
      const k = s - 1;
      poly = [[0, 0], [1, 0], [1, k], [k, 1], [0, 1]];
      p1 = { u: 1, v: k };
      p2 = { u: k, v: 1 };
    }
  } else if (corner === 1) {
    // 右上 -> 左下
    trailDir = { x: 0.707, y: -0.707 };
    if (s <= 1) {
      poly = [[1, 0], [1, s], [1 - s, 0]];
      p1 = { u: 1 - s, v: 0 };
      p2 = { u: 1, v: s };
    } else {
      const k = s - 1;
      poly = [[1, 0], [1, 1], [1 - k, 1], [0, k], [0, 0]];
      p1 = { u: 0, v: k };
      p2 = { u: 1 - k, v: 1 };
    }
  } else if (corner === 2) {
    // 左下 -> 右上
    trailDir = { x: -0.707, y: 0.707 };
    if (s <= 1) {
      poly = [[0, 1], [0, 1 - s], [s, 1]];
      p1 = { u: 0, v: 1 - s };
      p2 = { u: s, v: 1 };
    } else {
      const k = s - 1;
      poly = [[0, 1], [0, 0], [k, 0], [1, 1 - k], [1, 1]];
      p1 = { u: k, v: 0 };
      p2 = { u: 1, v: 1 - k };
    }
  } else {
    // 右下 -> 左上
    trailDir = { x: 0.707, y: 0.707 };
    if (s <= 1) {
      poly = [[1, 1], [1 - s, 1], [1, 1 - s]];
      p1 = { u: 1 - s, v: 1 };
      p2 = { u: 1, v: 1 - s };
    } else {
      const k = s - 1;
      poly = [[1, 1], [0, 1], [0, 1 - k], [1 - k, 0], [1, 0]];
      p1 = { u: 0, v: 1 - k };
      p2 = { u: 1 - k, v: 0 };
    }
  }

  const clipPath = `polygon(${poly
    .map(([u, v]) => `${(u * 100).toFixed(2)}% ${(v * 100).toFixed(2)}%`)
    .join(", ")})`;

  return { clipPath, p1, p2, trailDir };
}

// 平滑缓动函数（Ease In-Out Cubic）
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// ==================== 随机角落斜向像素粒子导入/切卡动画引擎（电影级舒缓节奏） ====================
const sweepAnim: {
  active: boolean;
  rafId: number | null;
  commitToken: number;
  corner: number;
  startTime: number;
  duration: number;
  tailDuration: number;
  particles: SweepParticle[];
  palette: string[];
  pendingSrc: string | null;
  pendingAnalysis: ArtworkAnalysis | null;
  pendingMode: HoloMode | null;
  pendingIntensity: number | null;
  pendingEdge: EdgeFinish | null;
  cssW: number;
  cssH: number;
} = {
  active: false,
  rafId: null,
  commitToken: 0,
  corner: 0,
  startTime: 0,
  duration: 1350, // 舒缓优雅的电影级斜线扫描时长 (~1.35s)
  tailDuration: 480, // 扫描结束后残余像素粒子自然消散时长
  particles: [],
  palette: ["#f7e2a8", "#ffffff", "#6ee7ff", "#b4a0ff"],
  pendingSrc: null,
  pendingAnalysis: null,
  pendingMode: null,
  pendingIntensity: null,
  pendingEdge: null,
  cssW: 310,
  cssH: 465,
};

function commitPendingBaseVisuals(
  dom: DomRefs,
  src: string | null,
  analysis: ArtworkAnalysis | null,
  mode: HoloMode | null,
  intensity: number | null,
  edge: EdgeFinish | null
): void {
  if (src) dom.cardImage.src = src;
  if (analysis) {
    applyThemePalette(dom.root, analysis.palette, true);
    applyBaseMasks(dom.cardScene, analysis);
  }
  if (mode) {
    setElementModeClass(dom.cardRig, mode);
  }
  if (intensity !== null) {
    dom.cardScene.style.setProperty("--intensity", intensity.toFixed(2));
  }
  if (edge) {
    setElementEdgeClass(dom.cardRig, edge);
  }
}

/**
 * 若用户在转场动画进行中手动切换光效模式、强度或卡边材质，实时同步过渡新图层与待提交状态
 */
export function syncActiveSweepVisuals(
  dom: DomRefs,
  patch: { mode?: HoloMode; intensity?: number; edgeFinish?: EdgeFinish }
): void {
  if (!sweepAnim.active) return;
  if (patch.mode) {
    sweepAnim.pendingMode = patch.mode;
    setElementModeClass(dom.cardNextLayer, patch.mode);
  }
  if (patch.intensity !== undefined) {
    sweepAnim.pendingIntensity = patch.intensity;
    dom.cardNextLayer.style.setProperty("--intensity", patch.intensity.toFixed(2));
  }
  if (patch.edgeFinish) {
    sweepAnim.pendingEdge = patch.edgeFinish;
  }
}

export function cancelPixelSweep(dom: DomRefs, commitImmediately = false): void {
  sweepAnim.commitToken++;
  if (sweepAnim.rafId !== null) {
    cancelAnimationFrame(sweepAnim.rafId);
    sweepAnim.rafId = null;
  }
  if (commitImmediately) {
    commitPendingBaseVisuals(
      dom,
      sweepAnim.pendingSrc,
      sweepAnim.pendingAnalysis,
      sweepAnim.pendingMode,
      sweepAnim.pendingIntensity,
      sweepAnim.pendingEdge
    );
  }
  sweepAnim.active = false;
  sweepAnim.particles = [];
  sweepAnim.pendingSrc = null;
  sweepAnim.pendingAnalysis = null;
  sweepAnim.pendingMode = null;
  sweepAnim.pendingIntensity = null;
  sweepAnim.pendingEdge = null;
  dom.cardNextLayer.style.display = "none";
  dom.cardNextLayer.style.clipPath = "";
  clearNextLayerVisuals(dom);
  dom.pixelSweepCanvas.style.display = "none";
  dom.pixelSweepCtx.clearRect(0, 0, dom.pixelSweepCanvas.width, dom.pixelSweepCanvas.height);
}

export function startPixelSweepTransition(
  dom: DomRefs,
  newSrc: string,
  loadedImg: HTMLImageElement,
  cacheKey: string | null = null,
  customToast: string | null = null,
  incomingPreset?: SweepIncomingPreset
): void {
  // 快速切卡时干净中止前一次动画并立即提交其最终状态，再启动新转场
  if (sweepAnim.active) {
    cancelPixelSweep(dom, true);
  } else {
    sweepAnim.commitToken++;
  }

  // 若卡片当前显示背面，自动翻回正面以完整展示动画
  if (state.isFlipped) {
    state.isFlipped = false;
    springs.flipY.target = 0;
  }

  const nextMode = incomingPreset?.mode ?? state.holoMode;
  const nextIntensity = incomingPreset?.intensity ?? state.intensity;
  const nextEdge = incomingPreset?.edgeFinish ?? state.edgeFinish;

  // 提前算好（或命中缓存）新图的主题色与专属分区遮罩；
  // 旧卡保留自己的模式、强度与极光色阶，新卡模式/强度/极光严格隔离在 #cardNextLayer 内随斜线显影，彻底消除光效突变
  const incomingAnalysis = computeArtworkAnalysis(loadedImg, cacheKey);
  const incomingPalette = incomingAnalysis.palette;
  applyThemePalette(dom.root, incomingPalette, false);
  applyNextMasks(dom.cardScene, incomingAnalysis);
  setElementModeClass(dom.cardNextLayer, nextMode);
  dom.cardNextLayer.style.setProperty("--intensity", nextIntensity.toFixed(2));
  applyAuroraVars(dom.cardNextLayer, incomingPalette);

  // 同步更新宽高比（保持卡片精致比例）
  if (loadedImg.naturalWidth && loadedImg.naturalHeight) {
    const rawAspect = loadedImg.naturalWidth / loadedImg.naturalHeight;
    state.cardAspect = Math.max(0.55, Math.min(1.2, rawAspect));
    updateCardSize(dom);
  }

  // 随机挑选 4 个角落之一作为起点
  const corner = Math.floor(Math.random() * 4);
  sweepAnim.corner = corner;
  sweepAnim.active = true;
  sweepAnim.startTime = performance.now();
  sweepAnim.particles = [];
  sweepAnim.palette = ["#f7e2a8", "#ffffff", incomingPalette.accent1, incomingPalette.accent2];
  sweepAnim.pendingSrc = newSrc;
  sweepAnim.pendingAnalysis = incomingAnalysis;
  sweepAnim.pendingMode = nextMode;
  sweepAnim.pendingIntensity = nextIntensity;
  sweepAnim.pendingEdge = nextEdge;

  // 准备高清像素粒子 Canvas
  const rect = dom.cardRig.getBoundingClientRect();
  const cssW = Math.max(180, Math.round(rect.width || 310));
  const cssH = Math.max(240, Math.round(rect.height || 465));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  sweepAnim.cssW = cssW;
  sweepAnim.cssH = cssH;

  dom.pixelSweepCanvas.width = Math.round(cssW * dpr);
  dom.pixelSweepCanvas.height = Math.round(cssH * dpr);
  dom.pixelSweepCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  dom.pixelSweepCtx.imageSmoothingEnabled = false;
  dom.pixelSweepCanvas.style.display = "block";

  // 准备过渡新图层（初始 clip-path 为起点 0 面积，包含新图与其专属光效模式/强度/镀膜）
  const initGeom = getDiagonalGeometry(corner, 0);
  dom.cardImageNext.src = newSrc;
  dom.cardNextLayer.style.clipPath = initGeom.clipPath;
  dom.cardNextLayer.style.display = "block";

  if (customToast) {
    showToast(dom, customToast, 2100);
  }

  let lastFrameTs = sweepAnim.startTime;

  function tickSweep(now: number): void {
    if (!sweepAnim.active) return;

    const dt = Math.min(0.05, (now - lastFrameTs) / 1000);
    lastFrameTs = now;
    const elapsed = now - sweepAnim.startTime;
    const rawProgress = Math.min(1, elapsed / sweepAnim.duration);
    const eased = easeInOutCubic(rawProgress);

    const W = sweepAnim.cssW;
    const H = sweepAnim.cssH;
    const geom = getDiagonalGeometry(sweepAnim.corner, eased);
    const pal = sweepAnim.palette;

    // 1. 实时更新过渡新图层的斜向裁切多边形（画面与专属光效同步显影）
    dom.cardNextLayer.style.clipPath = geom.clipPath;

    // 2. 清空像素粒子画布
    dom.pixelSweepCtx.clearRect(0, 0, W, H);

    const x1 = geom.p1.u * W;
    const y1 = geom.p1.v * H;
    const x2 = geom.p2.u * W;
    const y2 = geom.p2.v * H;
    const segLen = Math.hypot(x2 - x1, y2 - y1);

    // 3. 当斜线仍在扫过卡面时，绘制高能像素光缝并持续发射尾迹方块粒子
    if (rawProgress < 1 && segLen > 2) {
      const stepPx = 4.6;
      const steps = Math.max(4, Math.ceil(segLen / stepPx));

      for (let i = 0; i <= steps; i++) {
        const frac = i / steps;
        const bx = x1 + (x2 - x1) * frac;
        const by = y1 + (y2 - y1) * frac;

        // 核心亮白/香槟金像素点
        const coreSize = Math.random() > 0.45 ? 4 : 3;
        const jitter = (Math.random() - 0.5) * 4.8;
        const px = Math.round(bx + geom.trailDir.x * jitter - coreSize * 0.5);
        const py = Math.round(by + geom.trailDir.y * jitter - coreSize * 0.5);

        dom.pixelSweepCtx.fillStyle = Math.random() > 0.42 ? "#ffffff" : pal[0];
        dom.pixelSweepCtx.globalAlpha = 0.78 + Math.random() * 0.22;
        dom.pixelSweepCtx.fillRect(px, py, coreSize, coreSize);

        // 次级主题彩光像素块
        if (Math.random() > 0.40) {
          const subSize = 2 + Math.floor(Math.random() * 5);
          const off = 2 + Math.random() * 11;
          const sx = Math.round(bx + geom.trailDir.x * off + (Math.random() - 0.5) * 7);
          const sy = Math.round(by + geom.trailDir.y * off + (Math.random() - 0.5) * 7);
          dom.pixelSweepCtx.fillStyle = pal[Math.floor(Math.random() * pal.length)];
          dom.pixelSweepCtx.globalAlpha = 0.65 + Math.random() * 0.32;
          dom.pixelSweepCtx.fillRect(sx, sy, subSize, subSize);
        }
      }

      // 每帧沿斜线发射舒缓飘散的尾迹像素火花
      const spawnCount = Math.min(22, Math.max(5, Math.round(segLen / 19)));
      for (let k = 0; k < spawnCount; k++) {
        const frac = Math.random();
        const bx = x1 + (x2 - x1) * frac;
        const by = y1 + (y2 - y1) * frac;

        const speed = 22 + Math.random() * 76;
        const spread = (Math.random() - 0.5) * 0.95;
        const vx = (geom.trailDir.x + spread * 0.6) * speed;
        const vy = (geom.trailDir.y - spread * 0.6) * speed;

        sweepAnim.particles.push({
          x: bx + (Math.random() - 0.5) * 5,
          y: by + (Math.random() - 0.5) * 5,
          vx,
          vy,
          size: 2 + Math.floor(Math.random() * 6), // 2px ~ 7px 清晰方块
          color: pal[Math.floor(Math.random() * pal.length)],
          life: 0,
          maxLife: 0.28 + Math.random() * 0.42,
          flickerPhase: Math.random() * Math.PI * 2,
        });
      }
    }

    // 4. 更新并绘制所有散射尾迹像素粒子
    const alive: SweepParticle[] = [];
    for (let i = 0; i < sweepAnim.particles.length; i++) {
      const p = sweepAnim.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) continue;

      const ratio = 1 - p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.945;
      p.vy *= 0.945;

      const flicker = 0.65 + 0.35 * Math.sin(p.life * 28 + p.flickerPhase);
      const alpha = Math.max(0, ratio * flicker);
      const curSize = Math.max(1, Math.round(p.size * (0.45 + 0.55 * ratio)));

      dom.pixelSweepCtx.fillStyle = p.color;
      dom.pixelSweepCtx.globalAlpha = alpha;
      dom.pixelSweepCtx.fillRect(
        Math.round(p.x - curSize * 0.5),
        Math.round(p.y - curSize * 0.5),
        curSize,
        curSize
      );

      alive.push(p);
    }
    sweepAnim.particles = alive;
    dom.pixelSweepCtx.globalAlpha = 1;

    // 5. 扫描结束且所有尾迹粒子消散完毕 -> 原子提交底层图片/遮罩/光效模式/强度/卡边/极光色阶，再无痕撤掉过渡层
    if (rawProgress >= 1 && (alive.length === 0 || elapsed >= sweepAnim.duration + sweepAnim.tailDuration)) {
      const finalSrc = sweepAnim.pendingSrc;
      const finalAnalysis = sweepAnim.pendingAnalysis;
      const finalMode = sweepAnim.pendingMode;
      const finalIntensity = sweepAnim.pendingIntensity;
      const finalEdge = sweepAnim.pendingEdge;
      const token = ++sweepAnim.commitToken;

      sweepAnim.active = false;
      sweepAnim.rafId = null;
      sweepAnim.particles = [];
      sweepAnim.pendingSrc = null;
      sweepAnim.pendingAnalysis = null;
      sweepAnim.pendingMode = null;
      sweepAnim.pendingIntensity = null;
      sweepAnim.pendingEdge = null;
      dom.pixelSweepCanvas.style.display = "none";
      dom.pixelSweepCtx.clearRect(0, 0, dom.pixelSweepCanvas.width, dom.pixelSweepCanvas.height);

      commitPendingBaseVisuals(dom, finalSrc, finalAnalysis, finalMode, finalIntensity, finalEdge);

      const finishHide = () => {
        if (sweepAnim.commitToken !== token) return;
        dom.cardNextLayer.style.display = "none";
        dom.cardNextLayer.style.clipPath = "";
        clearNextLayerVisuals(dom);
      };

      const hideAfterPaint = () => {
        // 等待两个动画帧确保底层已把新图、遮罩、模式与强度完整提交到合成层，杜绝收尾 1 帧闪动
        requestAnimationFrame(() => requestAnimationFrame(finishHide));
      };

      if (typeof dom.cardImage.decode === "function") {
        dom.cardImage.decode().then(hideAfterPaint).catch(hideAfterPaint);
      } else {
        hideAfterPaint();
      }
      return;
    }

    sweepAnim.rafId = requestAnimationFrame(tickSweep);
  }

  sweepAnim.rafId = requestAnimationFrame(tickSweep);
}
