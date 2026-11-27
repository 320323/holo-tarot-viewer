import type { EdgeFinish, HoloMode, ModeIntensityMap, StageTheme } from "../types";

const PREFS_KEY = "holo_tarot_prefs_v1";
const VALID_MODES: ReadonlySet<string> = new Set<HoloMode>([
  "cosmos",
  "prism",
  "aurora",
  "gold",
  "stardust",
  "laser",
]);
const VALID_EDGES: ReadonlySet<string> = new Set<EdgeFinish>([
  "gold",
  "silver",
  "rosegold",
  "holo",
  "obsidian",
]);
const VALID_STAGES: ReadonlySet<string> = new Set<StageTheme>(["cosmos", "aurora"]);

export interface BuiltinCardMeta {
  name?: string;
  order?: number;
  holoMode?: HoloMode;
  intensity?: number;
  modeIntensities?: ModeIntensityMap;
  edgeFinish?: EdgeFinish;
}

export interface UserPreferences {
  holoMode?: HoloMode;
  edgeFinish?: EdgeFinish;
  stageTheme?: StageTheme;
  intensity?: number;
  modeIntensities?: ModeIntensityMap;
  zonedCoating?: boolean;
  autoFloat?: boolean;
  gyroEnabled?: boolean;
  soundEnabled?: boolean;
  perCardPreset?: boolean;
  dockExpanded?: boolean;
  activeCardId?: string;
  builtinMeta?: BuiltinCardMeta;
}

let cachedPrefs: UserPreferences | null = null;

export function sanitizeModeIntensities(raw: unknown): ModeIntensityMap | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const map: ModeIntensityMap = {};
  for (const [k, v] of Object.entries(obj)) {
    if (VALID_MODES.has(k) && typeof v === "number" && Number.isFinite(v)) {
      map[k as HoloMode] = Math.max(0, Math.min(100, Math.round(v)));
    }
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

function sanitizeBuiltinMeta(raw: unknown): BuiltinCardMeta | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const meta: BuiltinCardMeta = {};
  if (typeof obj.name === "string" && obj.name.trim().length > 0) {
    meta.name = obj.name.trim();
  }
  if (typeof obj.order === "number" && Number.isFinite(obj.order)) {
    meta.order = obj.order;
  }
  if (typeof obj.holoMode === "string" && VALID_MODES.has(obj.holoMode)) {
    meta.holoMode = obj.holoMode as HoloMode;
  }
  if (typeof obj.intensity === "number" && Number.isFinite(obj.intensity)) {
    meta.intensity = Math.max(0, Math.min(100, Math.round(obj.intensity)));
  }
  const modeIntensities = sanitizeModeIntensities(obj.modeIntensities);
  if (modeIntensities) {
    meta.modeIntensities = modeIntensities;
  }
  if (typeof obj.edgeFinish === "string" && VALID_EDGES.has(obj.edgeFinish)) {
    meta.edgeFinish = obj.edgeFinish as EdgeFinish;
  }
  return Object.keys(meta).length > 0 ? meta : undefined;
}

export function loadPreferences(): UserPreferences {
  if (cachedPrefs) return cachedPrefs;
  const result: UserPreferences = {};

  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.holoMode === "string" && VALID_MODES.has(parsed.holoMode)) {
        result.holoMode = parsed.holoMode as HoloMode;
      }
      if (typeof parsed.edgeFinish === "string" && VALID_EDGES.has(parsed.edgeFinish)) {
        result.edgeFinish = parsed.edgeFinish as EdgeFinish;
      }
      if (typeof parsed.stageTheme === "string" && VALID_STAGES.has(parsed.stageTheme)) {
        result.stageTheme = parsed.stageTheme as StageTheme;
      }
      if (typeof parsed.intensity === "number" && Number.isFinite(parsed.intensity)) {
        result.intensity = Math.max(0, Math.min(100, Math.round(parsed.intensity)));
      }
      const modeIntensities = sanitizeModeIntensities(parsed.modeIntensities);
      if (modeIntensities) {
        result.modeIntensities = modeIntensities;
      }
      if (typeof parsed.zonedCoating === "boolean") {
        result.zonedCoating = parsed.zonedCoating;
      }
      if (typeof parsed.autoFloat === "boolean") {
        result.autoFloat = parsed.autoFloat;
      }
      if (typeof parsed.gyroEnabled === "boolean") {
        result.gyroEnabled = parsed.gyroEnabled;
      }
      if (typeof parsed.soundEnabled === "boolean") {
        result.soundEnabled = parsed.soundEnabled;
      }
      if (typeof parsed.perCardPreset === "boolean") {
        result.perCardPreset = parsed.perCardPreset;
      }
      if (typeof parsed.dockExpanded === "boolean") {
        result.dockExpanded = parsed.dockExpanded;
      }
      if (typeof parsed.activeCardId === "string" && parsed.activeCardId.length > 0) {
        result.activeCardId = parsed.activeCardId;
      }
      const builtinMeta = sanitizeBuiltinMeta(parsed.builtinMeta);
      if (builtinMeta) {
        result.builtinMeta = builtinMeta;
      }
    }
  } catch {
    // 忽略损坏或不可用的 localStorage
  }

  cachedPrefs = result;
  return result;
}

export function savePreferences(patch: Partial<UserPreferences>): void {
  const current = loadPreferences();
  const nextBuiltinMeta =
    patch.builtinMeta !== undefined
      ? {
          ...(current.builtinMeta ?? {}),
          ...patch.builtinMeta,
          ...(patch.builtinMeta.modeIntensities
            ? {
                modeIntensities: {
                  ...(current.builtinMeta?.modeIntensities ?? {}),
                  ...patch.builtinMeta.modeIntensities,
                },
              }
            : {}),
        }
      : current.builtinMeta;

  const nextModeIntensities =
    patch.modeIntensities !== undefined
      ? { ...(current.modeIntensities ?? {}), ...patch.modeIntensities }
      : current.modeIntensities;

  cachedPrefs = {
    ...current,
    ...patch,
    ...(nextModeIntensities ? { modeIntensities: nextModeIntensities } : {}),
    ...(nextBuiltinMeta ? { builtinMeta: nextBuiltinMeta } : {}),
  };

  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(cachedPrefs));
  } catch {
    // 隐私模式或存储受限时静默忽略
  }
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
