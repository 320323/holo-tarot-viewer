import { springs, state, stepSpring } from "../state";
import type { DomRefs, SparkleEntry } from "../types";
import { getGyroTiltSample } from "./gyroscope";

// 4 芒十字星闪锚点初始化（融合香槟金 + 当前角色主题色自适应）
const sparkleEls: SparkleEntry[] = [];

export function initSparkles(dom: DomRefs): void {
  dom.sparklesLayer.innerHTML = "";
  sparkleEls.length = 0;

  const anchors = [
    { u: 0.16, v: 0.15, size: 22, color: "#fff4cf", glow: "rgba(255, 228, 152, 0.85)" },
    { u: 0.84, v: 0.18, size: 26, color: "var(--theme-accent)", glow: "var(--theme-glow)" },
    { u: 0.24, v: 0.36, size: 18, color: "#ffffff", glow: "var(--theme-glow)" },
    { u: 0.78, v: 0.42, size: 24, color: "#fde68a", glow: "rgba(253, 230, 138, 0.85)" },
    { u: 0.15, v: 0.64, size: 20, color: "var(--theme-accent-2)", glow: "var(--theme-glow)" },
    { u: 0.85, v: 0.68, size: 22, color: "#fff4cf", glow: "rgba(255, 228, 152, 0.85)" },
    { u: 0.30, v: 0.82, size: 19, color: "var(--theme-accent)", glow: "var(--theme-glow)" },
    { u: 0.72, v: 0.85, size: 24, color: "var(--theme-accent-2)", glow: "var(--theme-glow)" },
    { u: 0.50, v: 0.11, size: 20, color: "#fde68a", glow: "rgba(253, 230, 138, 0.85)" },
  ];

  anchors.forEach((a) => {
    const el = document.createElement("div");
    el.className = "sparkle";
    el.style.left = `${(a.u * 100).toFixed(1)}%`;
    el.style.top = `${(a.v * 100).toFixed(1)}%`;
    el.style.setProperty("--s-size", `${a.size}px`);
    el.style.setProperty("--s-color", a.color);
    el.style.setProperty("--s-glow", a.glow);
    dom.sparklesLayer.appendChild(el);
    sparkleEls.push({ el, u: a.u, v: a.v });
  });
}

// ==================== 响应卡片尺寸自适应 ====================
let lastCardW = 0;
let lastCardH = 0;

export function updateCardSize(dom: DomRefs): void {
  const sceneRect = dom.cardScene.getBoundingClientRect();
  const isNarrow = window.innerWidth < 640;
  const fillRatio = state.pureMode
    ? 0.91
    : state.dockExpanded
      ? isNarrow
        ? 0.88
        : 0.86
      : 0.91;

  const availH = Math.max(180, sceneRect.height * fillRatio);
  const availW = Math.max(160, Math.min(sceneRect.width * (isNarrow ? 0.88 : 0.86), 430));

  let w = availH * state.cardAspect;
  let h = availH;
  if (w > availW) {
    w = availW;
    h = w / state.cardAspect;
  }

  const rw = Math.round(w);
  const rh = Math.round(h);
  if (rw === lastCardW && rh === lastCardH) return;
  lastCardW = rw;
  lastCardH = rh;

  dom.cardScene.style.setProperty("--card-w", `${rw}px`);
  dom.cardScene.style.setProperty("--card-h", `${rh}px`);
}

