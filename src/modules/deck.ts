import { FALLBACK_DATA_URI } from "../assets/fallbackTarot";
import { BUILTIN_CARD_ID, deck, showToast, state, triggerRevealSweep } from "../state";
import type { CardRecord, DomRefs, EdgeFinish, HoloMode, ModeIntensityMap, StoredCardRecord } from "../types";
import { analyzeArtworkAndGenerateMasks, evictArtworkCache } from "./artwork";
import { migrateDataUrlToBlobs, processImportedImageFile } from "./imageProcessor";
import { updateCardSize } from "./physics";
import { loadPreferences, savePreferences } from "./preferences";
import { playCardSwitchSound } from "./sound";
import { dbDeleteCard, dbGetAllCards, dbSaveCard, dbSaveOrders, dbUpdateCardMeta } from "./storage";
import { cancelPixelSweep, startPixelSweepTransition, type SweepIncomingPreset } from "./transition";

const HIDE_BUILTIN_KEY = "holo_tarot_hide_builtin";

const thumbElMap = new Map<string, HTMLDivElement>();
let addBtnEl: HTMLButtonElement | null = null;
let lastRenderedActiveId: string | null = null;
let selectRequestSeq = 0;
let unloadCleanupBound = false;

// 拖拽排序运行时状态
let draggingCardId: string | null = null;

// 控制层回调钩子（避免 deck <-> controls 循环依赖）
let onCardSelectedHook: ((card: CardRecord, deferStageVisuals: boolean) => SweepIncomingPreset) | null = null;
let onRenameRequestedHook: ((card: CardRecord) => void) | null = null;

// 防抖持久化单卡滑块光效强度，避免拖动时高频写 IndexedDB
let presetSaveTimer: number | undefined;

export function setOnCardSelected(fn: (card: CardRecord, deferStageVisuals: boolean) => SweepIncomingPreset): void {
  onCardSelectedHook = fn;
}

export function setOnRenameRequested(fn: (card: CardRecord) => void): void {
  onRenameRequestedHook = fn;
}

export function getActiveCard(): CardRecord | undefined {
  return deck.cards.find((c) => c.id === deck.activeId);
}

function isBuiltinHidden(): boolean {
  try {
    return window.localStorage.getItem(HIDE_BUILTIN_KEY) === "1";
  } catch {
    return false;
  }
}

function setBuiltinHidden(hidden: boolean): void {
  try {
    if (hidden) {
      window.localStorage.setItem(HIDE_BUILTIN_KEY, "1");
    } else {
      window.localStorage.removeItem(HIDE_BUILTIN_KEY);
    }
  } catch {
    // 隐私模式或禁用 storage 时静默忽略
  }
}

function createBuiltinCard(): CardRecord {
  const builtinMeta = loadPreferences().builtinMeta;
  return {
    id: BUILTIN_CARD_ID,
    name: builtinMeta?.name || "XVII · THE STAR",
    imageUrl: FALLBACK_DATA_URI,
    thumbUrl: FALLBACK_DATA_URI,
    ownsImageObjectUrl: false,
    ownsThumbObjectUrl: false,
    createdAt: 0,
    isBuiltin: true,
    order: builtinMeta?.order ?? -1,
    holoMode: builtinMeta?.holoMode,
    intensity: builtinMeta?.intensity,
    modeIntensities: builtinMeta?.modeIntensities ? { ...builtinMeta.modeIntensities } : undefined,
    edgeFinish: builtinMeta?.edgeFinish,
  };
}

function revokeCardUrls(card: CardRecord, delayImageRevokeMs = 0): void {
  if (card.ownsThumbObjectUrl) {
    URL.revokeObjectURL(card.thumbUrl);
    card.ownsThumbObjectUrl = false;
  }
  if (card.ownsImageObjectUrl) {
    const urlToRevoke = card.imageUrl;
    card.ownsImageObjectUrl = false;
    if (delayImageRevokeMs > 0) {
      window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), delayImageRevokeMs);
    } else {
      URL.revokeObjectURL(urlToRevoke);
    }
  }
}

function bindUnloadCleanup(): void {
  if (unloadCleanupBound) return;
  unloadCleanupBound = true;
  window.addEventListener("beforeunload", () => {
    for (const card of deck.cards) {
      revokeCardUrls(card, 0);
    }
  });
}

