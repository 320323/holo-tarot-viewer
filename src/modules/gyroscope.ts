import { state } from "../state";

export interface GyroTiltSample {
  /** 归一化横向倾角 [-1, 1]（向右倾斜为正） */
  nx: number;
  /** 归一化纵向倾角 [-1, 1]（向下俯仰为正） */
  ny: number;
  /** 映射到 3D 卡片的旋转与高光坐标 */
  rx: number;
  ry: number;
  rz: number;
  px: number;
  py: number;
}

export type GyroEnableResult =
  | { ok: true }
  | { ok: false; reason: "unsupported" | "insecure" | "denied" | "no-sensor" };

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">;
}

const MAX_TILT_X_DEG = 30;
const MAX_TILT_Y_DEG = 26;
const SMOOTH_ALPHA = 0.24;
const SENSOR_TIMEOUT_MS = 1400;

let listenerAttached = false;
let hasReceivedSample = false;
let needsCalibration = true;
let baseX = 0;
let baseY = 0;
let smoothNx = 0;
let smoothNy = 0;
let sensorWatchdog: number | undefined;
let onFallbackDisable: ((reason: "no-sensor") => void) | null = null;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 读取当前屏幕方向角度（0 / 90 / -90 / 180），兼容新旧移动端浏览器
 */
function getScreenAngle(): number {
  const so = window.screen?.orientation?.angle;
  if (typeof so === "number" && Number.isFinite(so)) {
    return ((so % 360) + 360) % 360;
  }
  const legacy = (window as unknown as { orientation?: number }).orientation;
  if (typeof legacy === "number" && Number.isFinite(legacy)) {
    return ((legacy % 360) + 360) % 360;
  }
  return 0;
}

/**
 * 将传感器原始 (beta, gamma) 按屏幕旋转方向投影到视角坐标系
 */
function extractScreenRelativeTilt(beta: number, gamma: number): { x: number; y: number } {
  const angle = getScreenAngle();
  if (angle === 90) {
    return { x: beta, y: -gamma };
  }
  if (angle === 270) {
    return { x: -beta, y: gamma };
  }
  if (angle === 180) {
    return { x: -gamma, y: -beta };
  }
  return { x: gamma, y: beta };
}

/**
 * 处理角度跨界（如 ±180° 跳变），得到最短有符号角差
 */
function shortestAngleDelta(current: number, base: number): number {
  let d = current - base;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/**
 * 柔和非线性映射：小幅晃动手腕即可获得丰沛的光学扫光，大幅倾斜则柔和限幅不突变
 */
function softCurve(norm: number): number {
  const clamped = clamp(norm, -1, 1);
  return Math.sign(clamped) * Math.pow(Math.abs(clamped), 0.88);
}

function handleDeviceOrientation(e: DeviceOrientationEvent): void {
  if (e.beta === null || e.gamma === null) return;
  if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;

  const { x, y } = extractScreenRelativeTilt(e.beta, e.gamma);

  if (!hasReceivedSample) {
    hasReceivedSample = true;
    state.gyroActive = true;
    window.clearTimeout(sensorWatchdog);
    sensorWatchdog = undefined;
  }

  if (needsCalibration) {
    baseX = x;
    baseY = y;
    needsCalibration = false;
  }

  const dx = shortestAngleDelta(x, baseX);
  const dy = shortestAngleDelta(y, baseY);

  const rawNx = softCurve(dx / MAX_TILT_X_DEG);
  const rawNy = softCurve(dy / MAX_TILT_Y_DEG);

  // 低通平滑滤波消除 MEMS 陀螺仪高频抖动
  smoothNx += (rawNx - smoothNx) * SMOOTH_ALPHA;
  smoothNy += (rawNy - smoothNy) * SMOOTH_ALPHA;

  // 若未处于手指触摸/鼠标悬停，同步背景星尘视差
  if (!state.isHovering && !state.isLevitating) {
    state.cursorNormX = smoothNx * 0.9;
    state.cursorNormY = smoothNy * 0.9;
  }
}

function handleOrientationChange(): void {
  if (state.gyroEnabled) {
    recalibrateGyroscope();
  }
}

export function isGyroscopeSupported(): boolean {
  return typeof window !== "undefined" && "DeviceOrientationEvent" in window;
}

export function needsGyroscopePermission(): boolean {
  if (!isGyroscopeSupported()) return false;
  const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
  return typeof ctor.requestPermission === "function";
}

export function recalibrateGyroscope(): void {
  needsCalibration = true;
  smoothNx = 0;
  smoothNy = 0;
}

export function getGyroTiltSample(): GyroTiltSample | null {
  if (!state.gyroEnabled || !state.gyroActive) return null;

  const nx = clamp(smoothNx, -1, 1);
  const ny = clamp(smoothNy, -1, 1);

  return {
    nx,
    ny,
    ry: nx * 24,
    rx: -ny * 18,
    rz: -nx * 2.4,
    px: clamp(0.5 + nx * 0.44, 0.04, 0.96),
    py: clamp(0.5 + ny * 0.40, 0.04, 0.96),
  };
}

export function disableGyroscope(): void {
  window.clearTimeout(sensorWatchdog);
  sensorWatchdog = undefined;
  if (listenerAttached) {
    window.removeEventListener("deviceorientation", handleDeviceOrientation);
    window.removeEventListener("orientationchange", handleOrientationChange);
    window.screen?.orientation?.removeEventListener?.("change", handleOrientationChange);
    listenerAttached = false;
  }
  state.gyroEnabled = false;
  state.gyroActive = false;
  hasReceivedSample = false;
  needsCalibration = true;
  smoothNx = 0;
  smoothNy = 0;
  onFallbackDisable = null;
}

/**
 * 启用陀螺仪（必须在用户点击手势内调用以兼容 iOS 13+ 权限弹窗）
 */
export async function enableGyroscope(
  onNoSensor?: (reason: "no-sensor") => void
): Promise<GyroEnableResult> {
  if (!isGyroscopeSupported()) {
    return { ok: false, reason: "unsupported" };
  }

  // 非安全上下文（如手机通过局域网 HTTP 访问）多数移动端浏览器会直接屏蔽陀螺仪
  if (window.isSecureContext === false) {
    return { ok: false, reason: "insecure" };
  }

  const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
  if (typeof ctor.requestPermission === "function") {
    try {
      const perm = await ctor.requestPermission();
      if (perm !== "granted") {
        return { ok: false, reason: "denied" };
      }
    } catch {
      return { ok: false, reason: "denied" };
    }
  }

  disableGyroscope();

  state.gyroEnabled = true;
  state.gyroActive = false;
  hasReceivedSample = false;
  needsCalibration = true;
  onFallbackDisable = onNoSensor ?? null;

  window.addEventListener("deviceorientation", handleDeviceOrientation, { passive: true });
  window.addEventListener("orientationchange", handleOrientationChange);
  window.screen?.orientation?.addEventListener?.("change", handleOrientationChange);
  listenerAttached = true;

  // 若 1.4 秒内没有收到任何有效传感器读数（例如桌面 PC 无硬件陀螺仪），自动优雅回退并提示
  sensorWatchdog = window.setTimeout(() => {
    if (state.gyroEnabled && !hasReceivedSample) {
      const cb = onFallbackDisable;
      disableGyroscope();
      cb?.("no-sensor");
    }
  }, SENSOR_TIMEOUT_MS);

  return { ok: true };
}
