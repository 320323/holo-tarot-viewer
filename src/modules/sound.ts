import { state } from "../state";

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function ensureAudioContext(): AudioContext | null {
  if (!state.soundEnabled) return null;
  if (typeof window === "undefined") return null;

  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }

  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {
      // 忽略尚未解锁的自动播放限制
    });
  }

  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.45);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  // 轻微低通倾向的软白噪，更接近厚卡纸的空气掠过声
  let prev = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    prev = prev * 0.35 + white * 0.65;
    data[i] = prev;
  }
  noiseBuffer = buf;
  return buf;
}

/**
 * 轻柔的玻璃/金箔轻触音（切换全息模式、卡边、开启音效确认）
 */
export function playModeTapSound(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(1080, now);
  osc.frequency.exponentialRampToValueAtTime(640, now + 0.045);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.036, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.06);
}

/**
 * 实体厚卡纸翻面声（轻柔空气掠过 + 微弱纸板弹动）
 */
export function playFlipSound(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  // 1. 卡纸翻转空气掠过声
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.setValueAtTime(1.4, now);
  filter.frequency.setValueAtTime(820, now);
  filter.frequency.exponentialRampToValueAtTime(2200, now + 0.065);
  filter.frequency.exponentialRampToValueAtTime(620, now + 0.16);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, now);
  nGain.gain.linearRampToValueAtTime(0.11, now + 0.035);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);

  src.connect(filter);
  filter.connect(nGain);
  nGain.connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.18);

  // 2. 低频厚卡纸轻扣弹性
  const thump = ctx.createOscillator();
  const tGain = ctx.createGain();
  thump.type = "triangle";
  thump.frequency.setValueAtTime(195, now + 0.015);
  thump.frequency.exponentialRampToValueAtTime(86, now + 0.075);

  tGain.gain.setValueAtTime(0.0001, now + 0.015);
  tGain.gain.linearRampToValueAtTime(0.045, now + 0.025);
  tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

  thump.connect(tGain);
  tGain.connect(ctx.destination);
  thump.start(now + 0.015);
  thump.stop(now + 0.09);
}

/**
 * 切卡纸牌滑过声（清脆纸张掠过 + 一缕微弱流光泛音）
 */
export function playCardSwitchSound(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.setValueAtTime(1.9, now);
  filter.frequency.setValueAtTime(1350, now);
  filter.frequency.exponentialRampToValueAtTime(3200, now + 0.10);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.085, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.13);

  // 极轻的星辉泛音
  const shimmer = ctx.createOscillator();
  const sGain = ctx.createGain();
  shimmer.type = "sine";
  shimmer.frequency.setValueAtTime(1760, now + 0.02);
  shimmer.frequency.exponentialRampToValueAtTime(2217, now + 0.14);

  sGain.gain.setValueAtTime(0.0001, now + 0.02);
  sGain.gain.linearRampToValueAtTime(0.014, now + 0.045);
  sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

  shimmer.connect(sGain);
  sGain.connect(ctx.destination);
  shimmer.start(now + 0.02);
  shimmer.stop(now + 0.17);
}

/**
 * 牌阵洗牌微连声（多张卡纸快速叠合拂过）
 */
export function playShuffleSound(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const base = ctx.currentTime;
  const buf = getNoiseBuffer(ctx);

  for (let i = 0; i < 6; i++) {
    const t = base + i * 0.028;
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.setValueAtTime(2.2, t);
    filter.frequency.setValueAtTime(1250 + i * 240, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.055, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t, (i * 0.03) % 0.2, 0.05);
  }
}

/**
 * 盲抽揭示星光微鸣（克制的三音空灵泛音琶音）
 */
export function playBlindRevealSound(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const base = ctx.currentTime;
  const notes = [587.33, 880.0, 1174.66]; // D5 - A5 - D6 空灵纯五度八度

  notes.forEach((freq, idx) => {
    const t = base + idx * 0.068;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = idx === 2 ? "sine" : "triangle";
    osc.frequency.setValueAtTime(freq, t);

    const peak = idx === 2 ? 0.036 : 0.044;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.65);
  });
}