function ensureAddButton(dom: DomRefs): HTMLButtonElement {
  if (addBtnEl) return addBtnEl;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "deck-add-btn";
  btn.title = "导入新塔罗牌（支持多选）";
  btn.innerHTML = `
    <span class="icon-box" aria-hidden="true">
      <svg class="icon-md" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
      </svg>
    </span>
  `;
  btn.addEventListener("click", () => dom.fileInput.click());
  addBtnEl = btn;
  return btn;
}

export function canDeleteCard(card: CardRecord): boolean {
  // 只有当仅剩最后一张内置示例卡时不允许删除，避免舞台空屏
  if (card.isBuiltin && deck.cards.length <= 1) return false;
  return true;
}

function clearAllDragIndicators(): void {
  for (const el of thumbElMap.values()) {
    el.classList.remove("dragging", "drag-over-before", "drag-over-after");
  }
}

function persistDeckOrder(): void {
  const customUpdates: Array<{ id: string; order: number }> = [];
  deck.cards.forEach((card, index) => {
    card.order = index;
    if (card.isBuiltin) {
      savePreferences({ builtinMeta: { order: index } });
    } else {
      customUpdates.push({ id: card.id, order: index });
    }
  });
  void dbSaveOrders(customUpdates);
}

function reorderDeckCard(dom: DomRefs, draggedId: string, targetId: string, insertAfter: boolean): void {
  const fromIdx = deck.cards.findIndex((c) => c.id === draggedId);
  const toIdx = deck.cards.findIndex((c) => c.id === targetId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

  const [moved] = deck.cards.splice(fromIdx, 1);
  let targetPos = deck.cards.findIndex((c) => c.id === targetId);
  if (targetPos === -1) {
    deck.cards.push(moved);
  } else {
    if (insertAfter) targetPos += 1;
    deck.cards.splice(targetPos, 0, moved);
  }

  renderDeckDock(dom);
  persistDeckOrder();
  showToast(dom, "已更新卡册排序", 1200);
}

function formatThumbTooltip(card: CardRecord): string {
  return `${card.name || "塔罗闪卡"}（双击或右键重命名 · 拖拽排序）`;
}

function createThumbElement(dom: DomRefs, card: CardRecord): HTMLDivElement {
  const item = document.createElement("div");
  item.className = `deck-thumb${card.id === deck.activeId ? " active" : ""}`;
  item.dataset.cardId = card.id;
  item.draggable = true;
  item.setAttribute("role", "option");
  item.setAttribute("aria-selected", card.id === deck.activeId ? "true" : "false");
  item.title = formatThumbTooltip(card);

  const thumbImg = document.createElement("img");
  thumbImg.src = card.thumbUrl;
  thumbImg.alt = card.name || "塔罗牌";
  thumbImg.decoding = "async";
  thumbImg.draggable = false;
  item.appendChild(thumbImg);

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "deck-thumb-del";
  delBtn.title = card.isBuiltin ? "隐藏示例塔罗牌" : "从卡册移除";
  delBtn.textContent = "×";
  delBtn.style.display = canDeleteCard(card) ? "" : "none";
  delBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    void deleteCardFromDeck(dom, card.id);
  });
  item.appendChild(delBtn);

  item.addEventListener("click", () => {
    if (deck.activeId === card.id) return;
    selectCardById(dom, card.id, true);
  });

  // 双击或右键打开重命名弹窗
  item.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    const latest = deck.cards.find((c) => c.id === card.id);
    if (latest) onRenameRequestedHook?.(latest);
  });

  item.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const latest = deck.cards.find((c) => c.id === card.id);
    if (latest) onRenameRequestedHook?.(latest);
  });

  // 缩略图内部拖拽排序（使用 text/plain，绝不触发外部文件拖拽遮罩）
  item.addEventListener("dragstart", (e) => {
    e.stopPropagation();
    draggingCardId = card.id;
    item.classList.add("dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", card.id);
    }
  });

  item.addEventListener("dragover", (e) => {
    if (!draggingCardId || draggingCardId === card.id) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = "move";
    }
    const rect = item.getBoundingClientRect();
    const insertAfter = e.clientX > rect.left + rect.width * 0.5;
    item.classList.toggle("drag-over-before", !insertAfter);
    item.classList.toggle("drag-over-after", insertAfter);
  });

  item.addEventListener("dragleave", () => {
    item.classList.remove("drag-over-before", "drag-over-after");
  });

  item.addEventListener("drop", (e) => {
    if (!draggingCardId || draggingCardId === card.id) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = item.getBoundingClientRect();
    const insertAfter = e.clientX > rect.left + rect.width * 0.5;
    const movedId = draggingCardId;
    draggingCardId = null;
    clearAllDragIndicators();
    reorderDeckCard(dom, movedId, card.id, insertAfter);
  });

  item.addEventListener("dragend", () => {
    draggingCardId = null;
    clearAllDragIndicators();
  });

  return item;
}

