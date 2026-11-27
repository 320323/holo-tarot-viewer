import { state } from "../state";

interface StardustParticle {
  x: number;
  y: number;
  r: number;
  depth: number;
  vy: number;
  vx: number;
  phase: number;
  speed: number;
  isGold: boolean;
}

export interface ParticleSystem {
  resize: () => void;
  init: () => void;
  render: () => void;
}

// ==================== 轻量背景星尘粒子（零 blur 滤镜，满帧丝滑） ====================
export function createParticleSystem(canvas: HTMLCanvasElement): ParticleSystem {
  const maybeCtx = canvas.getContext("2d");
  if (!maybeCtx) {
    throw new Error("Unable to acquire 2D context for #particleCanvas");
  }
  const ctx: CanvasRenderingContext2D = maybeCtx;

  let particles: StardustParticle[] = [];
  let parallaxX = 0;
  let parallaxY = 0;

  function resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function init(): void {
    particles = [];
    const count = window.innerWidth < 640 ? 34 : 62;
    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: 0.7 + Math.random() * 2.0,
        depth: 0.3 + Math.random() * 0.9,
        vy: -0.14 - Math.random() * 0.28,
        vx: (Math.random() - 0.5) * 0.16,
        phase: Math.random() * Math.PI * 2,
        speed: 0.014 + Math.random() * 0.024,
        isGold: Math.random() > 0.46,
      });
    }
  }

  function render(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isAurora = state.stageTheme === "aurora";

    parallaxX += (state.cursorNormX * 18 - parallaxX) * 0.05;
    parallaxY += (state.cursorNormY * 14 - parallaxY) * 0.05;

    // 非金色星尘实时融入当前卡面平滑插值后的主题色调
    const tr = Math.min(255, Math.round(state.haloCurrent.r * 0.65 + 110));
    const tg = Math.min(255, Math.round(state.haloCurrent.g * 0.65 + 110));
    const tb = Math.min(255, Math.round(state.haloCurrent.b * 0.65 + 110));

    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.y += p.vy;
      p.x += p.vx + Math.sin(p.phase) * 0.11;
      p.phase += p.speed;

      if (p.y < -16) {
        p.y = h + 16;
        p.x = Math.random() * w;
      }
      if (p.x < -16) p.x = w + 16;
      if (p.x > w + 16) p.x = -16;

      const drawX = p.x - parallaxX * p.depth;
      const drawY = p.y - parallaxY * p.depth;
      const alpha = 0.20 + 0.56 * (0.5 + 0.5 * Math.sin(p.phase));

      ctx.beginPath();
      ctx.arc(drawX, drawY, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.isGold
        ? `rgba(255, 228, 152, ${isAurora ? alpha * 0.78 : alpha})`
        : `rgba(${tr}, ${tg}, ${tb}, ${alpha})`;
      ctx.fill();
    }
  }

  return { resize, init, render };
}
