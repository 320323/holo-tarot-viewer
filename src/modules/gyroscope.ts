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

interface Quat {
  w: number;
  x: number;
  y: number;
  z: number;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const MAX_TILT_X_DEG = 30;
const MAX_TILT_Y_DEG = 26;
const SMOOTH_ALPHA = 0.16;
const MAX_STEP_PER_EVENT = 0.22;
const DEADZONE = 0.018;
const SENSOR_TIMEOUT_MS = 1400;

let listenerAttached = false;
let hasReceivedSample = false;
let needsCalibration = true;
let baseQuat: Quat | null = null;
let baseGravity: { x: number; y: number; z: number } | null = null;
let smoothNx = 0;
let smoothNy = 0;
let sensorWatchdog: number | undefined;
let onFallbackDisable: ((reason: "no-sensor") => void) | null = null;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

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
 * 将 W3C DeviceOrientation 欧拉角 (Z-X'-Y'': alpha, beta, gamma) 转为四元数
 * 彻底消除手机竖直握持 (beta ≈ 90°) 时的万向节死锁与 gamma ±90° 符号突变闪烁
 */
function eulerToQuat(alphaDeg: number, betaDeg: number, gammaDeg: number): Quat {
  const ha = alphaDeg * DEG2RAD * 0.5;
  const hb = betaDeg * DEG2RAD * 0.5;
  const hg = gammaDeg * DEG2RAD * 0.5;

  const ca = Math.cos(ha);
  const sa = Math.sin(ha);
  const cb = Math.cos(hb);
  const sb = Math.sin(hb);
  const cg = Math.cos(hg);
  const sg = Math.sin(hg);

  return {
    w: ca * cb * cg - sa * sb * sg,
    x: ca * sb * cg - sa * cb * sg,
    y: ca * cb * sg + sa * sb * cg,
    z: sa * cb * cg + ca * sb * sg,
  };
}

function quatConj(q: Quat): Quat {
  return { w: q.w, x: -q.x, y: -q.y, z: -q.z };
}

function quatMul(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

/**
 * 计算相对零点姿态的设备局部旋转矢量（单位：度），零奇点、零跨界跳变
 */
function relativeLocalRotationDeg(base: Quat, curr: Quat): { pitchX: number; tiltY: number } {
  let rel = quatMul(quatConj(base), curr);
  // 保持四元数最短路径 (w >= 0)，避免双覆盖引起的 360° 翻转
  if (rel.w < 0) {
    rel = { w: -rel.w, x: -rel.x, y: -rel.y, z: -rel.z };
  }
  const vLen = Math.hypot(rel.x, rel.y, rel.z);
  if (vLen < 1e-6) {
    return { pitchX: 0, tiltY: 0 };
  }
  const angleDeg = 2 * Math.atan2(vLen, clamp(rel.w, 0, 1)) * RAD2DEG;
  const scale = angleDeg / vLen;
  return {
    pitchX: rel.x * scale,
    tiltY: rel.y * scale,
  };
}

/**
 * 兜底：若设备未提供 alpha（无航向角），用连续重力方向矢量计算倾角（同样无 beta=90° 死锁）
 */
function gravityVector(betaDeg: number, gammaDeg: number): { x: number; y: number; z: number } {
  const b = betaDeg * DEG2RAD;
  const g = gammaDeg * DEG2RAD;
  return {
    x: -Math.cos(b) * Math.sin(g),
    y: Math.sin(b),
    z: Math.cos(b) * Math.cos(g),
  };
}

function projectToScreenAxes(localPitchX: number, localTiltY: number): { dx: number; dy: number } {
  const angle = getScreenAngle();
  if (angle === 90) {
    return { dx: localPitchX, dy: -localTiltY };
  }
  if (angle === 270) {
    return { dx: -localPitchX, dy: localTiltY };
  }
  if (angle === 180) {
    return { dx: -localTiltY, dy: -localPitchX };
  }
  return { dx: localTiltY, dy: localPitchX };
}

function softCurve(norm: number): number {
  const clamped = clamp(norm, -1, 1);
  const abs = Math.abs(clamped);
  if (abs < DEADZONE) return 0;
  const rescaled = (abs - DEADZONE) / (1 - DEADZONE);
  return Math.sign(clamped) * Math.pow(rescaled, 0.9);
}

function handleDeviceOrientation(e: DeviceOrientationEvent): void {
  if (e.beta === null || e.gamma === null) return;
  if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;

  const hasAlpha = e.alpha !== null && Number.isFinite(e.alpha);

  if (!hasReceivedSample) {
    hasReceivedSample = true;
    state.gyroActive = true;
    window.clearTimeout(sensorWatchdog);
    sensorWatchdog = undefined;
  }

  let localPitchX = 0;
  let localTiltY = 0;

  if (hasAlpha) {
    const currQ = eulerToQuat(e.alpha as number, e.beta, e.gamma);
    if (needsCalibration || !baseQuat) {
      baseQuat = currQ;
      baseGravity = null;
      needsCalibration = false;
      return;
    }
    const rot = relativeLocalRotationDeg(baseQuat, currQ);
    localPitchX = rot.pitchX;
    localTiltY = rot.tiltY;
  } else {
    const currG = gravityVector(e.beta, e.gamma);
    if (needsCalibration || !baseGravity) {
      baseGravity = currG;
      baseQuat = null;
      needsCalibration = false;
      return;
    }
    // 叉乘近似设备局部小角度倾斜，完全连续不跳变
    localTiltY = Math.asin(clamp(currG.x - baseGravity.x, -1, 1)) * RAD2DEG;
    localPitchX = Math.asin(clamp(currG.z - baseGravity.z, -1, 1)) * RAD2DEG;
  }

  const { dx, dy } = projectToScreenAxes(localPitchX, localTiltY);
  const rawNx = softCurve(dx / MAX_TILT_X_DEG);
  const rawNy = softCurve(dy / MAX_TILT_Y_DEG);

  // 低通滤波 + 单帧突变限速，彻底杜绝传感器毛刺导致的闪动
  const stepX = clamp((rawNx - smoothNx) * SMOOTH_ALPHA, -MAX_STEP_PER_EVENT, MAX_STEP_PER_EVENT);
  const stepY = clamp((rawNy - smoothNy) * SMOOTH_ALPHA, -MAX_STEP_PER_EVENT, MAX_STEP_PER_EVENT);
  smoothNx = clamp(smoothNx + stepX, -1, 1);
  smoothNy = clamp(smoothNy + stepY, -1, 1);

  if (!state.isHovering && !state.isLevitating) {
    state.cursorNormX = smoothNx * 0.85;
    state.cursorNormY = smoothNy * 0.85;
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
  baseQuat = null;
  baseGravity = null;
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
    ry: nx * 22,
    rx: -ny * 16,
    rz: -nx * 2.0,
    px: clamp(0.5 + nx * 0.42, 0.05, 0.95),
    py: clamp(0.5 + ny * 0.38, 0.05, 0.95),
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
  baseQuat = null;
  baseGravity = null;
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

  sensorWatchdog = window.setTimeout(() => {
    if (state.gyroEnabled && !hasReceivedSample) {
      const cb = onFallbackDisable;
      disableGyroscope();
      cb?.("no-sensor");
    }
  }, SENSOR_TIMEOUT_MS);

  return { ok: true };
}
