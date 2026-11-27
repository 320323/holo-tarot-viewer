import type { AppState, DeckState, DomRefs, Spring, SpringCollection } from "./types";

export const BUILTIN_CARD_ID = "__builtin_star_xvii__";

// ==================== 弹簧物理工具函数 ====================
export function createSpring(initial: number, stiffness: number, damping: number): Spring {
  return { value: initial, target: initial, velocity: 0, stiffness, damping };
}

export function stepSpring(s: Spring, dt: number): number {
  const force = (s.target - s.value) * s.stiffness;
  s.velocity += force * dt;
  s.velocity *= Math.exp(-s.damping * dt);
  s.value += s.velocity * dt;
  return s.value;
}

// ==================== 应用全局状态 ====================
export const state: AppState = {
  autoFloat: true,
  gyroEnabled: false,
  gyroActive: false,
  soundEnabled: false,
  zonedCoating: true,
  perCardPreset: true,
  holoMode: "cosmos",
  edgeFinish: "gold",
  stageTheme: "cosmos",
  spreadMode: false,
  pureMode: false,
  dockExpanded: true,
  isHovering: false,
  isLevitating: false,
  isFlipped: false,
  intensity: 0.75,
  cardAspect: 2 / 3,
  time: 0,
  cursorNormX: 0,
  cursorNormY: 0,
  themePalette: {
    h: 222,
    s: 68,
    accent1: "#6ee7ff",
    accent2: "#b4a0ff",
  },
  haloCurrent: { r: 46, g: 102, b: 215, ar: 236, ag: 196, ab: 112 },
  haloTarget: { r: 46, g: 102, b: 215, ar: 236, ag: 196, ab: 112 },
};

// ==================== 物理弹簧集合 ====================
export const springs: SpringCollection = {
  rx: createSpring(0, 170, 18),
  ry: createSpring(0, 170, 18),
  rz: createSpring(0, 160, 18),
  px: createSpring(0.5, 190, 20),
  py: createSpring(0.5, 190, 20),
  floatY: createSpring(0, 90, 14),
  scale: createSpring(1, 180, 20),
  flipY: createSpring(0, 135, 16),
  levitate: createSpring(0, 150, 18),
};

// ==================== 多卡卡册状态 ====================
export const deck: DeckState = {
  cards: [],
  activeId: BUILTIN_CARD_ID,
};

// ==================== DOM 引用获取与轻量 UI 工具 ====================
function requireElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required DOM element #${id} not found`);
  }
  return el as T;
}