function syncDeleteButtonsVisibility(): void {
  for (const card of deck.cards) {
    const el = thumbElMap.get(card.id);
    if (!el) continue;
    const delBtn = el.querySelector<HTMLButtonElement>(".deck-thumb-del");
    if (delBtn) {
      delBtn.style.display = canDeleteCard(card) ? "" : "none";
    }
  }
}

// ==================== 增量同步激活态（O(1) 切换 class，不重建任何缩略图 DOM） ====================
export function syncActiveDeckThumb(dom: DomRefs): void {
  if (lastRenderedActiveId && lastRenderedActiveId !== deck.activeId) {
    const prevEl = thumbElMap.get(lastRenderedActiveId);
    if (prevEl) {
      prevEl.classList.remove("active");
      prevEl.setAttribute("aria-selected", "false");
    }
  }

  const nextEl = thumbElMap.get(deck.activeId);
  if (nextEl) {
    nextEl.classList.add("active");
    nextEl.setAttribute("aria-selected", "true");
    nextEl.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
  } else {
    renderDeckDock(dom);
  }
  lastRenderedActiveId = deck.activeId;
}

// ==================== 卡册结构增量渲染（新增/删除/排序/初始化时复用已有缩略图节点） ====================
export function renderDeckDock(dom: DomRefs): void {
  dom.deckCountLabel.textContent = String(deck.cards.length);
  const addBtn = ensureAddButton(dom);

  // 先确保 + 按钮已挂载到容器中，避免 insertBefore 引用未挂载节点抛 NotFoundError
  if (addBtn.parentElement !== dom.miniCardDock) {
    dom.miniCardDock.appendChild(addBtn);
  }

  const validIds = new Set(deck.cards.map((c) => c.id));
  for (const [id, el] of thumbElMap.entries()) {
    if (!validIds.has(id)) {
      el.remove();
      thumbElMap.delete(id);
    }
  }

  deck.cards.forEach((card, index) => {
    let el = thumbElMap.get(card.id);
    if (!el) {
      el = createThumbElement(dom, card);
      thumbElMap.set(card.id, el);
    }
    el.title = formatThumbTooltip(card);
    const img = el.querySelector("img");
    if (img) {
      img.alt = card.name || "塔罗牌";
    }
    const isActive = card.id === deck.activeId;
    el.classList.toggle("active", isActive);
    el.setAttribute("aria-selected", isActive ? "true" : "false");

    const currentAtIdx = dom.miniCardDock.children[index] ?? null;
    if (currentAtIdx !== el) {
      dom.miniCardDock.insertBefore(el, currentAtIdx || addBtn);
    }
  });

  if (dom.miniCardDock.lastElementChild !== addBtn) {
    dom.miniCardDock.appendChild(addBtn);
  }

  syncDeleteButtonsVisibility();
  lastRenderedActiveId = deck.activeId;

  const activeThumb = thumbElMap.get(deck.activeId);
  if (activeThumb) {
    activeThumb.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
  }
}

// ==================== 重命名卡片 & 单卡独立光效持久化 ====================
export async function renameCardById(dom: DomRefs, id: string, rawName: string): Promise<boolean> {
  const card = deck.cards.find((c) => c.id === id);
  if (!card) return false;

  const trimmed = rawName.trim().slice(0, 40);
  if (!trimmed) {
    showToast(dom, "卡片名称不能为空", 1500);
    return false;
  }

  card.name = trimmed;

  const thumbEl = thumbElMap.get(card.id);
  if (thumbEl) {
    thumbEl.title = formatThumbTooltip(card);
    const img = thumbEl.querySelector("img");
    if (img) img.alt = trimmed;
  }
  if (deck.activeId === card.id) {
    dom.currentCardNameLabel.textContent = trimmed;
  }

  if (card.isBuiltin) {
    savePreferences({ builtinMeta: { name: trimmed } });
  } else {
    await dbUpdateCardMeta(card.id, { name: trimmed });
  }

  showToast(dom, `已重命名为「${trimmed}」`, 1600);
  return true;
}

