import { springs, state } from "../state";
import type { CardRecord, DomRefs, EdgeFinish, HoloMode } from "../types";
import { getBackGoldMaskImage, getCachedMaskImages, hslToRgb } from "./artwork";
import { getActiveCard } from "./deck";
import { getHoloTextureCanvases } from "./prismTextures";

export type VideoPreset = "sway" | "flip";

export interface VideoExportResult {
  filename: string;
  ext: "mp4" | "webm";
  cancelled: boolean;
}

const MODE_NAMES: Record<HoloMode, string> = {
  cosmos: "宇宙星斑",
  prism: "碎钻棱镜",
  aurora: "主题极光",
  gold: "鎏金微雕",
  stardust: "细闪星沙",
  laser: "虹彩光栅",
};

const EDGE_NAMES: Record<EdgeFinish, string> = {
  gold: "香槟鎏金",
  silver: "冰川铂银",
  rosegold: "玫瑰鎏金",
  holo: "幻彩镭射",
  obsidian: "黑曜暗金",
};

const SPARKLE_ANCHORS = [
  { u: 0.16, v: 0.15, size: 24, kind: "gold" as const },
  { u: 0.84, v: 0.18, size: 28, kind: "accent1" as const },
  { u: 0.24, v: 0.36, size: 20, kind: "white" as const },
  { u: 0.78, v: 0.42, size: 26, kind: "gold" as const },
  { u: 0.15, v: 0.64, size: 22, kind: "accent2" as const },
  { u: 0.85, v: 0.68, size: 24, kind: "gold" as const },
  { u: 0.30, v: 0.82, size: 21, kind: "accent1" as const },
  { u: 0.72, v: 0.85, size: 26, kind: "accent2" as const },
  { u: 0.50, v: 0.11, size: 22, kind: "gold" as const },
];

interface EdgePalette {
  stops: string[];
  rim: string[];
}

const EDGE_PALETTES: Record<EdgeFinish, EdgePalette> = {
  gold: {
    stops: ["#76551e", "#e8c674", "#9e772f", "#ffe9a8", "#846023", "#d8b058"],
    rim: ["rgba(255,246,205,0.95)", "rgba(218,174,88,0.45)", "rgba(120,180,255,0.42)", "rgba(255,236,170,0.92)"],
  },
  silver: {
    stops: ["#52627a", "#e2eeff", "#889bb8", "#ffffff", "#63748f", "#cad9ee"],
    rim: ["rgba(255,255,255,0.96)", "rgba(164,194,235,0.46)", "rgba(130,214,255,0.48)", "rgba(240,248,255,0.92)"],
  },
  rosegold: {
    stops: ["#783d46", "#f3b8ae", "#b16a6c", "#ffe3dc", "#874950", "#e7a49c"],
    rim: ["rgba(255,236,230,0.95)", "rgba(226,146,138,0.46)", "rgba(255,196,178,0.56)", "rgba(255,224,216,0.92)"],
  },
  holo: {
    stops: ["#ff6ec7", "#ffe37a", "#58f4ce", "#6eb0ff", "#c678ff", "#ff7cc2"],
    rim: ["rgba(255,118,198,0.94)", "rgba(255,232,128,0.88)", "rgba(82,248,206,0.88)", "rgba(104,180,255,0.92)"],
  },
  obsidian: {
    stops: ["#111520", "#353028", "#b68e42", "#1e2332", "#7f6027", "#151926"],
    rim: ["rgba(235,198,116,0.85)", "rgba(38,44,62,0.7)", "rgba(62,72,96,0.6)", "rgba(218,176,88,0.78)"],
  },
};

interface FramePose {
  rxDeg: number;
  ryDeg: number;
  rzDeg: number;
  flipYDeg: number;
  px: number;
  py: number;
  floatY: number;
  timeSec: number;
  revealSweepProgress: number; // -1 when inactive, 0..1 during golden reveal sweep
}

interface ExportDust {
  u: number;
  v: number;
  r: number;
  phase: number;
  speed: number;
  isGold: boolean;
}

let activeCancelFn: (() => void) | null = null;

export function isExportBusy(): boolean {
  return activeCancelFn !== null;
}

export function cancelActiveExport(): void {
  activeCancelFn?.();
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").trim();
  return cleaned.slice(0, 32) || "tarot-card";
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): void {
  if (!srcW || !srcH) return;
  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcAspect > dstAspect) {
    sw = srcH * dstAspect;
    sx = (srcW - sw) * 0.5;
  } else {
    sh = srcW / dstAspect;
    sy = (srcH - sh) * 0.5;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dstW, dstH);
}

function createAngledGradient(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  angleDeg: number,
  shiftX = 0,
  shiftY = 0
): CanvasGradient {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const cx = w * 0.5 + shiftX;
  const cy = h * 0.5 + shiftY;
  const len = Math.hypot(w, h) * 0.55;
  return ctx.createLinearGradient(
    cx - Math.cos(rad) * len,
    cy - Math.sin(rad) * len,
    cx + Math.cos(rad) * len,
    cy + Math.sin(rad) * len
  );
}