export function getDomRefs(): DomRefs {
  const pixelSweepCanvas = requireElement<HTMLCanvasElement>("pixelSweepCanvas");
  const pixelSweepCtx = pixelSweepCanvas.getContext("2d");
  if (!pixelSweepCtx) {
    throw new Error("Unable to acquire 2D context for #pixelSweepCanvas");
  }

  return {
    root: document.documentElement,
    cardScene: requireElement<HTMLElement>("cardScene"),
    cardRig: requireElement<HTMLElement>("cardRig"),
    cardImage: requireElement<HTMLImageElement>("cardImage"),
    cardBackImage: requireElement<HTMLImageElement>("cardBackImage"),
    cardNextLayer: requireElement<HTMLElement>("cardNextLayer"),
    cardImageNext: requireElement<HTMLImageElement>("cardImageNext"),
    pixelSweepCanvas,
    pixelSweepCtx,
    sparklesLayer: requireElement<HTMLElement>("sparklesLayer"),
    revealSweep: requireElement<HTMLElement>("revealSweep"),
    modeTabs: requireElement<HTMLElement>("modeTabs"),
    modeIndicator: requireElement<HTMLElement>("modeIndicator"),
    modeButtons: document.querySelectorAll<HTMLButtonElement>(".mode-tab"),
    edgeSwatches: document.querySelectorAll<HTMLButtonElement>(".edge-swatch"),
    stagePills: document.querySelectorAll<HTMLButtonElement>(".stage-pill"),
    btnZoned: requireElement<HTMLButtonElement>("btnZoned"),
    btnToggleDeck: requireElement<HTMLButtonElement>("btnToggleDeck"),
    btnSpread: requireElement<HTMLButtonElement>("btnSpread"),
    deckCountLabel: requireElement<HTMLElement>("deckCountLabel"),
    deckDockWrap: requireElement<HTMLElement>("deckDockWrap"),
    miniCardDock: requireElement<HTMLElement>("miniCardDock"),
    btnAutoFloat: requireElement<HTMLButtonElement>("btnAutoFloat"),
    btnGyro: requireElement<HTMLButtonElement>("btnGyro"),
    btnGyroCalibrate: requireElement<HTMLButtonElement>("btnGyroCalibrate"),
    btnSound: requireElement<HTMLButtonElement>("btnSound"),
    btnPerCardPreset: requireElement<HTMLButtonElement>("btnPerCardPreset"),
    btnRenameCurrent: requireElement<HTMLButtonElement>("btnRenameCurrent"),
    btnDeleteCurrent: requireElement<HTMLButtonElement>("btnDeleteCurrent"),
    currentCardNameLabel: requireElement<HTMLElement>("currentCardNameLabel"),
    btnExportBackup: requireElement<HTMLButtonElement>("btnExportBackup"),
    btnImportBackup: requireElement<HTMLButtonElement>("btnImportBackup"),
    backupFileInput: requireElement<HTMLInputElement>("backupFileInput"),
    renameModal: requireElement<HTMLElement>("renameModal"),
    renameInput: requireElement<HTMLInputElement>("renameInput"),
    btnRenameCancel: requireElement<HTMLButtonElement>("btnRenameCancel"),
    btnRenameConfirm: requireElement<HTMLButtonElement>("btnRenameConfirm"),
    spreadOverlay: requireElement<HTMLElement>("spreadOverlay"),
    spreadFan: requireElement<HTMLElement>("spreadFan"),
    spreadCaption: requireElement<HTMLElement>("spreadCaption"),
    btnSpreadReveal: requireElement<HTMLButtonElement>("btnSpreadReveal"),
    btnSpreadBlind: requireElement<HTMLButtonElement>("btnSpreadBlind"),
    btnSpreadShuffle: requireElement<HTMLButtonElement>("btnSpreadShuffle"),
    btnSpreadClose: requireElement<HTMLButtonElement>("btnSpreadClose"),
    btnFlip: requireElement<HTMLButtonElement>("btnFlip"),
    btnTune: requireElement<HTMLButtonElement>("btnTune"),
    tunePopover: requireElement<HTMLElement>("tunePopover"),
    btnShare: requireElement<HTMLButtonElement>("btnShare"),
    sharePopover: requireElement<HTMLElement>("sharePopover"),
    btnExportPoster: requireElement<HTMLButtonElement>("btnExportPoster"),
    btnExportSwayVideo: requireElement<HTMLButtonElement>("btnExportSwayVideo"),
    btnExportFlipVideo: requireElement<HTMLButtonElement>("btnExportFlipVideo"),
    shareProgressWrap: requireElement<HTMLElement>("shareProgressWrap"),
    shareProgressBar: requireElement<HTMLElement>("shareProgressBar"),
    shareProgressText: requireElement<HTMLElement>("shareProgressText"),
    btnCancelExport: requireElement<HTMLButtonElement>("btnCancelExport"),
    btnPure: requireElement<HTMLButtonElement>("btnPure"),
    btnPureExit: requireElement<HTMLButtonElement>("btnPureExit"),
    btnUpload: requireElement<HTMLButtonElement>("btnUpload"),
    fileInput: requireElement<HTMLInputElement>("fileInput"),
    intensitySlider: requireElement<HTMLInputElement>("intensitySlider"),
    intensityValue: requireElement<HTMLElement>("intensityValue"),
    dropOverlay: requireElement<HTMLElement>("dropOverlay"),
    toastEl: requireElement<HTMLElement>("toast"),
    particleCanvas: requireElement<HTMLCanvasElement>("particleCanvas"),
  };
}

let toastTimer: number | undefined;

export function showToast(dom: DomRefs, msg: string, duration = 2000): void {
  dom.toastEl.textContent = msg;
  dom.toastEl.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    dom.toastEl.classList.remove("show");
  }, duration);
}

export function triggerRevealSweep(dom: DomRefs): void {
  dom.revealSweep.classList.remove("play");
  void dom.revealSweep.offsetWidth;
  dom.revealSweep.classList.add("play");
}
