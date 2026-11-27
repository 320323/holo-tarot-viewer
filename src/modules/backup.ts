import type { EdgeFinish, HoloMode, ModeIntensityMap, StoredCardRecord } from "../types";
import { blobToDataUrl, processBackupDataUrl } from "./imageProcessor";
import {
  loadPreferences,
  sanitizeModeIntensities,
  savePreferences,
  type UserPreferences,
} from "./preferences";
import { dbGetAllCards, dbSaveCard, dbUpdateCardMeta } from "./storage";

const BACKUP_FORMAT = "holo-tarot-deck-backup";
const BACKUP_VERSION = 1;
const HIDE_BUILTIN_KEY = "holo_tarot_hide_builtin";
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

interface BackupCardItem {
  id: string;
  name: string;
  createdAt: number;
  order?: number;
  holoMode?: HoloMode;
  intensity?: number;
  modeIntensities?: ModeIntensityMap;
  edgeFinish?: EdgeFinish;
  imageDataUrl: string;
}

interface DeckBackupPayload {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  hideBuiltin?: boolean;
  preferences?: UserPreferences;
  cards: BackupCardItem[];
}

export interface BackupRestoreResult {
  added: number;
  updated: number;
  skipped: number;
  restoredPrefs: boolean;
}

function formatTimestampForFilename(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}`
  );
}

/**
 * 将本地 IndexedDB 中的所有自定义塔罗牌及偏好打包为单个 JSON 备份文件并触发下载
 */
export async function exportDeckBackup(): Promise<{ count: number }> {
  const storedCards = await dbGetAllCards();
  if (storedCards.length === 0) {
    return { count: 0 };
  }

  const backupCards: BackupCardItem[] = [];
  for (const card of storedCards) {
    let imageDataUrl = "";
    if (card.imageBlob) {
      imageDataUrl = await blobToDataUrl(card.imageBlob);
    } else if (card.dataUrl) {
      imageDataUrl = card.dataUrl;
    }
    if (!imageDataUrl) continue;

    backupCards.push({
      id: card.id,
      name: card.name,
      createdAt: card.createdAt,
      ...(card.order !== undefined ? { order: card.order } : {}),
      ...(card.holoMode !== undefined ? { holoMode: card.holoMode } : {}),
      ...(card.intensity !== undefined ? { intensity: card.intensity } : {}),
      ...(card.modeIntensities !== undefined ? { modeIntensities: card.modeIntensities } : {}),
      ...(card.edgeFinish !== undefined ? { edgeFinish: card.edgeFinish } : {}),
      imageDataUrl,
    });
  }

  if (backupCards.length === 0) {
    return { count: 0 };
  }

  let hideBuiltin = false;
  try {
    hideBuiltin = window.localStorage.getItem(HIDE_BUILTIN_KEY) === "1";
  } catch {
    hideBuiltin = false;
  }

  const payload: DeckBackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    hideBuiltin,
    preferences: loadPreferences(),
    cards: backupCards,
  };

  const jsonBlob = new Blob([JSON.stringify(payload)], { type: "application/json;charset=utf-8" });
  const downloadUrl = URL.createObjectURL(jsonBlob);
  try {
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `holo-tarot-deck-${formatTimestampForFilename(new Date())}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);
  }

  return { count: backupCards.length };
}

/**
 * 读取备份 JSON 文件并智能合并恢复至 IndexedDB（已存在的卡更新元数据，新卡重新生成 Blob 与缩略图）
 */
export async function restoreDeckBackupFile(file: File): Promise<BackupRestoreResult> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("invalid_json");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("invalid_format");
  }

  const data = parsed as Partial<DeckBackupPayload>;
  if (data.format !== BACKUP_FORMAT || !Array.isArray(data.cards)) {
    throw new Error("invalid_format");
  }

  const existingCards = await dbGetAllCards();
  const existingMap = new Map<string, StoredCardRecord>(existingCards.map((c) => [c.id, c]));

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (let i = 0; i < data.cards.length; i++) {
    const raw = data.cards[i] as Partial<BackupCardItem> | null;
    if (!raw || typeof raw.id !== "string" || typeof raw.imageDataUrl !== "string") {
      skipped++;
      continue;
    }

    const cleanName = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "自定义塔罗牌";
    const cleanOrder = typeof raw.order === "number" && Number.isFinite(raw.order) ? raw.order : undefined;
    const cleanMode =
      typeof raw.holoMode === "string" && VALID_MODES.has(raw.holoMode)
        ? (raw.holoMode as HoloMode)
        : undefined;
    const cleanIntensity =
      typeof raw.intensity === "number" && Number.isFinite(raw.intensity)
        ? Math.max(0, Math.min(100, Math.round(raw.intensity)))
        : undefined;
    const cleanModeIntensities = sanitizeModeIntensities(raw.modeIntensities);
    const cleanEdge =
      typeof raw.edgeFinish === "string" && VALID_EDGES.has(raw.edgeFinish)
        ? (raw.edgeFinish as EdgeFinish)
        : undefined;

    if (existingMap.has(raw.id)) {
      await dbUpdateCardMeta(raw.id, {
        name: cleanName,
        ...(cleanOrder !== undefined ? { order: cleanOrder } : {}),
        ...(cleanMode !== undefined ? { holoMode: cleanMode } : {}),
        ...(cleanIntensity !== undefined ? { intensity: cleanIntensity } : {}),
        ...(cleanModeIntensities !== undefined ? { modeIntensities: cleanModeIntensities } : {}),
        ...(cleanEdge !== undefined ? { edgeFinish: cleanEdge } : {}),
      });
      updated++;
      continue;
    }

    if (!raw.imageDataUrl.startsWith("data:image/")) {
      skipped++;
      continue;
    }

    try {
      const processed = await processBackupDataUrl(raw.imageDataUrl);
      await dbSaveCard({
        id: raw.id,
        name: cleanName,
        createdAt: typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now() + i,
        imageBlob: processed.imageBlob,
        thumbBlob: processed.thumbBlob,
        ...(cleanOrder !== undefined ? { order: cleanOrder } : {}),
        ...(cleanMode !== undefined ? { holoMode: cleanMode } : {}),
        ...(cleanIntensity !== undefined ? { intensity: cleanIntensity } : {}),
        ...(cleanModeIntensities !== undefined ? { modeIntensities: cleanModeIntensities } : {}),
        ...(cleanEdge !== undefined ? { edgeFinish: cleanEdge } : {}),
      });
      added++;
    } catch {
      skipped++;
    }
  }

  let restoredPrefs = false;
  if (data.preferences && typeof data.preferences === "object") {
    const patch: Partial<UserPreferences> = {};
    if (data.preferences.builtinMeta) {
      patch.builtinMeta = data.preferences.builtinMeta;
    }
    if (typeof data.preferences.perCardPreset === "boolean") {
      patch.perCardPreset = data.preferences.perCardPreset;
    }
    if (Object.keys(patch).length > 0) {
      savePreferences(patch);
      restoredPrefs = true;
    }
  }

  if (typeof data.hideBuiltin === "boolean" && (added > 0 || updated > 0 || existingCards.length > 0)) {
    try {
      if (data.hideBuiltin) {
        window.localStorage.setItem(HIDE_BUILTIN_KEY, "1");
      } else {
        window.localStorage.removeItem(HIDE_BUILTIN_KEY);
      }
    } catch {
      // 静默忽略
    }
  }

  return { added, updated, skipped, restoredPrefs };
}
