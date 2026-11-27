import { deck, showToast, springs, state, triggerRevealSweep } from "../state";
import type { CardRecord, DomRefs, EdgeFinish, HoloMode, StageTheme } from "../types";
import { exportDeckBackup, restoreDeckBackupFile } from "./backup";
import {
  cancelActiveExport,
  exportShowcasePoster,
  exportShowcaseVideo,
  isExportBusy,
  type VideoPreset,
} from "./exporter";
import {
  canDeleteCard,
  deleteCardFromDeck,
  getActiveCard,
  handleImportedFiles,
  reloadDeckFromStorage,
  renameCardById,
  saveActiveCardPreset,
  setOnCardSelected,
  setOnRenameRequested,
  stepDeckCard,
} from "./deck";
import {
  disableGyroscope,
  enableGyroscope,
  needsGyroscopePermission,
  recalibrateGyroscope,
} from "./gyroscope";
import { updateCardSize } from "./physics";
import { loadPreferences, prefersReducedMotion, savePreferences } from "./preferences";
import { playBlindRevealSound, playFlipSound, playModeTapSound } from "./sound";
import { closeSpread, consumePendingBlindReveal, isSpreadOpen, toggleSpread } from "./spread";
import { syncActiveSweepVisuals, type SweepIncomingPreset } from "./transition";

const MODE_LABELS: Record<HoloMode, string> = {
  cosmos: "星斑",
  prism: "棱镜",
  aurora: "极光",
  gold: "鎏金",
  stardust: "星沙",
  laser: "镭射",
};

const EDGE_LABELS: Record<EdgeFinish, string> = {
  gold: "香槟鎏金",
  silver: "冰川铂银",
  rosegold: "玫瑰鎏金",
  holo: "幻彩镭射",
  obsidian: "黑曜暗金",
};

const STAGE_LABELS: Record<StageTheme, string> = {
  cosmos: "深空星尘",
  aurora: "极夜流光",
};

const DEFAULT_INTENSITY_PCT = 75;

const HOTKEY_MODES: Record<string, HoloMode> = {
  "1": "cosmos",
  "2": "prism",
  "3": "aurora",
  "4": "gold",
  "5": "stardust",
  "6": "laser",
};

export function updateModeIndicator(dom: DomRefs, activeBtn: HTMLElement | null): void {
  if (!activeBtn) return;
  const tabRect = activeBtn.getBoundingClientRect();
  const groupRect = dom.modeTabs.getBoundingClientRect();
  dom.modeIndicator.style.width = `${tabRect.width}px`;
  dom.modeIndicator.style.transform = `translateX(${tabRect.left - groupRect.left}px)`;
}

function triggerHaptic(ms = 10): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(ms);
    }
  } catch {
    // 忽略不支持振动的浏览器
  }
}