function createSeededDust(count: number): ExportDust[] {
  let seed = 91373;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const list: ExportDust[] = [];
  for (let i = 0; i < count; i++) {
    list.push({
      u: rand(),
      v: rand(),
      r: 1.0 + rand() * 2.4,
      phase: rand() * Math.PI * 2,
      speed: 1.2 + rand() * 2.2,
      isGold: rand() > 0.45,
    });
  }
  return list;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

interface WebGL3DProjector {
  canvas: HTMLCanvasElement;
  renderCard: (
    edgeCanvas: HTMLCanvasElement,
    faceCanvas: HTMLCanvasElement,
    faceW: number,
    faceH: number,
    thicknessStep: number,
    rx: number,
    ry: number,
    rz: number,
    cx: number,
    cy: number,
    focal: number
  ) => void;
  dispose: () => void;
}

function createWebGL3DProjector(outW: number, outH: number): WebGL3DProjector | null {
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
  });
  if (!gl) return null;

  const vsSrc = `
    attribute vec2 aPos;
    attribute vec2 aUv;
    uniform vec3 uRot;
    uniform float uZOffset;
    uniform vec2 uCenter;
    uniform vec2 uViewport;
    uniform float uFocal;
    varying vec2 vUv;
    void main() {
      vec3 p = vec3(aPos.x, aPos.y, uZOffset);
      float cz = cos(uRot.z), sz = sin(uRot.z);
      p = vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
      float cyr = cos(uRot.y), syr = sin(uRot.y);
      p = vec3(p.x * cyr + p.z * syr, p.y, -p.x * syr + p.z * cyr);
      float cxr = cos(uRot.x), sxr = sin(uRot.x);
      p = vec3(p.x, p.y * cxr - p.z * sxr, p.y * sxr + p.z * cxr);
      float w = max(0.1, 1.0 - p.z / uFocal);
      float ndcX = ((uCenter.x + p.x / w) / uViewport.x) * 2.0 - 1.0;
      float ndcY = 1.0 - ((uCenter.y + p.y / w) / uViewport.y) * 2.0;
      gl_Position = vec4(ndcX * w, ndcY * w, 0.0, w);
      vUv = aUv;
    }
  `;

  const fsSrc = `
    precision highp float;
    uniform sampler2D uTex;
    varying vec2 vUv;
    void main() {
      gl_FragColor = texture2D(uTex, vUv);
    }
  `;

  const compile = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;

  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }

  gl.useProgram(prog);
  gl.viewport(0, 0, outW, outH);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);

  const posBuf = gl.createBuffer();
  const uvBuf = gl.createBuffer();
  const aPos = gl.getAttribLocation(prog, "aPos");
  const aUv = gl.getAttribLocation(prog, "aUv");
  const uRot = gl.getUniformLocation(prog, "uRot");
  const uZOffset = gl.getUniformLocation(prog, "uZOffset");
  const uCenter = gl.getUniformLocation(prog, "uCenter");
  const uViewport = gl.getUniformLocation(prog, "uViewport");
  const uFocal = gl.getUniformLocation(prog, "uFocal");
  const uTex = gl.getUniformLocation(prog, "uTex");

  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);

  const makeTex = (): WebGLTexture | null => {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  };

  const edgeTex = makeTex();
  const faceTex = makeTex();
  if (!posBuf || !uvBuf || !edgeTex || !faceTex) return null;

  let uploadedFaceW = 0;
  let uploadedFaceH = 0;

  function renderCard(
    edgeCanvas: HTMLCanvasElement,
    faceCanvas: HTMLCanvasElement,
    faceW: number,
    faceH: number,
    thicknessStep: number,
    rx: number,
    ry: number,
    rz: number,
    cx: number,
    cy: number,
    focal: number
  ): void {
    if (!gl) return;
    if (uploadedFaceW !== faceW || uploadedFaceH !== faceH) {
      uploadedFaceW = faceW;
      uploadedFaceH = faceH;
      const hw = faceW * 0.5;
      const hh = faceH * 0.5;
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-hw, -hh, hw, -hh, -hw, hh, hw, hh]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.uniform3f(uRot, rx, ry, rz);
    gl.uniform2f(uCenter, cx, cy);
    gl.uniform2f(uViewport, outW, outH);
    gl.uniform1f(uFocal, focal);
    gl.uniform1i(uTex, 0);
    gl.activeTexture(gl.TEXTURE0);

    // 1. 绘制 6 层实体金属卡边厚度切片（严格硬件透视插值，四边零锯齿）
    gl.bindTexture(gl.TEXTURE_2D, edgeTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, edgeCanvas);
    for (let k = 6; k >= 1; k--) {
      gl.uniform1f(uZOffset, -k * thicknessStep);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 2. 绘制主卡面
    gl.bindTexture(gl.TEXTURE_2D, faceTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, faceCanvas);
    gl.uniform1f(uZOffset, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function dispose(): void {
    if (!gl) return;
    gl.deleteTexture(edgeTex);
    gl.deleteTexture(faceTex);
    gl.deleteBuffer(posBuf);
    gl.deleteBuffer(uvBuf);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  return { canvas, renderCard, dispose };
}

interface StudioRenderContext {
  outCanvas: HTMLCanvasElement;
  outCtx: CanvasRenderingContext2D;
  faceCanvas: HTMLCanvasElement;
  faceCtx: CanvasRenderingContext2D;
  foilCanvas: HTMLCanvasElement;
  foilCtx: CanvasRenderingContext2D;
  goldCanvas: HTMLCanvasElement;
  goldCtx: CanvasRenderingContext2D;
  edgeCanvas: HTMLCanvasElement;
  edgeCtx: CanvasRenderingContext2D;
  webgl: WebGL3DProjector | null;
  dust: ExportDust[];
  card: CardRecord;
  frontImg: HTMLImageElement;
  backImg: HTMLImageElement;
  holoMaskImg: HTMLImageElement | null;
  goldMaskImg: HTMLImageElement | null;
  backGoldMaskImg: HTMLImageElement | null;
  faceW: number;
  faceH: number;
  cardRadius: number;
  showFooter: boolean;
}

function createStudioRenderer(
  dom: DomRefs,
  card: CardRecord,
  outW: number,
  outH: number,
  showFooter: boolean
): StudioRenderContext {
  const aspect = Math.max(0.55, Math.min(1.2, state.cardAspect || 2 / 3));
  const maxCardH = Math.round(outH * (showFooter ? 0.67 : 0.72));
  const maxCardW = Math.round(outW * 0.66);
  let faceH = maxCardH;
  let faceW = Math.round(faceH * aspect);
  if (faceW > maxCardW) {
    faceW = maxCardW;
    faceH = Math.round(faceW / aspect);
  }
  const cardRadius = Math.round(faceW * 0.055);

  const makeCanvas = (w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Unable to create offscreen 2D canvas");
    return { c, ctx };
  };

  const out = makeCanvas(outW, outH);
  const face = makeCanvas(faceW, faceH);
  const foil = makeCanvas(faceW, faceH);
  const gold = makeCanvas(faceW, faceH);
  const edge = makeCanvas(faceW, faceH);

  const masks = getCachedMaskImages(card.id);

  return {
    outCanvas: out.c,
    outCtx: out.ctx,
    faceCanvas: face.c,
    faceCtx: face.ctx,
    foilCanvas: foil.c,
    foilCtx: foil.ctx,
    goldCanvas: gold.c,
    goldCtx: gold.ctx,
    edgeCanvas: edge.c,
    edgeCtx: edge.ctx,
    webgl: createWebGL3DProjector(outW, outH),
    dust: createSeededDust(52),
    card,
    frontImg: dom.cardImage,
    backImg: dom.cardBackImage,
    holoMaskImg: masks.holoMaskImg,
    goldMaskImg: masks.goldMaskImg,
    backGoldMaskImg: getBackGoldMaskImage(),
    faceW,
    faceH,
    cardRadius,
    showFooter,
  };
}

function renderHoloFoilLayer(
  rc: StudioRenderContext,
  px: number,
  py: number,
  angleDeg: number
): number {
  const { foilCtx: ctx, faceW: w, faceH: h } = rc;
  const mode = state.holoMode;
  const textures = getHoloTextureCanvases();

  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;

  const mx = px * w;
  const my = py * h;
  const shiftX = (px - 0.5) * w * 0.55;
  const shiftY = (py - 0.5) * h * 0.55;

  let baseOpacity = 0.58;

  if (mode === "cosmos") {
    baseOpacity = 0.58;
    const grad = createAngledGradient(ctx, w, h, angleDeg, shiftX, shiftY);
    grad.addColorStop(0.0, "rgba(255, 70, 172, 0.58)");
    grad.addColorStop(0.2, "rgba(255, 214, 72, 0.58)");
    grad.addColorStop(0.4, "rgba(58, 245, 192, 0.62)");
    grad.addColorStop(0.6, "rgba(78, 162, 255, 0.66)");
    grad.addColorStop(0.8, "rgba(186, 98, 255, 0.62)");
    grad.addColorStop(1.0, "rgba(255, 82, 154, 0.58)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 前景双层视差星斑
    const spots = [
      { x: 0.24 + (px - 0.5) * 0.34, y: 0.26 + (py - 0.5) * 0.34, r: 0.14, c: "rgba(190,235,255,0.65)" },
      { x: 0.75 - (px - 0.5) * 0.30, y: 0.24 + (py - 0.5) * 0.28, r: 0.13, c: "rgba(255,236,185,0.72)" },
      { x: 0.66 + (px - 0.5) * 0.28, y: 0.70 - (py - 0.5) * 0.31, r: 0.15, c: "rgba(215,175,255,0.66)" },
      { x: 0.28 - (px - 0.5) * 0.32, y: 0.74 - (py - 0.5) * 0.28, r: 0.14, c: "rgba(145,230,255,0.68)" },
      { x: 0.82 + (px - 0.5) * 0.14, y: 0.52 + (py - 0.5) * 0.14, r: 0.22, c: "rgba(255,216,162,0.42)" },
    ];
    ctx.globalCompositeOperation = "screen";
    for (const sp of spots) {
      const rg = ctx.createRadialGradient(sp.x * w, sp.y * h, 0, sp.x * w, sp.y * h, sp.r * w);
      rg.addColorStop(0, "rgba(255,255,255,0.88)");
      rg.addColorStop(0.35, sp.c);
      rg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }
  } else if (mode === "prism") {
    baseOpacity = 0.84;
    const rad = ctx.createRadialGradient(mx, my, 0, mx, my, Math.max(w, h) * 0.85);
    rad.addColorStop(0, "rgba(255,255,255,0.96)");
    rad.addColorStop(0.34, "rgba(215,232,255,0.52)");
    rad.addColorStop(0.78, "rgba(118,142,196,0.22)");
    rad.addColorStop(1, "rgba(70,88,130,0.14)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "screen";
    const grad = createAngledGradient(ctx, w, h, angleDeg, -shiftX, shiftY);
    grad.addColorStop(0.0, "rgba(120, 228, 255, 0.78)");
    grad.addColorStop(0.22, "rgba(255, 248, 224, 0.92)");
    grad.addColorStop(0.44, "rgba(255, 165, 225, 0.74)");
    grad.addColorStop(0.66, "rgba(145, 200, 255, 0.84)");
    grad.addColorStop(0.84, "rgba(255, 232, 165, 0.88)");
    grad.addColorStop(1.0, "rgba(130, 240, 235, 0.78)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "multiply";
    if (textures.prismShards) {
      ctx.drawImage(textures.prismShards, 0, 0, w, h);
    }
    if (textures.prismFlare) {
      const fw = w * 1.75;
      const fh = h * 1.75;
      ctx.drawImage(textures.prismFlare, -(fw - w) * px, -(fh - h) * py, fw, fh);
    }
  } else if (mode === "aurora") {
    baseOpacity = 0.58;
    const h0 = state.themePalette.h;
    const sat = Math.max(58, Math.min(94, state.themePalette.s + 12));
    const c1 = `hsla(${h0}, ${sat}%, 65%, 0.76)`;
    const c2 = `hsla(${(h0 + 26) % 360}, ${Math.max(52, sat - 6)}%, 68%, 0.68)`;
    const c3 = `hsla(${(h0 + 336) % 360}, ${Math.max(52, sat - 8)}%, 61%, 0.64)`;
    const pearl = `hsla(${(h0 + 10) % 360}, 45%, 92%, 0.82)`;

    const g1 = createAngledGradient(ctx, w, h, angleDeg, shiftX, shiftY);
    g1.addColorStop(0.05, "rgba(0,0,0,0)");
    g1.addColorStop(0.22, c3);
    g1.addColorStop(0.38, c1);
    g1.addColorStop(0.50, pearl);
    g1.addColorStop(0.64, c2);
    g1.addColorStop(0.80, c1);
    g1.addColorStop(0.95, "rgba(0,0,0,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "screen";
    const g2 = createAngledGradient(ctx, w, h, angleDeg - 54, -shiftX, shiftY);
    g2.addColorStop(0.12, "rgba(0,0,0,0)");
    g2.addColorStop(0.34, c2);
    g2.addColorStop(0.50, "rgba(255,248,232,0.46)");
    g2.addColorStop(0.68, c3);
    g2.addColorStop(0.88, "rgba(0,0,0,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    const rg = ctx.createRadialGradient(mx, my, 0, mx, my, w * 0.72);
    rg.addColorStop(0, pearl);
    rg.addColorStop(0.3, c1);
    rg.addColorStop(0.7, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  } else if (mode === "gold") {
    baseOpacity = 0.56;
    const grad = createAngledGradient(ctx, w, h, angleDeg, shiftX, shiftY);
    grad.addColorStop(0.0, "rgba(160, 108, 25, 0.22)");
    grad.addColorStop(0.28, "rgba(255, 224, 130, 0.85)");
    grad.addColorStop(0.44, "rgba(255, 250, 215, 0.92)");
    grad.addColorStop(0.58, "rgba(218, 162, 58, 0.65)");
    grad.addColorStop(0.75, "rgba(110, 180, 255, 0.32)");
    grad.addColorStop(1.0, "rgba(255, 230, 145, 0.82)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (mode === "stardust") {
    baseOpacity = 0.86;
    const rad = ctx.createRadialGradient(mx, my, 0, mx, my, Math.max(w, h) * 0.85);
    rad.addColorStop(0, "rgba(255,252,238,0.92)");
    rad.addColorStop(0.34, "rgba(195,222,255,0.44)");
    rad.addColorStop(0.76, "rgba(68,84,128,0.14)");
    rad.addColorStop(1, "rgba(26,34,58,0.08)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "screen";
    const grad = createAngledGradient(ctx, w, h, angleDeg, -shiftX, shiftY);
    grad.addColorStop(0.0, "rgba(255, 232, 184, 0.58)");
    grad.addColorStop(0.26, "rgba(190, 235, 255, 0.66)");
    grad.addColorStop(0.48, "rgba(255, 255, 255, 0.86)");
    grad.addColorStop(0.72, "rgba(226, 186, 255, 0.64)");
    grad.addColorStop(1.0, "rgba(255, 224, 168, 0.60)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "multiply";
    if (textures.stardustGrain) {
      ctx.drawImage(textures.stardustGrain, 0, 0, w, h);
    }
    if (textures.stardustMask) {
      const mw = w * 1.85;
      const mh = h * 1.85;
      ctx.drawImage(textures.stardustMask, -(mw - w) * px, -(mh - h) * py, mw, mh);
    }
  } else {
    // laser
    baseOpacity = 0.64;
    const g1 = createAngledGradient(ctx, w, h, angleDeg, shiftX, shiftY);
    g1.addColorStop(0.06, "rgba(0,0,0,0)");
    g1.addColorStop(0.20, "rgba(255, 58, 164, 0.74)");
    g1.addColorStop(0.33, "rgba(255, 224, 72, 0.78)");
    g1.addColorStop(0.46, "rgba(54, 248, 198, 0.84)");
    g1.addColorStop(0.52, "rgba(255, 255, 255, 0.90)");
    g1.addColorStop(0.62, "rgba(74, 158, 255, 0.82)");
    g1.addColorStop(0.76, "rgba(192, 92, 255, 0.76)");
    g1.addColorStop(0.92, "rgba(0,0,0,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "screen";
    const g2 = createAngledGradient(ctx, w, h, angleDeg - 70, -shiftX, shiftY);
    g2.addColorStop(0.22, "rgba(0,0,0,0)");
    g2.addColorStop(0.40, "rgba(110, 232, 255, 0.36)");
    g2.addColorStop(0.50, "rgba(255, 255, 255, 0.72)");
    g2.addColorStop(0.60, "rgba(255, 118, 212, 0.38)");
    g2.addColorStop(0.78, "rgba(0,0,0,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);
  }

  // 分区护白遮罩裁切
  if (state.zonedCoating && rc.holoMaskImg && rc.holoMaskImg.complete && rc.holoMaskImg.naturalWidth > 0) {
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(rc.holoMaskImg, 0, 0, w, h);
  }

  ctx.globalCompositeOperation = "source-over";
  return baseOpacity;
}

function drawSparkleStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rotRad: number,
  color: string,
  glow: string,
  alpha: number
): void {
  if (alpha < 0.03) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotRad);
  ctx.globalAlpha = alpha;

  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.72);
  halo.addColorStop(0, glow);
  halo.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.72, 0, Math.PI * 2);
  ctx.fill();

  const rayH = ctx.createLinearGradient(-size * 0.5, 0, size * 0.5, 0);
  rayH.addColorStop(0, "rgba(255,255,255,0)");
  rayH.addColorStop(0.5, color);
  rayH.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = rayH;
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.52, size * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.075, size * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.09, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function renderCardFace(rc: StudioRenderContext, pose: FramePose, showingBack: boolean): void {
  const { faceCtx: ctx, faceW: w, faceH: h, cardRadius: r } = rc;
  const angle = 115 + (pose.px - 0.5) * 76 + (pose.py - 0.5) * 44;
  const intensity = state.intensity;
  const shiftX = (pose.px - 0.5) * w * 0.55;
  const shiftY = (pose.py - 0.5) * h * 0.55;

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  // 留出 2px 透明安全边距，配合 WebGL 双线性过滤让倾斜后的四条斜边获得亚像素抗锯齿
  drawRoundedRectPath(ctx, 2, 2, w - 4, h - 4, r);
  ctx.clip();

  if (!showingBack) {
    // 1. 正面原图
    ctx.fillStyle = "#0a1024";
    ctx.fillRect(0, 0, w, h);
    drawImageCover(ctx, rc.frontImg, rc.frontImg.naturalWidth, rc.frontImg.naturalHeight, w, h);

    // 2. 全息光学膜层
    const foilOpacity = renderHoloFoilLayer(rc, pose.px, pose.py, angle);
    ctx.save();
    ctx.globalCompositeOperation = "color-dodge";
    ctx.globalAlpha = Math.max(0, Math.min(1, foilOpacity * intensity));
    ctx.drawImage(rc.foilCanvas, 0, 0);
    ctx.restore();

    // 2B. 独立烫金高亮扫光层
    if (rc.goldMaskImg && rc.goldMaskImg.complete && rc.goldMaskImg.naturalWidth > 0) {
      const gCtx = rc.goldCtx;
      gCtx.clearRect(0, 0, w, h);
      gCtx.globalCompositeOperation = "source-over";
      const gGrad = createAngledGradient(gCtx, w, h, angle - 18, shiftX, shiftY);
      gGrad.addColorStop(0.14, "rgba(0,0,0,0)");
      gGrad.addColorStop(0.36, "rgba(255, 226, 138, 0.38)");
      gGrad.addColorStop(0.48, "rgba(255, 252, 224, 0.94)");
      gGrad.addColorStop(0.60, "rgba(232, 182, 74, 0.44)");
      gGrad.addColorStop(0.84, "rgba(0,0,0,0)");
      gCtx.fillStyle = gGrad;
      gCtx.fillRect(0, 0, w, h);
      gCtx.globalCompositeOperation = "destination-in";
      gCtx.drawImage(rc.goldMaskImg, 0, 0, w, h);
      gCtx.globalCompositeOperation = "source-over";

      ctx.save();
      ctx.globalCompositeOperation = "color-dodge";
      ctx.globalAlpha = (state.zonedCoating ? 0.72 : 0.18) * intensity;
      ctx.drawImage(rc.goldCanvas, 0, 0);
      ctx.restore();
    }

    // 3. 通透镜面高光反射
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = 0.85 * intensity;
    const glare = ctx.createRadialGradient(pose.px * w, pose.py * h, 0, pose.px * w, pose.py * h, Math.hypot(w, h) * 0.65);
    glare.addColorStop(0, "rgba(255,255,255,0.48)");
    glare.addColorStop(0.24, "rgba(255,250,232,0.22)");
    glare.addColorStop(0.48, "rgba(165,210,255,0.08)");
    glare.addColorStop(0.75, "rgba(0,0,0,0)");
    ctx.fillStyle = glare;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 4. 4 芒十字星闪
    const sweepCoord = pose.px * 0.78 + pose.py * 0.45;
    const accent1 = state.themePalette.accent1;
    const accent2 = state.themePalette.accent2;
    const glowRgb = hslToRgb(state.themePalette.h, Math.min(0.95, (state.themePalette.s + 16) / 100), 0.62);
    const themeGlow = `rgba(${glowRgb.r},${glowRgb.g},${glowRgb.b},0.72)`;
    const scaleFactor = w / 310;

    for (let i = 0; i < SPARKLE_ANCHORS.length; i++) {
      const sp = SPARKLE_ANCHORS[i];
      const dist = Math.abs(sp.u * 0.78 + sp.v * 0.45 - sweepCoord);
      const trigger = Math.exp(-(dist * dist) / 0.022);
      const breathe = 0.5 + 0.5 * Math.sin(pose.timeSec * 2.6 + i * 1.35);
      const op = Math.min(1, (0.12 + 0.2 * breathe + 0.86 * trigger) * intensity);
      const sc = 0.45 + 0.76 * trigger + 0.14 * breathe;
      const rot = ((pose.ryDeg * 1.2 + i * 15) * Math.PI) / 180;
      const color = sp.kind === "gold" ? "#fff4cf" : sp.kind === "white" ? "#ffffff" : sp.kind === "accent1" ? accent1 : accent2;
      const glow = sp.kind === "gold" ? "rgba(255, 228, 152, 0.85)" : themeGlow;
      drawSparkleStar(ctx, sp.u * w, sp.v * h, sp.size * scaleFactor * sc, rot, color, glow, op);
    }

    // 翻回正面金色仪式感扫光（仅在翻面短片揭示瞬间触发）
    if (pose.revealSweepProgress >= 0 && pose.revealSweepProgress <= 1) {
      const p = pose.revealSweepProgress;
      const sweepAlpha = Math.sin(p * Math.PI) * 0.9;
      const sx = (-0.5 + p * 2.0) * w;
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = sweepAlpha;
      const sg = ctx.createLinearGradient(sx - w * 0.32, 0, sx + w * 0.32, h * 0.45);
      sg.addColorStop(0, "rgba(255,240,195,0)");
      sg.addColorStop(0.5, "rgba(255,252,236,0.72)");
      sg.addColorStop(1, "rgba(255,224,140,0)");
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  } else {
    // 1. 典藏深蓝星盘牌背
    ctx.fillStyle = "#090f24";
    ctx.fillRect(0, 0, w, h);
    drawImageCover(ctx, rc.backImg, rc.backImg.naturalWidth, rc.backImg.naturalHeight, w, h);

    // 2. 牌背独立烫金扫光
    if (rc.backGoldMaskImg && rc.backGoldMaskImg.complete && rc.backGoldMaskImg.naturalWidth > 0) {
      const gCtx = rc.goldCtx;
      gCtx.clearRect(0, 0, w, h);
      gCtx.globalCompositeOperation = "source-over";
      const gGrad = createAngledGradient(gCtx, w, h, angle - 16, shiftX, shiftY);
      gGrad.addColorStop(0.10, "rgba(0,0,0,0)");
      gGrad.addColorStop(0.32, "rgba(222, 168, 66, 0.45)");
      gGrad.addColorStop(0.48, "rgba(255, 246, 206, 0.96)");
      gGrad.addColorStop(0.60, "rgba(255, 224, 134, 0.72)");
      gGrad.addColorStop(0.84, "rgba(0,0,0,0)");
      gCtx.fillStyle = gGrad;
      gCtx.fillRect(0, 0, w, h);

      gCtx.globalCompositeOperation = "screen";
      const spot = gCtx.createRadialGradient(pose.px * w, pose.py * h, 0, pose.px * w, pose.py * h, w * 0.68);
      spot.addColorStop(0, "rgba(255,250,220,0.90)");
      spot.addColorStop(0.35, "rgba(240,194,96,0.38)");
      spot.addColorStop(1, "rgba(0,0,0,0)");
      gCtx.fillStyle = spot;
      gCtx.fillRect(0, 0, w, h);

      gCtx.globalCompositeOperation = "destination-in";
      drawImageCover(gCtx, rc.backGoldMaskImg, rc.backGoldMaskImg.naturalWidth, rc.backGoldMaskImg.naturalHeight, w, h);
      gCtx.globalCompositeOperation = "source-over";

      ctx.save();
      ctx.globalCompositeOperation = "color-dodge";
      ctx.globalAlpha = 0.92 * intensity;
      ctx.drawImage(rc.goldCanvas, 0, 0);
      ctx.restore();
    }

    // 3. 牌背丝绒柔光
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = 0.7 * intensity;
    const bGlare = ctx.createRadialGradient(pose.px * w, pose.py * h, 0, pose.px * w, pose.py * h, Math.hypot(w, h) * 0.6);
    bGlare.addColorStop(0, "rgba(255,250,232,0.28)");
    bGlare.addColorStop(0.55, "rgba(165,205,255,0.06)");
    bGlare.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = bGlare;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 5. 金属倒角亮边
  const edgePal = EDGE_PALETTES[state.edgeFinish];
  const rimGrad = createAngledGradient(ctx, w, h, angle);
  edgePal.rim.forEach((col, idx) => {
    rimGrad.addColorStop(idx / Math.max(1, edgePal.rim.length - 1), col);
  });
  ctx.save();
  ctx.globalAlpha = 0.68 + 0.32 * intensity;
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = Math.max(3, Math.round(w * 0.0085));
  drawRoundedRectPath(ctx, 3.5, 3.5, w - 7, h - 7, r - 1);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function renderMetallicEdgeCanvas(rc: StudioRenderContext, angleDeg: number): void {
  const { edgeCtx: ctx, faceW: w, faceH: h, cardRadius: r } = rc;
  const pal = EDGE_PALETTES[state.edgeFinish];
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  // 留出 2px 透明安全边距，配合 WebGL 双线性过滤让倾斜后的四条斜边获得亚像素抗锯齿
  drawRoundedRectPath(ctx, 2, 2, w - 4, h - 4, r);
  ctx.clip();
  const grad = createAngledGradient(ctx, w, h, state.edgeFinish === "holo" ? angleDeg : 135);
  pal.stops.forEach((c, idx) => {
    grad.addColorStop(idx / Math.max(1, pal.stops.length - 1), c);
  });
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function project3DPoint(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  cx: number,
  cy: number,
  focal: number
): { x: number; y: number } {
  // Rz -> Ry -> Rx
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const x1 = x * cz - y * sz;
  const y1 = x * sz + y * cz;
  const z1 = z;

  const cyr = Math.cos(ry);
  const syr = Math.sin(ry);
  const x2 = x1 * cyr + z1 * syr;
  const y2 = y1;
  const z2 = -x1 * syr + z1 * cyr;

  const cxr = Math.cos(rx);
  const sxr = Math.sin(rx);
  const x3 = x2;
  const y3 = y2 * cxr - z2 * sxr;
  const z3 = y2 * sxr + z2 * cxr;

  const pScale = focal / Math.max(260, focal - z3);
  return {
    x: cx + x3 * pScale,
    y: cy + y3 * pScale,
  };
}

function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  u2: number,
  v2: number
): void {
  const denom = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
  if (Math.abs(denom) < 1e-6) return;

  const a = ((p1.x - p0.x) * (v2 - v0) - (p2.x - p0.x) * (v1 - v0)) / denom;
  const b = ((p1.y - p0.y) * (v2 - v0) - (p2.y - p0.y) * (v1 - v0)) / denom;
  const c = ((u1 - u0) * (p2.x - p0.x) - (u2 - u0) * (p1.x - p0.x)) / denom;
  const d = ((u1 - u0) * (p2.y - p0.y) - (u2 - u0) * (p1.y - p0.y)) / denom;
  const e = p0.x - a * u0 - c * v0;
  const f = p0.y - b * u0 - d * v0;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.closePath();
  ctx.clip();
  ctx.setTransform(a, b, c, d, e, f);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

// 仅在浏览器不支持 WebGL 时的 2D 双三角网格透视回退（上下边严格贴合真实梯形，无锯齿）
function drawPerspectivePlaneFallback2D(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  srcW: number,
  srcH: number,
  zOffset: number,
  rx: number,
  ry: number,
  rz: number,
  cx: number,
  cy: number,
  focal: number,
  grid = 10
): void {
  const hw = srcW * 0.5;
  const hh = srcH * 0.5;

  for (let gy = 0; gy < grid; gy++) {
    const v0 = (gy / grid) * srcH;
    const v1 = ((gy + 1) / grid) * srcH;
    const ny0 = -hh + (gy / grid) * srcH;
    const ny1 = -hh + ((gy + 1) / grid) * srcH;

    for (let gx = 0; gx < grid; gx++) {
      const u0 = (gx / grid) * srcW;
      const u1 = ((gx + 1) / grid) * srcW;
      const nx0 = -hw + (gx / grid) * srcW;
      const nx1 = -hw + ((gx + 1) / grid) * srcW;

      const tl = project3DPoint(nx0, ny0, zOffset, rx, ry, rz, cx, cy, focal);
      const tr = project3DPoint(nx1, ny0, zOffset, rx, ry, rz, cx, cy, focal);
      const bl = project3DPoint(nx0, ny1, zOffset, rx, ry, rz, cx, cy, focal);
      const br = project3DPoint(nx1, ny1, zOffset, rx, ry, rz, cx, cy, focal);

      drawTexturedTriangle(ctx, source, tl, tr, br, u0, v0, u1, v0, u1, v1);
      drawTexturedTriangle(ctx, source, tl, br, bl, u0, v0, u1, v1, u0, v1);
    }
  }
}

function renderStudioFrame(rc: StudioRenderContext, pose: FramePose): void {
  const { outCtx: ctx, outCanvas, faceW, faceH } = rc;
  const W = outCanvas.width;
  const H = outCanvas.height;
  const hc = state.haloCurrent;

  // 1. 深色摄影棚背景
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#03050c";
  ctx.fillRect(0, 0, W, H);

  const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.44, 0, W * 0.5, H * 0.44, Math.max(W, H) * 0.68);
  bgGrad.addColorStop(0, `rgba(${Math.round(hc.r)}, ${Math.round(hc.g)}, ${Math.round(hc.b)}, 0.28)`);
  bgGrad.addColorStop(0.48, "rgba(9, 14, 30, 0.80)");
  bgGrad.addColorStop(1, "#03050c");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // 2. 氛围光晕（若为极光舞台，叠加柔和极光丝带）
  const haloBreath = 0.94 + 0.08 * Math.sin(pose.timeSec * 1.1);
  const haloR = W * 0.52 * haloBreath;
  const halo = ctx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.45, haloR);
  halo.addColorStop(0, `rgba(${Math.round(hc.r)}, ${Math.round(hc.g)}, ${Math.round(hc.b)}, 0.36)`);
  halo.addColorStop(0.44, `rgba(${Math.round(hc.ar)}, ${Math.round(hc.ag)}, ${Math.round(hc.ab)}, 0.14)`);
  halo.addColorStop(1, "rgba(4, 7, 16, 0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, W, H);

  if (state.stageTheme === "aurora") {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const ribbons = [
      { cx: W * (0.46 + Math.sin(pose.timeSec * 0.6) * 0.08), cy: H * 0.20, rx: W * 0.58, ry: H * 0.24, c: [hc.r, hc.g, hc.b], a: 0.34 },
      { cx: W * (0.56 - Math.cos(pose.timeSec * 0.5) * 0.08), cy: H * 0.32, rx: W * 0.52, ry: H * 0.22, c: [hc.ar, hc.ag, hc.ab], a: 0.26 },
      { cx: W * (0.42 + Math.sin(pose.timeSec * 0.8 + 1.5) * 0.07), cy: H * 0.15, rx: W * 0.46, ry: H * 0.18, c: [86, 232, 210], a: 0.20 },
    ];
    for (const rb of ribbons) {
      ctx.save();
      ctx.translate(rb.cx, rb.cy);
      ctx.scale(1, rb.ry / rb.rx);
      const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rb.rx);
      rg.addColorStop(0, `rgba(${Math.round(rb.c[0])}, ${Math.round(rb.c[1])}, ${Math.round(rb.c[2])}, ${rb.a})`);
      rg.addColorStop(0.48, `rgba(${Math.round(rb.c[0])}, ${Math.round(rb.c[1])}, ${Math.round(rb.c[2])}, ${(rb.a * 0.35).toFixed(3)})`);
      rg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rb.rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // 3. 星尘粒子
  const tr = Math.min(255, Math.round(hc.r * 0.65 + 110));
  const tg = Math.min(255, Math.round(hc.g * 0.65 + 110));
  const tb = Math.min(255, Math.round(hc.b * 0.65 + 110));
  for (const p of rc.dust) {
    const px = ((p.u + Math.sin(pose.timeSec * 0.35 + p.phase) * 0.012 + 1) % 1) * W;
    const py = ((p.v - pose.timeSec * 0.025 + 10) % 1) * H;
    const alpha = 0.22 + 0.56 * (0.5 + 0.5 * Math.sin(pose.timeSec * p.speed + p.phase));
    ctx.beginPath();
    ctx.arc(px, py, p.r, 0, Math.PI * 2);
    ctx.fillStyle = p.isGold
      ? `rgba(255, 228, 152, ${alpha.toFixed(3)})`
      : `rgba(${tr}, ${tg}, ${tb}, ${alpha.toFixed(3)})`;
    ctx.fill();
  }

  // 4. 3D 卡片朝向判断与居中坐标
  const totalYDeg = pose.ryDeg + pose.flipYDeg;
  const totalYRad = (totalYDeg * Math.PI) / 180;
  const cosY = Math.cos(totalYRad);
  const showingBack = cosY < 0;
  const effectiveYRad = showingBack ? totalYRad - Math.PI : totalYRad;
  const rxRad = (pose.rxDeg * Math.PI) / 180;
  const rzRad = (pose.rzDeg * Math.PI) / 180;

  const flipArc = Math.sin((Math.max(0, Math.min(180, ((pose.flipYDeg % 360) + 360) % 360)) * Math.PI) / 180);
  const cx = W * 0.5;
  const cy = H * (rc.showFooter ? 0.455 : 0.49) + pose.floatY;
  const focal = W * 2.15;

  // 5. 动态高斯悬浮阴影
  const shX = cx - pose.ryDeg * 2.2;
  const shY = cy + 44 + pose.rxDeg * 1.8 + flipArc * 26;
  const shRx = faceW * (0.50 - flipArc * 0.14);
  const shRy = faceH * 0.48;
  ctx.save();
  ctx.translate(shX, shY);
  ctx.scale(1, shRy / Math.max(1, shRx));
  const shGrad = ctx.createRadialGradient(0, 0, shRx * 0.15, 0, 0, shRx * 1.15);
  shGrad.addColorStop(0, "rgba(0, 0, 0, 0.72)");
  shGrad.addColorStop(0.62, "rgba(3, 7, 20, 0.40)");
  shGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.arc(0, 0, shRx * 1.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 6. 合成卡面 + 实体金属厚度切片 + 透视 3D 投影
  const angle = 115 + (pose.px - 0.5) * 76 + (pose.py - 0.5) * 44;
  renderCardFace(rc, pose, showingBack);
  renderMetallicEdgeCanvas(rc, angle);

  // 厚度切片（6 层金属卡边）+ 主卡面：优先走 WebGL 硬件透视抗锯齿，边缘丝滑无阶梯锯齿
  const thicknessStep = Math.max(2.0, faceW * 0.0042);
  if (rc.webgl) {
    rc.webgl.renderCard(
      rc.edgeCanvas,
      rc.faceCanvas,
      faceW,
      faceH,
      thicknessStep,
      rxRad,
      effectiveYRad,
      rzRad,
      cx,
      cy,
      focal
    );
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(rc.webgl.canvas, 0, 0);
  } else {
    for (let k = 6; k >= 1; k--) {
      drawPerspectivePlaneFallback2D(ctx, rc.edgeCanvas, faceW, faceH, -k * thicknessStep, rxRad, effectiveYRad, rzRad, cx, cy, focal, 6);
    }
    drawPerspectivePlaneFallback2D(ctx, rc.faceCanvas, faceW, faceH, 1, rxRad, effectiveYRad, rzRad, cx, cy, focal, 10);
  }

  // 7. 静态海报典藏展签（仅海报导出绘制，视频保持纯净无字）
  if (rc.showFooter) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const titleY = H * 0.885;
    ctx.fillStyle = "rgba(247, 226, 168, 0.92)";
    ctx.font = `700 ${Math.round(W * 0.032)}px "Cinzel", "Microsoft YaHei", "PingFang SC", serif`;
    ctx.fillText(rc.card.name || "XVII · THE STAR", W * 0.5, titleY);

    ctx.fillStyle = "rgba(226, 232, 240, 0.52)";
    ctx.font = `700 ${Math.round(W * 0.019)}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    const craftLine = `${MODE_NAMES[state.holoMode]}  ·  ${EDGE_NAMES[state.edgeFinish]}`;
    ctx.fillText(craftLine, W * 0.5, titleY + Math.round(W * 0.042));
    ctx.restore();
  }
}

/**
 * 导出 1080×1440 高清典藏展卡 PNG 海报
 */
export async function exportShowcasePoster(dom: DomRefs): Promise<string> {
  const card = getActiveCard();
  if (!card) throw new Error("No active card");

  const rc = createStudioRenderer(dom, card, 1080, 1440, true);
  try {
    // 若当前几乎静止水平，给予一个最显质感的典藏英雄倾角；否则忠实还原当前把玩倾角
    const curTilt = Math.hypot(springs.rx.value, springs.ry.value);
    const useHeroPose = curTilt < 3.5;

    renderStudioFrame(rc, {
      rxDeg: useHeroPose ? 6.5 : springs.rx.value,
      ryDeg: useHeroPose ? 12.5 : springs.ry.value,
      rzDeg: useHeroPose ? -1.4 : springs.rz.value,
      flipYDeg: state.isFlipped ? 180 : 0,
      px: useHeroPose ? 0.68 : springs.px.value,
      py: useHeroPose ? 0.36 : springs.py.value,
      floatY: 0,
      timeSec: state.time,
      revealSweepProgress: -1,
    });

    const blob = await new Promise<Blob>((resolve, reject) => {
      rc.outCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG encode failed"))), "image/png");
    });

    const filename = `${sanitizeFilename(card.name)}-tarot-poster.png`;
    triggerBlobDownload(blob, filename);
    return filename;
  } finally {
    rc.webgl?.dispose();
  }
}

function pickSupportedVideoMime(): { mimeType: string; ext: "mp4" | "webm" } {
  const candidates: Array<{ mimeType: string; ext: "mp4" | "webm" }> = [
    { mimeType: "video/mp4;codecs=avc1.42E01E", ext: "mp4" },
    { mimeType: "video/mp4", ext: "mp4" },
    { mimeType: "video/webm;codecs=vp9", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8", ext: "webm" },
    { mimeType: "video/webm", ext: "webm" },
  ];
  if (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function") {
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        return c;
      }
    }
  }
  return { mimeType: "", ext: "webm" };
}

function computeVideoPose(preset: VideoPreset, u: number, elapsedSec: number): FramePose {
  if (preset === "sway") {
    // 4 秒无缝循环摇晃轨迹（首尾完全衔接）
    const theta = u * Math.PI * 2;
    const baseFlip = state.isFlipped ? 180 : 0;
    return {
      rxDeg: Math.cos(theta) * 11.5,
      ryDeg: Math.sin(theta) * 20.0,
      rzDeg: Math.sin(theta) * 2.2,
      flipYDeg: baseFlip,
      px: 0.5 + Math.sin(theta) * 0.42,
      py: 0.5 - Math.cos(theta) * 0.36,
      floatY: Math.sin(theta) * 14,
      timeSec: elapsedSec,
      revealSweepProgress: -1,
    };
  }

  // 5.2 秒正反翻面典藏短片：正面流光 -> 180° 翻面看星盘背 -> 背面烫金流光 -> 翻回正面金色扫光
  let flipYDeg = 0;
  let ryDeg = 0;
  let rxDeg = 0;
  let rzDeg = 0;
  let px = 0.5;
  let py = 0.5;
  let revealSweepProgress = -1;

  if (u < 0.27) {
    const k = u / 0.27;
    const th = k * Math.PI * 2;
    ryDeg = Math.sin(th) * 17;
    rxDeg = Math.sin(th * 0.5) * 9;
    rzDeg = Math.sin(th) * 1.8;
    px = 0.5 + Math.sin(th) * 0.4;
    py = 0.5 - Math.cos(th) * 0.3;
  } else if (u < 0.45) {
    const k = easeInOutCubic((u - 0.27) / 0.18);
    flipYDeg = k * 180;
    rxDeg = Math.sin(k * Math.PI) * 6;
    px = 0.5 + (k - 0.5) * 0.6;
    py = 0.48;
  } else if (u < 0.72) {
    const k = (u - 0.45) / 0.27;
    const th = k * Math.PI * 2;
    flipYDeg = 180;
    ryDeg = Math.sin(th) * 18;
    rxDeg = Math.sin(th * 0.5) * 9;
    rzDeg = -Math.sin(th) * 1.8;
    px = 0.5 + Math.sin(th) * 0.42;
    py = 0.5 - Math.cos(th) * 0.32;
  } else if (u < 0.90) {
    const k = easeInOutCubic((u - 0.72) / 0.18);
    flipYDeg = 180 + k * 180;
    rxDeg = Math.sin(k * Math.PI) * 6;
    px = 0.5 + (k - 0.5) * 0.6;
    py = 0.48;
  } else {
    const k = (u - 0.90) / 0.10;
    flipYDeg = 360;
    ryDeg = Math.sin(k * Math.PI) * 8;
    rxDeg = Math.sin(k * Math.PI) * 4;
    px = 0.5 + Math.sin(k * Math.PI) * 0.22;
    py = 0.46;
    revealSweepProgress = k;
  }

  return {
    rxDeg,
    ryDeg,
    rzDeg,
    flipYDeg,
    px,
    py,
    floatY: Math.sin(u * Math.PI * 2) * 12,
    timeSec: elapsedSec,
    revealSweepProgress,
  };
}

/**
 * 录制 900×1200 高清 3D 全息展示短片（自动优先 MP4，不支持时降级高码率 WebM）
 */
export async function exportShowcaseVideo(
  dom: DomRefs,
  preset: VideoPreset,
  onProgress: (percent: number) => void
): Promise<VideoExportResult> {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("MediaRecorder unsupported");
  }
  const card = getActiveCard();
  if (!card) throw new Error("No active card");

  const durationMs = preset === "sway" ? 4000 : 5200;
  const rc = createStudioRenderer(dom, card, 900, 1200, false);
  const { mimeType, ext } = pickSupportedVideoMime();

  const stream = rc.outCanvas.captureStream(45);
  const recorderOptions: MediaRecorderOptions = { videoBitsPerSecond: 8_000_000 };
  if (mimeType) recorderOptions.mimeType = mimeType;

  const recorder = new MediaRecorder(stream, recorderOptions);
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  let cancelled = false;
  let rafId: number | null = null;

  const stopPromise = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  activeCancelFn = () => {
    cancelled = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (recorder.state !== "inactive") {
      recorder.stop();
    }
  };

  try {
    // 先绘第 0 帧保证视频首帧非黑屏
    renderStudioFrame(rc, computeVideoPose(preset, 0, 0));
    recorder.start(100);
    onProgress(1);

    const startTs = performance.now();

    await new Promise<void>((resolve) => {
      function step(now: number): void {
        if (cancelled) {
          resolve();
          return;
        }
        const elapsed = now - startTs;
        const u = Math.min(1, elapsed / durationMs);
        renderStudioFrame(rc, computeVideoPose(preset, u, elapsed / 1000));
        onProgress(Math.min(99, Math.max(1, Math.round(u * 100))));

        if (u >= 1) {
          resolve();
          return;
        }
        rafId = requestAnimationFrame(step);
      }
      rafId = requestAnimationFrame(step);
    });

    if (recorder.state !== "inactive") {
      recorder.stop();
    }
    await stopPromise;

    stream.getTracks().forEach((track) => track.stop());

    if (cancelled) {
      return { filename: "", ext, cancelled: true };
    }

    onProgress(100);
    const outBlob = new Blob(chunks, { type: mimeType || `video/${ext}` });
    const suffix = preset === "sway" ? "sway" : "flip";
    const filename = `${sanitizeFilename(card.name)}-tarot-${suffix}.${ext}`;
    triggerBlobDownload(outBlob, filename);
    return { filename, ext, cancelled: false };
  } finally {
    activeCancelFn = null;
    rc.webgl?.dispose();
  }
}