export function saveActiveCardPreset(
  patch: {
    holoMode?: HoloMode;
    intensity?: number;
    modeIntensities?: ModeIntensityMap;
    edgeFinish?: EdgeFinish;
  },
  debounce = false
): void {
  const card = getActiveCard();
  if (!card) return;

  if (patch.holoMode !== undefined) {
    card.holoMode = patch.holoMode;
  }
  if (patch.intensity !== undefined) {
    card.intensity = patch.intensity;
  }
  if (patch.modeIntensities !== undefined) {
    card.modeIntensities = { ...(card.modeIntensities ?? {}), ...patch.modeIntensities };
  }
  if (patch.edgeFinish !== undefined) {
    card.edgeFinish = patch.edgeFinish;
  }

  const commit = () => {
    const payload: {
      holoMode?: HoloMode;
      intensity?: number;
      modeIntensities?: ModeIntensityMap;
      edgeFinish?: EdgeFinish;
    } = {};
    if (card.holoMode !== undefined) payload.holoMode = card.holoMode;
    if (card.intensity !== undefined) payload.intensity = card.intensity;
    if (card.modeIntensities !== undefined) payload.modeIntensities = { ...card.modeIntensities };
    if (card.edgeFinish !== undefined) payload.edgeFinish = card.edgeFinish;

    if (card.isBuiltin) {
      savePreferences({ builtinMeta: payload });
    } else {
      void dbUpdateCardMeta(card.id, payload);
    }
  };

  window.clearTimeout(presetSaveTimer);
  if (debounce) {
    presetSaveTimer = window.setTimeout(commit, 220);
  } else {
    commit();
  }
}

export function selectCardById(
  dom: DomRefs,
  id: string,
  animate = true,
  customToast: string | null = null,
  options: { silentReveal?: boolean } = {}
): void {
  const target = deck.cards.find((c) => c.id === id);
  if (!target) return;

  deck.activeId = target.id;
  savePreferences({ activeCardId: target.id });
  syncActiveDeckThumb(dom);
  const incomingPreset = onCardSelectedHook?.(target, animate);

  const reqToken = ++selectRequestSeq;
  const preload = new Image();
  const onReady = () => {
    if (reqToken !== selectRequestSeq) return;
    if (animate) {
      playCardSwitchSound();
      startPixelSweepTransition(
        dom,
        target.imageUrl,
        preload,
        target.id,
        customToast || "已同步主题氛围光效",
        incomingPreset
      );
    } else {
      cancelPixelSweep(dom, false);
      if (preload.naturalWidth && preload.naturalHeight) {
        const rawAspect = preload.naturalWidth / preload.naturalHeight;
        state.cardAspect = Math.max(0.55, Math.min(1.2, rawAspect));
        updateCardSize(dom);
      }
      dom.cardImage.src = target.imageUrl;
      analyzeArtworkAndGenerateMasks(dom.root, dom.cardScene, preload, target.id);
      if (!options.silentReveal) {
        triggerRevealSweep(dom);
      }
    }
  };
  preload.onload = () => {
    if (typeof preload.decode === "function") {
      preload.decode().then(onReady).catch(onReady);
    } else {
      onReady();
    }
  };
  preload.onerror = () => {
    if (reqToken !== selectRequestSeq) return;
    showToast(dom, "图片加载失败");
  };
  preload.src = target.imageUrl;
}

export function stepDeckCard(dom: DomRefs, delta: number): void {
  if (deck.cards.length <= 1) return;
  const curIdx = deck.cards.findIndex((c) => c.id === deck.activeId);
  const nextIdx = (curIdx + delta + deck.cards.length) % deck.cards.length;
  selectCardById(dom, deck.cards[nextIdx].id, true);
}