// ==================== 60/120fps 弹簧物理主循环（切后台自动休眠） ====================
export function startAnimationLoop(dom: DomRefs, renderParticles: () => void): void {
  const sceneStyle = dom.cardScene.style;
  const rootStyle = dom.root.style;
  const frontFace = dom.cardRig.querySelector<HTMLElement>(".card-front");
  const backFace = dom.cardRig.querySelector<HTMLElement>(".card-back");
  let lastFaceMode: "front" | "back" | "both" | null = null;
  let lastTs = 0;
  let rafId: number | null = null;

  function animate(ts: number): void {
    if (document.hidden) {
      rafId = null;
      return;
    }

    const dt = lastTs ? Math.min(0.04, (ts - lastTs) / 1000) : 0.016;
    lastTs = ts;
    state.time += dt;

    // 陀螺仪体感优先驱动；否则在非悬停、非长按悬浮时运行自动悬浮轨道
    const gyroSample = !state.isHovering && !state.isLevitating ? getGyroTiltSample() : null;
    if (gyroSample) {
      springs.rx.target = gyroSample.rx;
      springs.ry.target = gyroSample.ry;
      springs.rz.target = gyroSample.rz;
      springs.px.target = gyroSample.px;
      springs.py.target = gyroSample.py;
      springs.floatY.target = state.autoFloat ? Math.sin(state.time * 1.15) * 4.2 : 0;
    } else if (state.autoFloat && !state.isHovering && !state.isLevitating) {
      const t = state.time * 1.05;
      springs.ry.target = Math.sin(t) * 16.5;
      springs.rx.target = Math.cos(t * 0.82) * 10.5;
      springs.rz.target = Math.sin(t * 0.55) * 2.1;
      springs.px.target = 0.5 + Math.sin(t) * 0.38;
      springs.py.target = 0.5 - Math.cos(t * 0.82) * 0.34;
      springs.floatY.target = Math.sin(t * 1.15) * 9.5;
    } else if (state.isLevitating) {
      // 长按悬浮时叠加柔和的能量浮空微摆
      springs.floatY.target = -10 + Math.sin(state.time * 3.4) * 5.2;
    } else {
      springs.floatY.target = 0;
    }

    // 步进所有物理弹簧
    const rx = stepSpring(springs.rx, dt);
    const ry = stepSpring(springs.ry, dt);
    const rz = stepSpring(springs.rz, dt);
    const px = stepSpring(springs.px, dt);
    const py = stepSpring(springs.py, dt);
    const floatY = stepSpring(springs.floatY, dt);
    const baseScale = stepSpring(springs.scale, dt);
    const flipY = stepSpring(springs.flipY, dt);
    const lev = Math.max(0, stepSpring(springs.levitate, dt));

    // 翻转中途抬升弧线 + 长按悬浮抬升高度
    const flipArc = Math.sin((Math.max(0, Math.min(180, flipY)) * Math.PI) / 180);
    const liftZ = flipArc * 78 + lev * 62;
    const effectiveScale = baseScale + flipArc * 0.045 + lev * 0.075;

    // 卡片光学折射角
    const angle = 115 + (px - 0.5) * 76 + (py - 0.5) * 44;

    // 悬浮阴影：随长按悬浮高度进一步拉远、扩散、柔化（纯 transform/opacity 驱动，不动态修改 blur）
    const shadowX = -ry * (1.18 + lev * 0.58);
    const shadowY = 28 + rx * (1.05 + lev * 0.45) + liftZ * 0.24 + lev * 18;
    const shadowScale = 0.92 - flipArc * 0.1 + lev * 0.14;
    const shadowOpacity = Math.max(0.42, 0.86 - lev * 0.28);

    // 非翻面过渡态彻底隐藏背面/正面，防止移动端 WebKit 透穿闪烁；翻面中段 (55°~125°) 交由精确 backface-visibility 无缝切换
    const faceMode: "front" | "back" | "both" = flipY < 55 ? "front" : flipY > 125 ? "back" : "both";
    if (faceMode !== lastFaceMode) {
      lastFaceMode = faceMode;
      if (frontFace) frontFace.style.visibility = faceMode === "back" ? "hidden" : "visible";
      if (backFace) backFace.style.visibility = faceMode === "front" ? "hidden" : "visible";
    }

    // 仅写入 .card-scene 局部作用域，避免每帧触发全文档样式重算
    sceneStyle.setProperty("--rx", `${rx.toFixed(2)}deg`);
    sceneStyle.setProperty("--ry", `${ry.toFixed(2)}deg`);
    sceneStyle.setProperty("--rz", `${rz.toFixed(2)}deg`);
    sceneStyle.setProperty("--flip-y", `${flipY.toFixed(2)}deg`);
    sceneStyle.setProperty("--lift-z", `${liftZ.toFixed(1)}px`);
    sceneStyle.setProperty("--card-scale", effectiveScale.toFixed(4));
    sceneStyle.setProperty("--float-y", `${floatY.toFixed(2)}px`);
    sceneStyle.setProperty("--levitate", lev.toFixed(3));

    sceneStyle.setProperty("--px", px.toFixed(4));
    sceneStyle.setProperty("--py", py.toFixed(4));
    sceneStyle.setProperty("--mx", `${(px * 100).toFixed(2)}%`);
    sceneStyle.setProperty("--my", `${(py * 100).toFixed(2)}%`);
    sceneStyle.setProperty("--angle", `${angle.toFixed(1)}deg`);

    sceneStyle.setProperty("--shadow-x", `${shadowX.toFixed(2)}px`);
    sceneStyle.setProperty("--shadow-y", `${shadowY.toFixed(2)}px`);
    sceneStyle.setProperty("--shadow-scale", shadowScale.toFixed(3));
    sceneStyle.setProperty("--shadow-opacity", shadowOpacity.toFixed(3));

    // 4 芒十字星闪（直接写入 transform / opacity，全程走 GPU 合成且不触发伪元素变量继承重算）
    const sweepCoord = px * 0.78 + py * 0.45;
    for (let i = 0; i < sparkleEls.length; i++) {
      const sp = sparkleEls[i];
      const anchorCoord = sp.u * 0.78 + sp.v * 0.45;
      const dist = Math.abs(anchorCoord - sweepCoord);
      const trigger = Math.exp(-(dist * dist) / 0.022);
      const breathe = 0.5 + 0.5 * Math.sin(state.time * 2.6 + i * 1.35);
      const op = Math.min(1, (0.12 + 0.20 * breathe + 0.86 * trigger) * state.intensity);
      const sc = 0.45 + 0.76 * trigger + 0.14 * breathe;
      const rot = ry * 1.2 + i * 15;

      sp.el.style.opacity = op.toFixed(3);
      sp.el.style.transform = `translate3d(-50%, -50%, 0) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
    }

    // 平滑插值舞台背景氛围光 RGB（仅在切卡渐变期间写入 :root，收敛后零写入）
    const hc = state.haloCurrent;
    const ht = state.haloTarget;
    const haloDiff =
      Math.abs(ht.r - hc.r) +
      Math.abs(ht.g - hc.g) +
      Math.abs(ht.b - hc.b) +
      Math.abs(ht.ar - hc.ar) +
      Math.abs(ht.ag - hc.ag) +
      Math.abs(ht.ab - hc.ab);
    if (haloDiff > 0.25) {
      const lerpFactor = 1 - Math.exp(-3.6 * dt);
      hc.r += (ht.r - hc.r) * lerpFactor;
      hc.g += (ht.g - hc.g) * lerpFactor;
      hc.b += (ht.b - hc.b) * lerpFactor;
      hc.ar += (ht.ar - hc.ar) * lerpFactor;
      hc.ag += (ht.ag - hc.ag) * lerpFactor;
      hc.ab += (ht.ab - hc.ab) * lerpFactor;

      rootStyle.setProperty("--halo-r", String(Math.round(hc.r)));
      rootStyle.setProperty("--halo-g", String(Math.round(hc.g)));
      rootStyle.setProperty("--halo-b", String(Math.round(hc.b)));
      rootStyle.setProperty("--halo-accent-r", String(Math.round(hc.ar)));
      rootStyle.setProperty("--halo-accent-g", String(Math.round(hc.ag)));
      rootStyle.setProperty("--halo-accent-b", String(Math.round(hc.ab)));
    }

    renderParticles();
    rafId = requestAnimationFrame(animate);
  }

  function scheduleIfVisible(): void {
    if (!document.hidden && rafId === null) {
      lastTs = 0;
      rafId = requestAnimationFrame(animate);
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else {
      scheduleIfVisible();
    }
  });

  scheduleIfVisible();
}