export function bindControls(dom: DomRefs): void {
  // ==================== 统一 Pointer 交互：轻点翻面 vs 长按悬浮把玩 ====================
  function updateTiltFromPointer(clientX: number, clientY: number, wideViewport = false): void {
    let px: number;
    let py: number;
    if (wideViewport) {
      // 悬浮把玩时支持全视口范围的大幅度丝滑控角
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const cx = vw * 0.5;
      const cy = vh * 0.48;
      const spanX = Math.min(vw * 0.65, 560);
      const spanY = Math.min(vh * 0.65, 560);
      px = Math.max(0, Math.min(1, 0.5 + (clientX - cx) / spanX));
      py = Math.max(0, Math.min(1, 0.5 + (clientY - cy) / spanY));
    } else {
      const rect = dom.cardRig.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      px = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      py = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    }

    const maxY = wideViewport ? 50 : 44;
    const maxX = wideViewport ? 36 : 32;

    springs.px.target = px;
    springs.py.target = py;
    springs.ry.target = (px - 0.5) * maxY;
    springs.rx.target = (0.5 - py) * maxX;
    springs.rz.target = (px - 0.5) * (wideViewport ? -3.4 : -2.6);
  }

  const pointerCtx: {
    down: boolean;
    pointerId: number | null;
    downTime: number;
    downX: number;
    downY: number;
    holdTimer: number | undefined;
    didLevitate: boolean;
  } = {
    down: false,
    pointerId: null,
    downTime: 0,
    downX: 0,
    downY: 0,
    holdTimer: undefined,
    didLevitate: false,
  };

  function enterLevitation(): void {
    if (state.isLevitating) return;
    pointerCtx.didLevitate = true;
    state.isLevitating = true;
    springs.levitate.target = 1;
    dom.cardRig.classList.add("is-levitating");
    document.body.classList.add("is-levitating");
  }

  function exitLevitation(): void {
    state.isLevitating = false;
    springs.levitate.target = 0;
    dom.cardRig.classList.remove("is-levitating");
    document.body.classList.remove("is-levitating");

    if (!state.isHovering && !state.autoFloat && !state.gyroActive) {
      springs.rx.target = 0;
      springs.ry.target = 0;
      springs.rz.target = 0;
      springs.px.target = 0.5;
      springs.py.target = 0.5;
    }
  }

  function toggleFlip(): void {
    const wasFlipped = state.isFlipped;
    state.isFlipped = !state.isFlipped;
    springs.flipY.target = state.isFlipped ? 180 : 0;
    triggerHaptic(10);
    playFlipSound();

    if (wasFlipped && !state.isFlipped && consumePendingBlindReveal()) {
      const active = getActiveCard();
      window.setTimeout(() => {
        if (!state.isFlipped) {
          triggerRevealSweep(dom);
          playBlindRevealSound();
        }
      }, 260);
      if (active) {
        showToast(dom, `揭示：${active.name}`, 2400);
      }
    }
  }

  // 彻底禁止卡片区域触发浏览器原生 dragstart
  dom.cardRig.addEventListener("dragstart", (e) => e.preventDefault());
  dom.cardImage.addEventListener("dragstart", (e) => e.preventDefault());
  dom.cardBackImage.addEventListener("dragstart", (e) => e.preventDefault());
  dom.cardImageNext.addEventListener("dragstart", (e) => e.preventDefault());

  window.addEventListener("pointermove", (e) => {
    state.cursorNormX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    state.cursorNormY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  });

  dom.cardRig.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "mouse") {
      state.isHovering = true;
      if (!state.isLevitating) {
        springs.scale.target = state.pureMode ? 1.07 : 1.035;
        updateTiltFromPointer(e.clientX, e.clientY, false);
      }
    }
  });

  dom.cardRig.addEventListener("pointerleave", () => {
    state.isHovering = false;
    if (!state.isLevitating) {
      springs.scale.target = state.pureMode ? 1.05 : 1.0;
      if (!state.autoFloat) {
        springs.rx.target = 0;
        springs.ry.target = 0;
        springs.rz.target = 0;
        springs.px.target = 0.5;
        springs.py.target = 0.5;
      }
    }
  });

  dom.cardRig.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();

    pointerCtx.down = true;
    pointerCtx.pointerId = e.pointerId;
    pointerCtx.downTime = performance.now();
    pointerCtx.downX = e.clientX;
    pointerCtx.downY = e.clientY;
    pointerCtx.didLevitate = false;

    try {
      dom.cardRig.setPointerCapture(e.pointerId);
    } catch {
      // 忽略不支持 pointer capture 的设备
    }

    updateTiltFromPointer(e.clientX, e.clientY, false);

    window.clearTimeout(pointerCtx.holdTimer);
    pointerCtx.holdTimer = window.setTimeout(() => {
      if (pointerCtx.down) {
        enterLevitation();
      }
    }, 180);
  });

  dom.cardRig.addEventListener("pointermove", (e) => {
    if (pointerCtx.down && e.pointerId === pointerCtx.pointerId) {
      const dist = Math.hypot(e.clientX - pointerCtx.downX, e.clientY - pointerCtx.downY);
      if (!pointerCtx.didLevitate && dist > 8) {
        window.clearTimeout(pointerCtx.holdTimer);
        enterLevitation();
      }
      updateTiltFromPointer(e.clientX, e.clientY, state.isLevitating);
    } else if (e.pointerType === "mouse" && !pointerCtx.down) {
      state.isHovering = true;
      updateTiltFromPointer(e.clientX, e.clientY, false);
    }
  });

  function handlePointerEnd(e: PointerEvent, isCancel: boolean): void {
    if (!pointerCtx.down || e.pointerId !== pointerCtx.pointerId) return;

    window.clearTimeout(pointerCtx.holdTimer);
    pointerCtx.down = false;

    try {
      if (dom.cardRig.hasPointerCapture(e.pointerId)) {
        dom.cardRig.releasePointerCapture(e.pointerId);
      }
    } catch {
      // 忽略释放失败
    }

    const elapsed = performance.now() - pointerCtx.downTime;
    const dx = e.clientX - pointerCtx.downX;
    const dy = e.clientY - pointerCtx.downY;
    const dist = Math.hypot(dx, dy);
    const wasLevitating = pointerCtx.didLevitate || state.isLevitating;

    // 移动端快速横向轻划切卡（慢速拖拽仍保留 3D 悬浮把玩，互不冲突）
    const isQuickTouchSwipe =
      e.pointerType === "touch" &&
      !isCancel &&
      deck.cards.length > 1 &&
      elapsed < 280 &&
      Math.abs(dx) >= 64 &&
      Math.abs(dx) > Math.abs(dy) * 1.75;

    if (wasLevitating) {
      exitLevitation();
    }

    if (isQuickTouchSwipe) {
      triggerHaptic(12);
      stepDeckCard(dom, dx < 0 ? 1 : -1);
    } else if (!wasLevitating && !isCancel && elapsed < 260 && dist <= 10) {
      toggleFlip();
    }

    if (e.pointerType !== "mouse") {
      state.isHovering = false;
      springs.scale.target = state.pureMode ? 1.05 : 1.0;
      if (!state.autoFloat && !state.gyroActive) {
        springs.rx.target = 0;
        springs.ry.target = 0;
        springs.rz.target = 0;
        springs.px.target = 0.5;
        springs.py.target = 0.5;
      }
    }
  }

  dom.cardRig.addEventListener("pointerup", (e) => handlePointerEnd(e, false));
  dom.cardRig.addEventListener("pointercancel", (e) => handlePointerEnd(e, true));

  // 舞台空白区域触摸左右轻划也支持切卡（手机单手把玩更顺手）
  const stageSwipe = { active: false, pointerId: -1, startX: 0, startY: 0, startTime: 0 };
  dom.cardScene.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || e.target !== dom.cardScene || isSpreadOpen()) return;
    stageSwipe.active = true;
    stageSwipe.pointerId = e.pointerId;
    stageSwipe.startX = e.clientX;
    stageSwipe.startY = e.clientY;
    stageSwipe.startTime = performance.now();
  });

  dom.cardScene.addEventListener("pointerup", (e) => {
    if (!stageSwipe.active || e.pointerId !== stageSwipe.pointerId) return;
    stageSwipe.active = false;
    if (deck.cards.length <= 1 || isSpreadOpen()) return;
    const dx = e.clientX - stageSwipe.startX;
    const dy = e.clientY - stageSwipe.startY;
    const elapsed = performance.now() - stageSwipe.startTime;
    if (elapsed < 340 && Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      triggerHaptic(12);
      stepDeckCard(dom, dx < 0 ? 1 : -1);
    }
  });

  dom.cardScene.addEventListener("pointercancel", () => {
    stageSwipe.active = false;
  });

  // ==================== 控制台按钮与弹出式调光/晒卡面板绑定 ====================
  let tuneOpen = false;
  let shareOpen = false;

  function setTunePopover(open: boolean): void {
    if (open && shareOpen) setSharePopover(false);
    if (!open) disarmDeleteConfirm();
    else syncDeleteCurrentButton(getActiveCard());
    tuneOpen = open;
    dom.tunePopover.classList.toggle("open", open);
    dom.btnTune.classList.toggle("active", open);
    dom.btnTune.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function setSharePopover(open: boolean): void {
    if (open && tuneOpen) setTunePopover(false);
    shareOpen = open;
    dom.sharePopover.classList.toggle("open", open);
    dom.btnShare.classList.toggle("active", open);
    dom.btnShare.setAttribute("aria-expanded", open ? "true" : "false");
  }

  dom.btnTune.addEventListener("click", (e) => {
    e.stopPropagation();
    setTunePopover(!tuneOpen);
  });

  dom.tunePopover.addEventListener("click", (e) => {
    e.stopPropagation();
  });

  dom.btnShare.addEventListener("click", (e) => {
    e.stopPropagation();
    setSharePopover(!shareOpen);
  });

  dom.sharePopover.addEventListener("click", (e) => {
    e.stopPropagation();
  });

  document.addEventListener("pointerdown", (e) => {
    const target = e.target as Node | null;
    if (tuneOpen && target && !dom.tunePopover.contains(target) && !dom.btnTune.contains(target)) {
      setTunePopover(false);
    }
    if (
      shareOpen &&
      !isExportBusy() &&
      target &&
      !dom.sharePopover.contains(target) &&
      !dom.btnShare.contains(target)
    ) {
      setSharePopover(false);
    }
  });

  // 晒卡导出：高清展卡 PNG 海报 & 3D 全息短片录制
  function setExportButtonsDisabled(disabled: boolean): void {
    dom.btnExportPoster.disabled = disabled;
    dom.btnExportSwayVideo.disabled = disabled;
    dom.btnExportFlipVideo.disabled = disabled;
  }

  dom.btnExportPoster.addEventListener("click", async () => {
    if (isExportBusy()) return;
    setExportButtonsDisabled(true);
    try {
      await exportShowcasePoster(dom);
      setSharePopover(false);
      showToast(dom, "已导出 1080×1440 高清展卡海报", 2200);
    } catch {
      showToast(dom, "海报导出失败，请重试", 2000);
    } finally {
      setExportButtonsDisabled(false);
    }
  });

  async function runVideoExport(preset: VideoPreset): Promise<void> {
    if (isExportBusy()) return;
    setExportButtonsDisabled(true);
    dom.shareProgressWrap.classList.remove("hidden");
    dom.shareProgressBar.style.width = "0%";
    dom.shareProgressText.textContent = "正在渲染 0%";

    try {
      const res = await exportShowcaseVideo(dom, preset, (pct) => {
        dom.shareProgressBar.style.width = `${pct}%`;
        dom.shareProgressText.textContent = `正在渲染 ${pct}%`;
      });
      if (res.cancelled) {
        showToast(dom, "已取消短片录制", 1600);
      } else {
        setSharePopover(false);
        showToast(dom, `已导出展示短片（.${res.ext.toUpperCase()}）`, 2400);
      }
    } catch {
      showToast(dom, "当前浏览器暂不支持短片录制", 2200);
    } finally {
      dom.shareProgressWrap.classList.add("hidden");
      setExportButtonsDisabled(false);
    }
  }

  dom.btnExportSwayVideo.addEventListener("click", () => {
    void runVideoExport("sway");
  });

  dom.btnExportFlipVideo.addEventListener("click", () => {
    void runVideoExport("flip");
  });

  dom.btnCancelExport.addEventListener("click", () => {
    cancelActiveExport();
  });

  /**
   * 方案 B：按「单卡 × 每种光效」彻底独立解析光效强度（未调过的卡/模式回归默认 75%，互不串味）
   */
  function resolveIntensityPct(card: CardRecord | undefined, mode: HoloMode): number {
    if (state.perCardPreset) {
      const byMode = card?.modeIntensities?.[mode];
      if (byMode !== undefined) return byMode;
      // 兼容升级前存的旧单卡 intensity（仅在该卡当时所选模式下生效）
      if (card?.holoMode === mode && card.intensity !== undefined) {
        return card.intensity;
      }
      return DEFAULT_INTENSITY_PCT;
    }

    const globalByMode = loadPreferences().modeIntensities?.[mode];
    return globalByMode ?? DEFAULT_INTENSITY_PCT;
  }

  function applyHoloMode(
    mode: HoloMode,
    persist = true,
    feedback = true,
    applyToStage = true,
    syncModeIntensity = false
  ): void {
    state.holoMode = mode;
    let activeBtn: HTMLButtonElement | null = null;
    dom.modeButtons.forEach((b) => {
      const matched = b.dataset.mode === mode;
      b.classList.toggle("active", matched);
      if (matched) activeBtn = b;
    });
    if (activeBtn) {
      updateModeIndicator(dom, activeBtn);
    }
    if (applyToStage) {
      dom.cardRig.classList.remove(
        "mode-cosmos",
        "mode-prism",
        "mode-aurora",
        "mode-gold",
        "mode-stardust",
        "mode-laser"
      );
      dom.cardRig.classList.add(`mode-${mode}`);
    }

    let resolvedPct: number | undefined;
    if (syncModeIntensity) {
      resolvedPct = resolveIntensityPct(getActiveCard(), mode);
      applyIntensity(resolvedPct, false, false, false, applyToStage);
    }

    if (persist) {
      syncActiveSweepVisuals(dom, {
        mode,
        ...(resolvedPct !== undefined ? { intensity: resolvedPct / 100 } : {}),
      });
      savePreferences({ holoMode: mode });
      if (state.perCardPreset) {
        saveActiveCardPreset({ holoMode: mode }, false);
      }
    }
    if (feedback) {
      playModeTapSound();
      showToast(dom, MODE_LABELS[mode], 1200);
    }
  }

  function applyIntensity(
    rawVal: number,
    persist = true,
    feedback = false,
    debounceCardSave = false,
    applyToStage = true
  ): void {
    const val = Math.max(0, Math.min(100, Math.round(rawVal)));
    state.intensity = val / 100;
    dom.intensitySlider.value = String(val);
    dom.intensityValue.textContent = `${val}%`;
    dom.intensitySlider.style.setProperty("--slider-pct", `${val}%`);
    if (applyToStage) {
      dom.cardScene.style.setProperty("--intensity", state.intensity.toFixed(2));
    }
    if (persist) {
      const curMode = state.holoMode;
      syncActiveSweepVisuals(dom, { intensity: state.intensity });
      if (state.perCardPreset) {
        // 仅记在当前卡 × 当前光效下，绝不覆盖全局默认值以免串味到其他未调过的卡
        saveActiveCardPreset({ intensity: val, modeIntensities: { [curMode]: val } }, debounceCardSave);
      } else {
        savePreferences({ intensity: val, modeIntensities: { [curMode]: val } });
      }
    }
    if (feedback) {
      showToast(dom, `光效强度 ${val}%`, 1000);
    }
  }

  function applyStageTheme(stage: StageTheme, persist = true, feedback = false): void {
    state.stageTheme = stage;
    document.body.classList.remove("stage-cosmos", "stage-aurora");
    document.body.classList.add(`stage-${stage}`);
    dom.stagePills.forEach((btn) => {
      const matched = btn.dataset.stage === stage;
      btn.classList.toggle("active", matched);
      btn.setAttribute("aria-pressed", matched ? "true" : "false");
    });
    if (persist) {
      savePreferences({ stageTheme: stage });
    }
    if (feedback) {
      playModeTapSound();
      showToast(dom, `舞台 · ${STAGE_LABELS[stage]}`, 1300);
    }
  }

  function applyEdgeFinish(edge: EdgeFinish, persist = true, feedback = false, applyToStage = true): void {
    state.edgeFinish = edge;
    dom.edgeSwatches.forEach((btn) => {
      const matched = btn.dataset.edge === edge;
      btn.classList.toggle("active", matched);
      btn.setAttribute("aria-pressed", matched ? "true" : "false");
    });
    if (applyToStage) {
      dom.cardRig.classList.remove(
        "edge-gold",
        "edge-silver",
        "edge-rosegold",
        "edge-holo",
        "edge-obsidian"
      );
      dom.cardRig.classList.add(`edge-${edge}`);
    }
    if (persist) {
      syncActiveSweepVisuals(dom, { edgeFinish: edge });
      savePreferences({ edgeFinish: edge });
      if (state.perCardPreset) {
        saveActiveCardPreset({ edgeFinish: edge }, false);
      }
    }
    if (feedback) {
      playModeTapSound();
      showToast(dom, `卡边 · ${EDGE_LABELS[edge]}`, 1200);
    }
  }

  function applyZonedCoating(enabled: boolean, persist = true, feedback = false): void {
    state.zonedCoating = enabled;
    dom.cardRig.classList.toggle("zoned-off", !enabled);
    dom.btnZoned.classList.toggle("active", enabled);
    dom.btnZoned.setAttribute("aria-pressed", enabled ? "true" : "false");
    if (persist) {
      savePreferences({ zonedCoating: enabled });
    }
    if (feedback) {
      showToast(dom, enabled ? "分区护白 · 开" : "分区护白 · 关", 1400);
    }
  }

  function applyAutoFloat(enabled: boolean, persist = true, feedback = false): void {
    state.autoFloat = enabled;
    dom.btnAutoFloat.classList.toggle("active", enabled);
    dom.btnAutoFloat.setAttribute("aria-pressed", enabled ? "true" : "false");
    if (!enabled && !state.isHovering && !state.isLevitating && !state.gyroActive) {
      springs.rx.target = 0;
      springs.ry.target = 0;
      springs.rz.target = 0;
      springs.px.target = 0.5;
      springs.py.target = 0.5;
    }
    if (persist) {
      savePreferences({ autoFloat: enabled });
    }
    if (feedback) {
      showToast(dom, enabled ? "自动悬浮 · 开" : "自动悬浮 · 关", 1400);
    }
  }

  function syncGyroUi(enabled: boolean): void {
    dom.btnGyro.classList.toggle("active", enabled);
    dom.btnGyro.setAttribute("aria-pressed", enabled ? "true" : "false");
    dom.btnGyroCalibrate.classList.toggle("hidden", !enabled);
  }

  async function toggleGyroscope(enable: boolean, persist = true, feedback = true): Promise<void> {
    if (!enable) {
      disableGyroscope();
      syncGyroUi(false);
      if (persist) {
        savePreferences({ gyroEnabled: false });
      }
      if (!state.autoFloat && !state.isHovering && !state.isLevitating) {
        springs.rx.target = 0;
        springs.ry.target = 0;
        springs.rz.target = 0;
        springs.px.target = 0.5;
        springs.py.target = 0.5;
      }
      if (feedback) {
        showToast(dom, "陀螺仪体感 · 关", 1400);
      }
      return;
    }

    const res = await enableGyroscope(() => {
      syncGyroUi(false);
      if (persist) {
        savePreferences({ gyroEnabled: false });
      }
      if (feedback) {
        showToast(dom, "未检测到陀螺仪传感器（请在手机端开启）", 2600);
      }
    });

    if (!res.ok) {
      syncGyroUi(false);
      if (persist) {
        savePreferences({ gyroEnabled: false });
      }
      if (feedback) {
        if (res.reason === "insecure") {
          showToast(dom, "需在 HTTPS 页面下才能启用手机陀螺仪", 3000);
        } else if (res.reason === "denied") {
          showToast(dom, "未获得陀螺仪权限，可在系统浏览器设置中允许", 2800);
        } else {
          showToast(dom, "当前浏览器不支持陀螺仪传感器", 2400);
        }
      }
      return;
    }

    syncGyroUi(true);
    if (persist) {
      savePreferences({ gyroEnabled: true });
    }
    if (feedback) {
      triggerHaptic(10);
      showToast(dom, "陀螺仪体感 · 开（晃动手机感受流光）", 2200);
    }
  }

  function applySoundEnabled(enabled: boolean, persist = true, feedback = false): void {
    state.soundEnabled = enabled;
    dom.btnSound.classList.toggle("active", enabled);
    dom.btnSound.setAttribute("aria-pressed", enabled ? "true" : "false");
    if (persist) {
      savePreferences({ soundEnabled: enabled });
    }
    if (feedback) {
      if (enabled) playModeTapSound();
      showToast(dom, enabled ? "质感音效 · 开" : "质感音效 · 关", 1400);
    }
  }

  // 面板内当前卡片二次确认删除（移动端隐藏缩略图极小 ×，彻底防止误删）
  let deleteConfirmArmed = false;
  let deleteConfirmTimer: number | undefined;

  function disarmDeleteConfirm(): void {
    deleteConfirmArmed = false;
    window.clearTimeout(deleteConfirmTimer);
    deleteConfirmTimer = undefined;
    dom.btnDeleteCurrent.classList.remove("armed");
  }

  function syncDeleteCurrentButton(card: CardRecord | undefined): void {
    disarmDeleteConfirm();
    const allowed = !!card && canDeleteCard(card);
    dom.btnDeleteCurrent.disabled = !allowed;
    dom.btnDeleteCurrent.title = !card
      ? "暂无可删除卡片"
      : !allowed
        ? "仅剩最后一张示例卡，导入新卡后可移除"
        : card.isBuiltin
          ? "隐藏示例塔罗牌（点击两次确认）"
          : "从卡册移除当前塔罗牌（点击两次确认）";
  }

  function applyPerCardPresetToggle(enabled: boolean, persist = true, feedback = false): void {
    state.perCardPreset = enabled;
    dom.btnPerCardPreset.classList.toggle("active", enabled);
    dom.btnPerCardPreset.setAttribute("aria-pressed", enabled ? "true" : "false");
    if (persist) {
      savePreferences({ perCardPreset: enabled });
    }
    const active = getActiveCard();
    if (active) {
      if (enabled) {
        syncCardPresetToStage(active, false);
      } else {
        // 切回全局模式时，同步当前模式的全局强度
        applyIntensity(resolveIntensityPct(active, state.holoMode), false, false, false, true);
      }
    }
    if (feedback) {
      showToast(dom, enabled ? "单卡记光效 · 开" : "单卡记光效 · 关", 1400);
    }
  }

  function applyDockExpanded(expanded: boolean, persist = true): void {
    state.dockExpanded = expanded;
    dom.deckDockWrap.classList.toggle("collapsed", !expanded);
    dom.btnToggleDeck.classList.toggle("active", expanded);
    updateCardSize(dom);
    if (persist) {
      savePreferences({ dockExpanded: expanded });
    }
  }

  function syncCardPresetToStage(card: CardRecord, deferStageVisuals = false): SweepIncomingPreset {
    dom.currentCardNameLabel.textContent = card.name || "塔罗闪卡";
    syncDeleteCurrentButton(card);

    const nextMode = state.perCardPreset && card.holoMode ? card.holoMode : state.holoMode;
    const nextIntensityPct = resolveIntensityPct(card, nextMode);
    const nextEdge = state.perCardPreset && card.edgeFinish ? card.edgeFinish : state.edgeFinish;

    // 切卡带斜线转场时，先同步底部控件状态，但暂不修改旧卡底层的模式/强度/卡边，交由 #cardNextLayer 沿像素斜线显影后原子提交
    if (!deferStageVisuals || nextMode !== state.holoMode) {
      applyHoloMode(nextMode, false, false, !deferStageVisuals, false);
    }
    if (!deferStageVisuals || nextIntensityPct !== Math.round(state.intensity * 100)) {
      applyIntensity(nextIntensityPct, false, false, false, !deferStageVisuals);
    }
    if (!deferStageVisuals || nextEdge !== state.edgeFinish) {
      applyEdgeFinish(nextEdge, false, false, !deferStageVisuals);
    }

    return { mode: nextMode, intensity: nextIntensityPct / 100, edgeFinish: nextEdge };
  }

  // ==================== 卡片重命名极简玻璃态弹窗 ====================
  let renameTargetId: string | null = null;

  function isRenameModalOpen(): boolean {
    return dom.renameModal.classList.contains("open");
  }

  function openRenameModal(card: CardRecord): void {
    if (tuneOpen) setTunePopover(false);
    renameTargetId = card.id;
    dom.renameInput.value = card.name || "";
    dom.renameModal.classList.add("open");
    dom.renameModal.setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => {
      dom.renameInput.focus();
      dom.renameInput.select();
    });
  }

  function closeRenameModal(): void {
    renameTargetId = null;
    dom.renameModal.classList.remove("open");
    dom.renameModal.setAttribute("aria-hidden", "true");
    dom.renameInput.blur();
  }

  async function confirmRename(): Promise<void> {
    if (!renameTargetId) return;
    const ok = await renameCardById(dom, renameTargetId, dom.renameInput.value);
    if (ok) {
      closeRenameModal();
    } else {
      dom.renameInput.focus();
    }
  }

  dom.btnRenameCurrent.addEventListener("click", () => {
    const active = getActiveCard();
    if (active) openRenameModal(active);
  });

  dom.btnDeleteCurrent.addEventListener("click", () => {
    const active = getActiveCard();
    if (!active || !canDeleteCard(active)) return;
    if (!deleteConfirmArmed) {
      deleteConfirmArmed = true;
      dom.btnDeleteCurrent.classList.add("armed");
      triggerHaptic(10);
      window.clearTimeout(deleteConfirmTimer);
      deleteConfirmTimer = window.setTimeout(() => {
        disarmDeleteConfirm();
      }, 3000);
      return;
    }
    disarmDeleteConfirm();
    triggerHaptic(14);
    void deleteCardFromDeck(dom, active.id).then(() => {
      syncDeleteCurrentButton(getActiveCard());
    });
  });

  dom.btnRenameCancel.addEventListener("click", closeRenameModal);
  dom.btnRenameConfirm.addEventListener("click", () => {
    void confirmRename();
  });

  dom.renameModal.addEventListener("click", (e) => {
    if (e.target === dom.renameModal) {
      closeRenameModal();
    }
  });

  dom.renameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      void confirmRename();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeRenameModal();
    }
  });

  // 注册卡册切换与缩略图双击/右键重命名回调
  setOnCardSelected(syncCardPresetToStage);
  setOnRenameRequested(openRenameModal);

  // ==================== 卡册备份导出与恢复 ====================
  dom.btnExportBackup.addEventListener("click", async () => {
    setTunePopover(false);
    showToast(dom, "正在打包卡册备份...", 2000);
    try {
      const { count } = await exportDeckBackup();
      if (count === 0) {
        showToast(dom, "当前暂无自定义塔罗牌可导出", 2000);
      } else {
        showToast(dom, `已导出 ${count} 张塔罗牌备份`, 2400);
      }
    } catch {
      showToast(dom, "卡册备份导出失败", 2200);
    }
  });

  dom.btnImportBackup.addEventListener("click", () => {
    setTunePopover(false);
    dom.backupFileInput.click();
  });

  dom.backupFileInput.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    showToast(dom, "正在恢复卡册备份...", 2400);
    try {
      const res = await restoreDeckBackupFile(file);
      if (res.added === 0 && res.updated === 0) {
        showToast(dom, "备份文件中没有可恢复的塔罗牌", 2200);
        return;
      }

      // 同步备份中恢复的偏好开关
      const latestPrefs = loadPreferences();
      if (latestPrefs.perCardPreset !== undefined) {
        applyPerCardPresetToggle(latestPrefs.perCardPreset, false, false);
      }

      const summary =
        res.updated > 0
          ? `已恢复备份：新增 ${res.added} 张，更新 ${res.updated} 张`
          : `已从备份恢复 ${res.added} 张塔罗牌`;
      await reloadDeckFromStorage(dom, { animate: true, customToast: summary, preferLatest: res.added > 0 });
    } catch {
      showToast(dom, "备份文件格式无效，请选择导出的 JSON 文件", 2400);
    }
  });

  // 启动时恢复本地持久化的偏好设置（若未手动设置自动悬浮，则遵循系统 prefers-reduced-motion）
  const savedPrefs = loadPreferences();
  const initMode = savedPrefs.holoMode ?? "cosmos";
  applyStageTheme(savedPrefs.stageTheme ?? "cosmos", false, false);
  applyHoloMode(initMode, false, false, true, false);
  applyEdgeFinish(savedPrefs.edgeFinish ?? "gold", false, false);
  applyIntensity(savedPrefs.modeIntensities?.[initMode] ?? savedPrefs.intensity ?? DEFAULT_INTENSITY_PCT, false, false);
  applyZonedCoating(savedPrefs.zonedCoating ?? true, false, false);
  applyAutoFloat(savedPrefs.autoFloat ?? !prefersReducedMotion(), false, false);
  syncGyroUi(false);
  if (savedPrefs.gyroEnabled && !needsGyroscopePermission() && window.isSecureContext) {
    void toggleGyroscope(true, false, false);
  }
  applySoundEnabled(savedPrefs.soundEnabled ?? false, false, false);
  applyPerCardPresetToggle(savedPrefs.perCardPreset ?? true, false, false);
  applyDockExpanded(savedPrefs.dockExpanded ?? true, false);

  dom.modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.mode as HoloMode | undefined;
      if (!mode) return;
      applyHoloMode(mode, true, true, true, true);
    });
  });

  dom.edgeSwatches.forEach((btn) => {
    btn.addEventListener("click", () => {
      const edge = btn.dataset.edge as EdgeFinish | undefined;
      if (!edge) return;
      applyEdgeFinish(edge, true, true);
    });
  });

  dom.stagePills.forEach((btn) => {
    btn.addEventListener("click", () => {
      const stage = btn.dataset.stage as StageTheme | undefined;
      if (!stage) return;
      applyStageTheme(stage, true, true);
    });
  });

  dom.btnSpread.addEventListener("click", () => {
    if (tuneOpen) setTunePopover(false);
    if (shareOpen && !isExportBusy()) setSharePopover(false);
    if (state.pureMode) setPureMode(false);
    toggleSpread(dom);
  });

  dom.btnZoned.addEventListener("click", () => {
    applyZonedCoating(!state.zonedCoating, true, true);
  });

  dom.btnToggleDeck.addEventListener("click", () => {
    applyDockExpanded(!state.dockExpanded, true);
  });

  dom.btnAutoFloat.addEventListener("click", () => {
    applyAutoFloat(!state.autoFloat, true, true);
  });

  dom.btnGyro.addEventListener("click", () => {
    void toggleGyroscope(!state.gyroEnabled, true, true);
  });

  dom.btnGyroCalibrate.addEventListener("click", () => {
    recalibrateGyroscope();
    triggerHaptic(10);
    showToast(dom, "已将当前持握角度设为零点", 1600);
  });

  dom.btnSound.addEventListener("click", () => {
    applySoundEnabled(!state.soundEnabled, true, true);
  });

  dom.btnPerCardPreset.addEventListener("click", () => {
    applyPerCardPresetToggle(!state.perCardPreset, true, true);
  });

  dom.btnFlip.addEventListener("click", toggleFlip);

  function setPureMode(enable: boolean): void {
    if (state.pureMode === enable) return;
    if (enable && tuneOpen) setTunePopover(false);
    if (enable && shareOpen && !isExportBusy()) setSharePopover(false);
    if (enable && isSpreadOpen()) closeSpread(dom);
    state.pureMode = enable;
    document.body.classList.toggle("pure-mode", enable);
    springs.scale.target = enable ? 1.05 : 1.0;
    updateCardSize(dom);
    showToast(dom, enable ? "纯享模式" : "已退出纯享", 1400);
  }

  dom.btnPure.addEventListener("click", () => setPureMode(true));
  dom.btnPureExit.addEventListener("click", () => setPureMode(false));

  window.addEventListener("keydown", (e) => {
    if (isRenameModalOpen()) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRenameModal();
      }
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.key === "g" || e.key === "G") {
      e.preventDefault();
      if (tuneOpen) setTunePopover(false);
      if (state.pureMode) setPureMode(false);
      toggleSpread(dom);
    } else if (e.code === "Space" || e.key === "h" || e.key === "H") {
      e.preventDefault();
      setPureMode(!state.pureMode);
    } else if (e.key === "Escape") {
      if (tuneOpen) {
        setTunePopover(false);
      } else if (shareOpen && !isExportBusy()) {
        setSharePopover(false);
      } else if (isSpreadOpen()) {
        closeSpread(dom);
      } else if (state.pureMode) {
        setPureMode(false);
      }
    } else if (isSpreadOpen()) {
      return;
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      toggleFlip();
    } else if (HOTKEY_MODES[e.key]) {
      e.preventDefault();
      applyHoloMode(HOTKEY_MODES[e.key], true, true, true, true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      applyIntensity(Math.round(state.intensity * 100) + 5, true, true, false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      applyIntensity(Math.round(state.intensity * 100) - 5, true, true, false);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepDeckCard(dom, -1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      stepDeckCard(dom, 1);
    }
  });

  // 导入图片按钮（支持多选，每次重置 fileInput.value 以支持重复导入同一文件并重播动画）
  dom.btnUpload.addEventListener("click", () => dom.fileInput.click());
  dom.fileInput.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      void handleImportedFiles(dom, input.files);
    }
    dom.fileInput.value = "";
  });

  // 光效强度滑块 (0% - 100%)
  dom.intensitySlider.addEventListener("input", (e) => {
    const val = parseInt((e.target as HTMLInputElement).value, 10);
    applyIntensity(val, true, false, true);
  });

  // ==================== 严格外部文件拖拽检测（忽略页面内部任何拖动） ====================
  function isExternalFileDrag(e: DragEvent): boolean {
    return !!(
      e.dataTransfer &&
      e.dataTransfer.types &&
      Array.from(e.dataTransfer.types).includes("Files")
    );
  }

  let dragDepth = 0;

  window.addEventListener("dragenter", (e) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    dom.dropOverlay.classList.add("visible");
  });

  window.addEventListener("dragover", (e) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = "copy";
    }
  });

  window.addEventListener("dragleave", (e) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dom.dropOverlay.classList.remove("visible");
    }
  });

  window.addEventListener("drop", (e) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    dragDepth = 0;
    dom.dropOverlay.classList.remove("visible");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleImportedFiles(dom, e.dataTransfer.files);
    }
  });

  // 防止窗口失焦导致拖拽遮罩残留
  window.addEventListener("blur", () => {
    dragDepth = 0;
    dom.dropOverlay.classList.remove("visible");
  });
}