export async function deleteCardFromDeck(dom: DomRefs, id: string): Promise<void> {
  const idx = deck.cards.findIndex((c) => c.id === id);
  if (idx === -1) return;

  const target = deck.cards[idx];
  if (!canDeleteCard(target)) return;

  const wasActive = deck.activeId === id;
  deck.cards.splice(idx, 1);
  evictArtworkCache(id);

  if (target.isBuiltin) {
    setBuiltinHidden(true);
  } else {
    await dbDeleteCard(id);
  }

  // 若正在展示被删卡，等待转场完成后再释放其主图 ObjectURL，避免转场中出现裂图
  revokeCardUrls(target, wasActive ? 2400 : 0);

  // 若所有自定义卡都已清空，自动恢复示例卡兜底，避免舞台空屏
  if (deck.cards.length === 0) {
    setBuiltinHidden(false);
    const fallback = createBuiltinCard();
    deck.cards.push(fallback);
    renderDeckDock(dom);
    selectCardById(dom, fallback.id, true, "已清空自定义卡，已恢复示例塔罗牌");
    return;
  }

  renderDeckDock(dom);

  if (wasActive) {
    const fallbackIdx = Math.min(idx, deck.cards.length - 1);
    const msg = target.isBuiltin ? "已隐藏示例塔罗牌" : "已从卡册移除";
    selectCardById(dom, deck.cards[fallbackIdx].id, true, msg);
  } else {
    showToast(dom, target.isBuiltin ? "已隐藏示例塔罗牌" : "已从卡册移除", 1800);
  }
}

function hydrateStoredCard(stored: StoredCardRecord): CardRecord | null {
  if (stored.imageBlob) {
    const imageUrl = URL.createObjectURL(stored.imageBlob);
    const hasThumb = !!stored.thumbBlob;
    const thumbUrl = stored.thumbBlob ? URL.createObjectURL(stored.thumbBlob) : imageUrl;
    return {
      id: stored.id,
      name: stored.name,
      imageUrl,
      thumbUrl,
      ownsImageObjectUrl: true,
      ownsThumbObjectUrl: hasThumb,
      createdAt: stored.createdAt,
      isBuiltin: false,
      order: stored.order,
      holoMode: stored.holoMode,
      intensity: stored.intensity,
      modeIntensities: stored.modeIntensities ? { ...stored.modeIntensities } : undefined,
      edgeFinish: stored.edgeFinish,
    };
  }

  if (stored.dataUrl) {
    return {
      id: stored.id,
      name: stored.name,
      imageUrl: stored.dataUrl,
      thumbUrl: stored.dataUrl,
      ownsImageObjectUrl: false,
      ownsThumbObjectUrl: false,
      createdAt: stored.createdAt,
      isBuiltin: false,
      order: stored.order,
      holoMode: stored.holoMode,
      intensity: stored.intensity,
      modeIntensities: stored.modeIntensities ? { ...stored.modeIntensities } : undefined,
      edgeFinish: stored.edgeFinish,
    };
  }

  return null;
}

function scheduleLegacyMigration(legacyRecords: StoredCardRecord[]): void {
  if (legacyRecords.length === 0) return;

  const runMigration = async () => {
    for (const oldRec of legacyRecords) {
      if (!oldRec.dataUrl) continue;
      try {
        const processed = await migrateDataUrlToBlobs(oldRec.dataUrl);
        await dbSaveCard({
          id: oldRec.id,
          name: oldRec.name,
          createdAt: oldRec.createdAt,
          imageBlob: processed.imageBlob,
          thumbBlob: processed.thumbBlob,
          order: oldRec.order,
          holoMode: oldRec.holoMode,
          intensity: oldRec.intensity,
          modeIntensities: oldRec.modeIntensities,
          edgeFinish: oldRec.edgeFinish,
        });
      } catch {
        // 单张迁移失败不影响正常展示
      }
    }
  };

  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(() => {
      void runMigration();
    });
  } else {
    globalThis.setTimeout(() => {
      void runMigration();
    }, 1500);
  }
}

