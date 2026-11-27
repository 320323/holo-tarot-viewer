export type HoloMode = "cosmos" | "prism" | "aurora" | "gold" | "stardust" | "laser";

export type EdgeFinish = "gold" | "silver" | "rosegold" | "holo" | "obsidian";

export type StageTheme = "cosmos" | "aurora";

export type ModeIntensityMap = Partial<Record<HoloMode, number>>;

export interface Spring {
  value: number;
  target: number;
  velocity: number;
  stiffness: number;
  damping: number;
}

export interface SpringCollection {
  rx: Spring;
  ry: Spring;
  rz: Spring;
  px: Spring;
  py: Spring;
  floatY: Spring;
  scale: Spring;
  flipY: Spring;
  levitate: Spring;
}

export interface ThemePalette {
  h: number;
  s: number;
  accent1: string;
  accent2: string;
}

export interface HaloRgb {
  r: number;
  g: number;
  b: number;
  ar: number;
  ag: number;
  ab: number;
}

export interface ArtworkAnalysis {
  palette: ThemePalette;
  holoMask: string;
  goldMask: string;
}

/**
 * IndexedDB 持久化记录（v2 采用 Blob + 缩略图，兼容 v1 dataUrl，支持排序与单卡光效/卡边预设）
 */
export interface StoredCardRecord {
  id: string;
  name: string;
  createdAt: number;
  imageBlob?: Blob;
  thumbBlob?: Blob;
  /** 兼容旧版 v1 数据 */
  dataUrl?: string;
  order?: number;
  holoMode?: HoloMode;
  intensity?: number;
  modeIntensities?: ModeIntensityMap;
  edgeFinish?: EdgeFinish;
}

/**
 * 运行时卡片记录（持有已解析的 ObjectURL / 内置 URI）
 */
export interface CardRecord {
  id: string;
  name: string;
  imageUrl: string;
  thumbUrl: string;
  ownsImageObjectUrl: boolean;
  ownsThumbObjectUrl: boolean;
  createdAt: number;
  isBuiltin: boolean;
  order?: number;
  holoMode?: HoloMode;
  intensity?: number;
  modeIntensities?: ModeIntensityMap;
  edgeFinish?: EdgeFinish;
}

export interface DeckState {
  cards: CardRecord[];
  activeId: string;
}

export interface AppState {
  autoFloat: boolean;
  gyroEnabled: boolean;
  gyroActive: boolean;
  soundEnabled: boolean;
  zonedCoating: boolean;
  perCardPreset: boolean;
  holoMode: HoloMode;
  edgeFinish: EdgeFinish;
  stageTheme: StageTheme;
  spreadMode: boolean;
  pureMode: boolean;
  dockExpanded: boolean;
  isHovering: boolean;
  isLevitating: boolean;
  isFlipped: boolean;
  intensity: number;
  cardAspect: number;
  time: number;
  cursorNormX: number;
  cursorNormY: number;
  themePalette: ThemePalette;
  haloCurrent: HaloRgb;
  haloTarget: HaloRgb;
}

export interface SparkleEntry {
  el: HTMLDivElement;
  u: number;
  v: number;
}

export interface DomRefs {
  root: HTMLElement;
  cardScene: HTMLElement;
  cardRig: HTMLElement;
  cardImage: HTMLImageElement;
  cardBackImage: HTMLImageElement;
  cardNextLayer: HTMLElement;
  cardImageNext: HTMLImageElement;
  pixelSweepCanvas: HTMLCanvasElement;
  pixelSweepCtx: CanvasRenderingContext2D;
  sparklesLayer: HTMLElement;
  revealSweep: HTMLElement;
  modeTabs: HTMLElement;
  modeIndicator: HTMLElement;
  modeButtons: NodeListOf<HTMLButtonElement>;
  edgeSwatches: NodeListOf<HTMLButtonElement>;
  stagePills: NodeListOf<HTMLButtonElement>;
  btnZoned: HTMLButtonElement;
  btnToggleDeck: HTMLButtonElement;
  btnSpread: HTMLButtonElement;
  deckCountLabel: HTMLElement;
  deckDockWrap: HTMLElement;
  miniCardDock: HTMLElement;
  btnAutoFloat: HTMLButtonElement;
  btnGyro: HTMLButtonElement;
  btnGyroCalibrate: HTMLButtonElement;
  btnSound: HTMLButtonElement;
  btnPerCardPreset: HTMLButtonElement;
  btnRenameCurrent: HTMLButtonElement;
  btnDeleteCurrent: HTMLButtonElement;
  currentCardNameLabel: HTMLElement;
  btnExportBackup: HTMLButtonElement;
  btnImportBackup: HTMLButtonElement;
  backupFileInput: HTMLInputElement;
  renameModal: HTMLElement;
  renameInput: HTMLInputElement;
  btnRenameCancel: HTMLButtonElement;
  btnRenameConfirm: HTMLButtonElement;
  spreadOverlay: HTMLElement;
  spreadFan: HTMLElement;
  spreadCaption: HTMLElement;
  btnSpreadReveal: HTMLButtonElement;
  btnSpreadBlind: HTMLButtonElement;
  btnSpreadShuffle: HTMLButtonElement;
  btnSpreadClose: HTMLButtonElement;
  btnFlip: HTMLButtonElement;
  btnTune: HTMLButtonElement;
  tunePopover: HTMLElement;
  btnShare: HTMLButtonElement;
  sharePopover: HTMLElement;
  btnExportPoster: HTMLButtonElement;
  btnExportSwayVideo: HTMLButtonElement;
  btnExportFlipVideo: HTMLButtonElement;
  shareProgressWrap: HTMLElement;
  shareProgressBar: HTMLElement;
  shareProgressText: HTMLElement;
  btnCancelExport: HTMLButtonElement;
  btnPure: HTMLButtonElement;
  btnPureExit: HTMLButtonElement;
  btnUpload: HTMLButtonElement;
  fileInput: HTMLInputElement;
  intensitySlider: HTMLInputElement;
  intensityValue: HTMLElement;
  dropOverlay: HTMLElement;
  toastEl: HTMLElement;
  particleCanvas: HTMLCanvasElement;
}
