// 保持解码后的纹理引用常驻内存，避免切到「棱镜 / 星沙」时浏览器重新解码引发 1 帧白闪
const predecodedTextures: HTMLImageElement[] = [];

export interface HoloTextureCanvases {
  prismShards: HTMLCanvasElement | null;
  prismFlare: HTMLCanvasElement | null;
  stardustGrain: HTMLCanvasElement | null;
  stardustMask: HTMLCanvasElement | null;
}

const exportedCanvases: HoloTextureCanvases = {
  prismShards: null,
  prismFlare: null,
  stardustGrain: null,
  stardustMask: null,
};

export function getHoloTextureCanvases(): HoloTextureCanvases {
  return exportedCanvases;
}

function retainDecodedImage(url: string): void {
  const img = new Image();
  img.src = url;
  if (typeof img.decode === "function") {
    void img.decode().catch(() => {});
  }
  predecodedTextures.push(img);
}

// 碎钻棱镜 + 细闪星沙程序化纹理生成（直接栅格化为 PNG 位图并预解码，切模式零闪动）
export function initPrismTextures(targetEl: HTMLElement): void {
  let seed = 42197;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const W = 400;
  const H = 600;
  const cols = 7;
  const rows = 10;
  const cellW = W / cols;
  const cellH = H / rows;

  // 1. 碎钻棱镜：构建不规则抖动三角网格（固定贴合卡面的晶体切面）
  const pts: Array<Array<[number, number]>> = [];
  for (let r = 0; r <= rows; r++) {
    const rowPts: Array<[number, number]> = [];
    for (let c = 0; c <= cols; c++) {
      let x = c * cellW;
      let y = r * cellH;
      if (c > 0 && c < cols) x += (rand() - 0.5) * cellW * 0.74;
      if (r > 0 && r < rows) y += (rand() - 0.5) * cellH * 0.74;
      rowPts.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
    }
    pts.push(rowPts);
  }

  const shardsCanvas = document.createElement("canvas");
  shardsCanvas.width = W;
  shardsCanvas.height = H;
  const sCtx = shardsCanvas.getContext("2d");

  if (sCtx) {
    sCtx.fillStyle = "#182032";
    sCtx.fillRect(0, 0, W, H);
    sCtx.lineWidth = 0.75;
    sCtx.lineJoin = "bevel";

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tl = pts[r][c];
        const tr = pts[r][c + 1];
        const bl = pts[r + 1][c];
        const br = pts[r + 1][c + 1];
        const tris: Array<[[number, number], [number, number], [number, number]]> =
          rand() > 0.5
            ? [[tl, tr, br], [tl, br, bl]]
            : [[tl, tr, bl], [tr, br, bl]];

        for (let t = 0; t < 2; t++) {
          const p = tris[t];
          const roll = rand();
          let v: number;
          if (roll < 0.30) v = 34 + rand() * 44;
          else if (roll < 0.62) v = 108 + rand() * 68;
          else v = 205 + rand() * 50;

          const tint = rand();
          const cr = Math.min(255, Math.max(0, Math.round(v + (tint > 0.65 ? 8 : -4))));
          const cg = Math.min(255, Math.max(0, Math.round(v + (tint > 0.35 ? 4 : -2))));
          const cb = Math.min(255, Math.max(0, Math.round(v + (tint < 0.5 ? 12 : -4))));
          const edgeAlpha = roll > 0.62 ? 0.52 : 0.18;

          sCtx.beginPath();
          sCtx.moveTo(p[0][0], p[0][1]);
          sCtx.lineTo(p[1][0], p[1][1]);
          sCtx.lineTo(p[2][0], p[2][1]);
          sCtx.closePath();
          sCtx.fillStyle = `rgb(${cr},${cg},${cb})`;
          sCtx.fill();
          sCtx.strokeStyle = `rgba(255,255,255,${edgeAlpha})`;
          sCtx.stroke();
        }
      }
    }
  }

  // 2. 碎钻棱镜：构建随倾角移动的高对比晶体焦散闪片层
  const flareCanvas = document.createElement("canvas");
  flareCanvas.width = W;
  flareCanvas.height = H;
  const fCtx = flareCanvas.getContext("2d");

  if (fCtx) {
    fCtx.fillStyle = "#364054";
    fCtx.fillRect(0, 0, W, H);
    const flareColors = ["#ffffff", "#e4f0ff", "#fff5da", "#c2d4f2"];

    for (let i = 0; i < 62; i++) {
      const cx = -30 + rand() * (W + 60);
      const cy = -30 + rand() * (H + 60);
      const rad = 24 + rand() * 58;
      const baseAng = rand() * Math.PI * 2;
      const p1x = cx + Math.cos(baseAng) * rad;
      const p1y = cy + Math.sin(baseAng) * rad;
      const p2x = cx + Math.cos(baseAng + 1.7 + rand() * 0.9) * (rad * (0.55 + rand() * 0.45));
      const p2y = cy + Math.sin(baseAng + 1.7 + rand() * 0.9) * (rad * (0.55 + rand() * 0.45));
      const p3x = cx + Math.cos(baseAng + 3.6 + rand() * 0.9) * (rad * (0.55 + rand() * 0.45));
      const p3y = cy + Math.sin(baseAng + 3.6 + rand() * 0.9) * (rad * (0.55 + rand() * 0.45));
      const col = flareColors[Math.floor(rand() * flareColors.length)];
      const op = 0.62 + rand() * 0.38;

      fCtx.beginPath();
      fCtx.moveTo(p1x, p1y);
      fCtx.lineTo(p2x, p2y);
      fCtx.lineTo(p3x, p3y);
      fCtx.closePath();
      fCtx.globalAlpha = op;
      fCtx.fillStyle = col;
      fCtx.fill();
    }
    fCtx.globalAlpha = 1;
  }

  // 3. 细闪星沙 (Stardust)：微米级高密度镭射珠光微粒底图
  const grainCanvas = document.createElement("canvas");
  grainCanvas.width = W;
  grainCanvas.height = H;
  const gCtx = grainCanvas.getContext("2d");

  if (gCtx) {
    gCtx.fillStyle = "#0a0e18";
    gCtx.fillRect(0, 0, W, H);
    const speckColors = ["#ffffff", "#fff3cc", "#d6f0ff", "#e8d6ff", "#ffe2f0"];

    for (let i = 0; i < 1550; i++) {
      const x = rand() * W;
      const y = rand() * H;
      const roll = rand();
      const size = roll > 0.94 ? 2.2 : roll > 0.72 ? 1.45 : 0.95;
      const alpha = roll > 0.92 ? 0.96 : 0.32 + rand() * 0.58;
      gCtx.fillStyle = speckColors[Math.floor(rand() * speckColors.length)];
      gCtx.globalAlpha = alpha;
      gCtx.fillRect(x, y, size, size);

      // 少量极细 4 芒微星点缀，增强实卡星沙珠光立体感
      if (roll > 0.985) {
        gCtx.fillRect(x - 2.2, y + 0.4, 6.4, 0.8);
        gCtx.fillRect(x + 0.4, y - 2.2, 0.8, 6.4);
      }
    }
    gCtx.globalAlpha = 1;
  }

  // 4. 细闪星沙：随倾角滑动的干涉闪烁斑（与微粒底图 multiply 相乘，让每一粒星沙独立起伏闪耀）
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = W;
  maskCanvas.height = H;
  const mCtx = maskCanvas.getContext("2d");

  if (mCtx) {
    mCtx.fillStyle = "#22293a";
    mCtx.fillRect(0, 0, W, H);

    for (let i = 0; i < 140; i++) {
      const cx = rand() * W;
      const cy = rand() * H;
      const rad = 12 + rand() * 44;
      const grad = mCtx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      const peak = 0.55 + rand() * 0.45;
      grad.addColorStop(0, `rgba(255, 255, 255, ${peak.toFixed(2)})`);
      grad.addColorStop(0.55, `rgba(220, 232, 255, ${(peak * 0.38).toFixed(2)})`);
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      mCtx.fillStyle = grad;
      mCtx.beginPath();
      mCtx.arc(cx, cy, rad, 0, Math.PI * 2);
      mCtx.fill();
    }
  }

  exportedCanvases.prismShards = shardsCanvas;
  exportedCanvases.prismFlare = flareCanvas;
  exportedCanvases.stardustGrain = grainCanvas;
  exportedCanvases.stardustMask = maskCanvas;

  const shardsUrl = shardsCanvas.toDataURL("image/png");
  const flareUrl = flareCanvas.toDataURL("image/png");
  const grainUrl = grainCanvas.toDataURL("image/png");
  const maskUrl = maskCanvas.toDataURL("image/png");

  predecodedTextures.length = 0;
  retainDecodedImage(shardsUrl);
  retainDecodedImage(flareUrl);
  retainDecodedImage(grainUrl);
  retainDecodedImage(maskUrl);

  targetEl.style.setProperty("--prism-shards", `url("${shardsUrl}")`);
  targetEl.style.setProperty("--prism-flare", `url("${flareUrl}")`);
  targetEl.style.setProperty("--stardust-grain", `url("${grainUrl}")`);
  targetEl.style.setProperty("--stardust-mask", `url("${maskUrl}")`);
}