export async function handleImportedFiles(dom: DomRefs, fileList: FileList | null): Promise<void> {
  const validFiles = Array.from(fileList || []).filter((f) => f && f.type.startsWith("image/"));
  if (validFiles.length === 0) {
    showToast(dom, "请导入有效的图片文件（JPG / PNG / WebP）");
    return;
  }

  const newlyAdded: CardRecord[] = [];
  const maxOrder = deck.cards.reduce((max, c) => Math.max(max, c.order ?? 0), 0);

  for (let i = 0; i < validFiles.length; i++) {
    const file = validFiles[i];
    try {
      const processed = await processImportedImageFile(file);
      const id = `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${i}`;
      const name = file.name.replace(/\.[^.]+$/, "") || "自定义塔罗牌";
      const createdAt = Date.now() + i;
      const order = maxOrder + i + 1;

      const stored: StoredCardRecord = {
        id,
        name,
        createdAt,
        imageBlob: processed.imageBlob,
        thumbBlob: processed.thumbBlob,
        order,
      };
      await dbSaveCard(stored);

      const record: CardRecord = {
        id,
        name,
        imageUrl: URL.createObjectURL(processed.imageBlob),
        thumbUrl: URL.createObjectURL(processed.thumbBlob),
        ownsImageObjectUrl: true,
        ownsThumbObjectUrl: true,
        createdAt,
        isBuiltin: false,
        order,
      };
      deck.cards.push(record);
      newlyAdded.push(record);
    } catch {
      // 忽略单张读取失败的文件
    }
  }

  if (newlyAdded.length === 0) {
    showToast(dom, "图片读取失败，请尝试其他图片");
    return;
  }

  // 若卡册处于折叠态且已有多张卡，自动展开方便查看
  if (!state.dockExpanded && deck.cards.length > 1) {
    state.dockExpanded = true;
    dom.deckDockWrap.classList.remove("collapsed");
    dom.btnToggleDeck.classList.add("active");
    savePreferences({ dockExpanded: true });
    updateCardSize(dom);
  }

  renderDeckDock(dom);

  const latest = newlyAdded[newlyAdded.length - 1];
  const msg =
    newlyAdded.length > 1
      ? `已导入 ${newlyAdded.length} 张塔罗牌并保存到本地卡册`
      : "已导入新塔罗牌并同步主题光效";
  selectCardById(dom, latest.id, true, msg);
}

function sortDeckCards(cards: CardRecord[]): CardRecord[] {
  return cards.sort((a, b) => {
    const orderDiff = (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER);
    if (orderDiff !== 0) return orderDiff;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

// 从 IndexedDB 完整重载卡册（供首次初始化与备份恢复复用）
export async function reloadDeckFromStorage(
  dom: DomRefs,
  options: { animate?: boolean; customToast?: string | null; preferLatest?: boolean } = {}
): Promise<number> {
  const oldCards = deck.cards.slice();

  const savedRaw = await dbGetAllCards();
  const legacyToMigrate: StoredCardRecord[] = [];
  const hydratedSaved: CardRecord[] = [];

  for (const item of savedRaw) {
    const card = hydrateStoredCard(item);
    if (card) {
      hydratedSaved.push(card);
      if (!item.imageBlob && item.dataUrl) {
        legacyToMigrate.push(item);
      }
    }
  }

  const hideBuiltin = isBuiltinHidden();
  let nextCards: CardRecord[];
  if (hydratedSaved.length === 0) {
    if (hideBuiltin) setBuiltinHidden(false);
    nextCards = [createBuiltinCard()];
  } else if (hideBuiltin) {
    nextCards = sortDeckCards(hydratedSaved);
  } else {
    nextCards = sortDeckCards([createBuiltinCard(), ...hydratedSaved]);
  }

  // 清除旧缩略图节点与旧 ObjectURL（主图延迟释放防止与转场冲突）
  for (const el of thumbElMap.values()) {
    el.remove();
  }
  thumbElMap.clear();
  lastRenderedActiveId = null;

  deck.cards = nextCards;
  renderDeckDock(dom);

  const prefs = loadPreferences();
  const rememberedCard = !options.preferLatest && prefs.activeCardId
    ? deck.cards.find((c) => c.id === prefs.activeCardId)
    : undefined;
  const initialCard =
    rememberedCard ?? (hydratedSaved.length > 0 ? deck.cards[deck.cards.length - 1] : deck.cards[0]);
  selectCardById(dom, initialCard.id, options.animate ?? false, options.customToast ?? null);

  for (const oldCard of oldCards) {
    revokeCardUrls(oldCard, options.animate ? 2400 : 500);
  }

  scheduleLegacyMigration(legacyToMigrate);
  return hydratedSaved.length;
}

// 初始化本地默认卡 + 从 IndexedDB 恢复用户收藏卡册
export async function initDeckAndRestore(dom: DomRefs): Promise<void> {
  bindUnloadCleanup();
  const restoredCount = await reloadDeckFromStorage(dom, { animate: false });
  if (restoredCount > 0) {
    showToast(dom, `已从本地卡册恢复 ${restoredCount} 张典藏塔罗牌`, 2200);
  }
}
