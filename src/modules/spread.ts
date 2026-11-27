import { deck, showToast, springs, state } from "../state";
import type { CardRecord, DomRefs } from "../types";
import { selectCardById } from "./deck";
import { playModeTapSound, playShuffleSound } from "./sound";

type SpreadViewMode = "reveal" | "blind";

interface SlotMetrics {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
}

const spreadState: {
  open: boolean;
  mode: SpreadViewMode;
  cards: CardRecord[];
  cardEls: HTMLDivElement[];
  slots: SlotMetrics[];
  hoveredIdx: number;
  panOffset: number;
  backImageUrl: string;
  shuffleTimer: number | undefined;
  pendingBlindReveal: boolean;
} = {
  open: false,
  mode: "reveal",
  cards: [],
  cardEls: [],
  slots: [],
  hoveredIdx: -1,
  panOffset: 0,
  backImageUrl: "",
  shuffleTimer: undefined,
  pendingBlindReveal: false,
};

export function isSpreadOpen(): boolean {
  return spreadState.open;
}

export function consumePendingBlindReveal(): boolean {
  if (!spreadState.pendingBlindReveal) return false;
  spreadState.pendingBlindReveal = false;
  return true;
}

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function isCoarsePointer(): boolean {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

function updateCaption(dom: DomRefs): void {
  const coarse = isCoarsePointer();
  if (spreadState.hoveredIdx >= 0 && spreadState.hoveredIdx < spreadState.cards.length) {
    const card = spreadState.cards[spreadState.hoveredIdx];
    if (spreadState.mode === "blind") {
      dom.spreadCaption.textContent = `命运之牌 #${spreadState.hoveredIdx + 1} · ${coarse ? "轻点抽取并揭示" : "点击抽取并揭示"}`;
    } else {
      dom.spreadCaption.textContent = `${card.name || "塔罗闪卡"} · ${coarse ? "轻点精赏" : "点击精赏"}`;
    }
    return;
  }

  if (spreadState.cards.length <= 1) {
    dom.spreadCaption.textContent = "导入更多塔罗牌可体验完整扇形牌阵";
  } else if (spreadState.mode === "blind") {
    dom.spreadCaption.textContent = coarse
      ? `已洗牌 ${spreadState.cards.length} 张 · 滑动感应，轻点盲抽`
      : `已洗牌 ${spreadState.cards.length} 张 · 悬停感应，点击盲抽一张`;
  } else {
    dom.spreadCaption.textContent = coarse
      ? `共 ${spreadState.cards.length} 张典藏塔罗 · 滑动展开，轻点选牌`
      : `共 ${spreadState.cards.length} 张典藏塔罗 · 悬停展开，点击选牌`;
  }
}

export function layoutSpreadCards(dom: DomRefs): void {
  const n = spreadState.cardEls.length;
  if (n === 0) {
    spreadState.slots = [];
    return;
  }

  const isNarrow = window.innerWidth < 640;
  const availW = Math.max(isNarrow ? 220 : 300, dom.spreadFan.clientWidth - (isNarrow ? 76 : 140));
  const maxStepX = isNarrow ? (n <= 4 ? 76 : n <= 7 ? 56 : 44) : n <= 5 ? 116 : n <= 9 ? 92 : 76;
  const minStepX = isNarrow ? 34 : 48;
  const stepX = n <= 1 ? 0 : Math.min(maxStepX, Math.max(minStepX, availW / Math.max(2.2, n - 0.5)));

  // 当卡数极多超出可视宽时允许滚轮微移焦点
  const totalWidth = stepX * Math.max(0, n - 1);
  const maxPanCards = totalWidth > availW ? ((totalWidth - availW) / 2) / Math.max(1, stepX) : 0;
  spreadState.panOffset = Math.max(-maxPanCards, Math.min(maxPanCards, spreadState.panOffset));

  const center = (n - 1) / 2 + spreadState.panOffset;
  const stepDeg = n <= 1 ? 0 : Math.min(8.2, 46 / Math.max(2, n - 1));
  const arcDrop = n <= 3 ? 8 : n <= 7 ? 6.5 : 4.2;
  const partShift = Math.min(46, Math.max(24, stepX * 0.52));

  const sampleEl = spreadState.cardEls[0];
  const cardW = sampleEl?.offsetWidth || 170;
  const cardH = sampleEl?.offsetHeight || 255;

  spreadState.slots = new Array<SlotMetrics>(n);

  for (let i = 0; i < n; i++) {
    const el = spreadState.cardEls[i];
    const rel = i - center;
    const baseX = rel * stepX;
    const baseY = rel * rel * arcDrop + 12;

    // 记录静止基准槽位（不随悬停抬升/避让改变，彻底消除边缘悬停高频抖动）
    spreadState.slots[i] = {
      x: baseX,
      y: baseY,
      halfW: cardW * 0.5,
      halfH: cardH * 0.5,
    };

    let x = baseX;
    let y = baseY;
    let rot = rel * stepDeg;
    let z = -Math.abs(rel) * 6;
    let scale = 1;
    let zIndex = 10 + i;

    const isHovered = i === spreadState.hoveredIdx;
    if (spreadState.hoveredIdx !== -1) {
      if (isHovered) {
        y -= 44;
        rot *= 0.14;
        z = 42;
        scale = 1.15;
        zIndex = 80;
      } else {
        const dist = i - spreadState.hoveredIdx;
        const dir = dist < 0 ? -1 : 1;
        const falloff = 1 / Math.max(1, Math.abs(dist) * 0.72);
        x += dir * partShift * falloff;
      }
    }

    el.classList.toggle("hovered", isHovered);
    el.style.zIndex = String(zIndex);
    el.style.setProperty("--fan-x", `${x.toFixed(1)}px`);
    el.style.setProperty("--fan-y", `${y.toFixed(1)}px`);
    el.style.setProperty("--fan-z", `${z.toFixed(1)}px`);
    el.style.setProperty("--fan-rot", `${rot.toFixed(2)}deg`);
    el.style.setProperty("--fan-scale", scale.toFixed(3));
  }

  updateCaption(dom);
}

/**
 * 基于静止槽位几何 + 滞回缓冲计算当前悬停卡牌：
 * 鼠标停留在牌边缘或下方时，即使卡牌向上浮起/左右避让也不会脱离命中区，彻底消灭反复跳动
 */
function resolveHoveredIndex(dom: DomRefs, clientX: number, clientY: number): number {
  const slots = spreadState.slots;
  const n = slots.length;
  if (n === 0) return -1;

  const fanRect = dom.spreadFan.getBoundingClientRect();
  const mx = clientX - (fanRect.left + fanRect.width * 0.5);
  const my = clientY - (fanRect.top + fanRect.height * 0.5);

  const cur = spreadState.hoveredIdx;

  // 若已有悬停卡，先检查鼠标是否仍在当前卡的宽容滞回区域内（涵盖浮起前后的完整高度与 ±10px 水平缓冲）
  if (cur >= 0 && cur < n) {
    const s = slots[cur];
    const leftBound = cur > 0 ? (slots[cur - 1].x + s.x) * 0.5 - 10 : s.x - s.halfW - 14;
    const rightBound = cur < n - 1 ? (s.x + slots[cur + 1].x) * 0.5 + 10 : s.x + s.halfW + 14;
    const topBound = s.y - s.halfH - 64;
    const bottomBound = s.y + s.halfH + 18;
    if (mx >= leftBound && mx <= rightBound && my >= topBound && my <= bottomBound) {
      return cur;
    }
  }

  // 在所有静止槽位中寻找最匹配的卡牌
  let bestIdx = -1;
  let bestDistX = Infinity;

  for (let i = 0; i < n; i++) {
    const s = slots[i];
    const topBound = s.y - s.halfH - 22;
    const bottomBound = s.y + s.halfH + 14;
    if (my < topBound || my > bottomBound) continue;

    const dx = Math.abs(mx - s.x);
    if (dx <= s.halfW + 6 && dx < bestDistX) {
      bestDistX = dx;
      bestIdx = i;
    }
  }

  return bestIdx;
}

function buildSpreadCards(dom: DomRefs): void {
  dom.spreadFan.innerHTML = "";
  spreadState.cardEls = [];
  spreadState.slots = [];
  spreadState.hoveredIdx = -1;

  spreadState.cards.forEach((card, index) => {
    const cardEl = document.createElement("div");
    cardEl.className = "spread-card";
    cardEl.dataset.spreadIndex = String(index);
    if (spreadState.mode === "reveal" && card.id === deck.activeId) {
      cardEl.classList.add("is-current");
    }

    const inner = document.createElement("div");
    inner.className = "spread-card-inner";

    const img = document.createElement("img");
    img.src = spreadState.mode === "blind" ? spreadState.backImageUrl : card.imageUrl;
    img.alt = spreadState.mode === "blind" ? "塔罗牌背" : card.name || "塔罗牌";
    img.decoding = "async";
    img.draggable = false;
    inner.appendChild(img);

    const sheen = document.createElement("div");
    sheen.className = "spread-card-sheen";
    inner.appendChild(sheen);

    cardEl.appendChild(inner);

    cardEl.addEventListener("click", (e) => {
      e.stopPropagation();
      selectFromSpread(dom, card);
    });

    dom.spreadFan.appendChild(cardEl);
    spreadState.cardEls.push(cardEl);
  });

  layoutSpreadCards(dom);
}

function selectFromSpread(dom: DomRefs, card: CardRecord): void {
  const wasBlind = spreadState.mode === "blind";
  closeSpread(dom);

  if (wasBlind) {
    playModeTapSound();
    // 盲抽仪式感：先背面朝上落在舞台中央，由用户亲手点击或按 F 翻面揭示
    spreadState.pendingBlindReveal = true;
    state.isFlipped = true;
    springs.flipY.value = 180;
    springs.flipY.target = 180;
    springs.flipY.velocity = 0;

    selectCardById(dom, card.id, false, null, { silentReveal: true });
    showToast(dom, "已抽中命运之牌 · 轻点或按 F 翻面揭示", 2600);
  } else {
    spreadState.pendingBlindReveal = false;
    if (state.isFlipped) {
      state.isFlipped = false;
      springs.flipY.target = 0;
    }
    const animateSwitch = card.id !== deck.activeId;
    selectCardById(dom, card.id, animateSwitch, card.name || "已切换塔罗牌");
  }
}

export function setSpreadMode(dom: DomRefs, mode: SpreadViewMode): void {
  spreadState.mode = mode;
  dom.btnSpreadReveal.classList.toggle("active", mode === "reveal");
  dom.btnSpreadBlind.classList.toggle("active", mode === "blind");

  if (mode === "blind") {
    spreadState.cards = fisherYatesShuffle(deck.cards);
  } else {
    spreadState.cards = deck.cards.slice();
  }
  spreadState.panOffset = 0;
  buildSpreadCards(dom);
}

export function shuffleSpread(dom: DomRefs): void {
  if (!spreadState.open || spreadState.cards.length <= 1) {
    showToast(dom, "至少需要 2 张塔罗牌才能洗牌", 1600);
    return;
  }

  window.clearTimeout(spreadState.shuffleTimer);
  spreadState.hoveredIdx = -1;
  playShuffleSound();
  spreadState.cardEls.forEach((el) => el.classList.add("shuffling"));

  spreadState.shuffleTimer = window.setTimeout(() => {
    spreadState.cards = fisherYatesShuffle(spreadState.cards);
    spreadState.panOffset = 0;
    buildSpreadCards(dom);
    // 先叠收在中心再一帧后扇形绽放
    spreadState.cardEls.forEach((el) => el.classList.add("shuffling"));
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        spreadState.cardEls.forEach((el) => el.classList.remove("shuffling"));
      });
    });
    showToast(dom, "已重新洗牌", 1300);
  }, 220);
}

export function openSpread(dom: DomRefs): void {
  if (spreadState.open) return;
  spreadState.open = true;
  state.spreadMode = true;
  spreadState.panOffset = 0;

  document.body.classList.add("spread-mode");
  dom.spreadOverlay.classList.add("open");
  dom.spreadOverlay.setAttribute("aria-hidden", "false");
  dom.btnSpread.classList.add("active");

  spreadState.cards = spreadState.mode === "blind" ? fisherYatesShuffle(deck.cards) : deck.cards.slice();
  buildSpreadCards(dom);
}

export function closeSpread(dom: DomRefs): void {
  if (!spreadState.open) return;
  spreadState.open = false;
  state.spreadMode = false;
  spreadState.hoveredIdx = -1;
  window.clearTimeout(spreadState.shuffleTimer);

  document.body.classList.remove("spread-mode");
  dom.spreadOverlay.classList.remove("open");
  dom.spreadOverlay.setAttribute("aria-hidden", "true");
  dom.btnSpread.classList.remove("active");
}

export function toggleSpread(dom: DomRefs): void {
  if (spreadState.open) {
    closeSpread(dom);
  } else {
    openSpread(dom);
  }
}

export function bindSpreadControls(dom: DomRefs, backImageUrl: string): void {
  spreadState.backImageUrl = backImageUrl;

  dom.btnSpreadReveal.addEventListener("click", () => {
    if (spreadState.mode !== "reveal") {
      setSpreadMode(dom, "reveal");
    }
  });

  dom.btnSpreadBlind.addEventListener("click", () => {
    if (spreadState.mode !== "blind") {
      playShuffleSound();
      setSpreadMode(dom, "blind");
      showToast(dom, "背面盲抽已洗牌 · 凭直觉选一张", 1800);
    }
  });

  dom.btnSpreadShuffle.addEventListener("click", () => shuffleSpread(dom));
  dom.btnSpreadClose.addEventListener("click", () => closeSpread(dom));

  let suppressNextClickUntil = 0;

  dom.spreadFan.addEventListener(
    "click",
    (e) => {
      if (performance.now() < suppressNextClickUntil) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true
  );

  // 手机端触摸滑动扇形牌阵：多卡时左右拖动平滑移动焦点，并实时高亮预览手指下方的卡牌
  const touchPan = {
    active: false,
    pointerId: -1,
    startX: 0,
    lastX: 0,
    moved: false,
  };

  dom.spreadFan.addEventListener("pointerdown", (e) => {
    if (!spreadState.open || e.pointerType !== "touch") return;
    touchPan.active = true;
    touchPan.pointerId = e.pointerId;
    touchPan.startX = e.clientX;
    touchPan.lastX = e.clientX;
    touchPan.moved = false;
  });

  // 在静止的 .spreadFan 容器上统一检测指针位置，彻底根治边缘悬停跳动
  dom.spreadFan.addEventListener("pointermove", (e) => {
    if (!spreadState.open) return;
    if (e.pointerType === "mouse") {
      const nextIdx = resolveHoveredIndex(dom, e.clientX, e.clientY);
      if (nextIdx !== spreadState.hoveredIdx) {
        spreadState.hoveredIdx = nextIdx;
        layoutSpreadCards(dom);
      }
      return;
    }

    if (touchPan.active && e.pointerId === touchPan.pointerId) {
      const dxTotal = e.clientX - touchPan.startX;
      const dxStep = e.clientX - touchPan.lastX;
      touchPan.lastX = e.clientX;

      if (Math.abs(dxTotal) > 10) {
        touchPan.moved = true;
      }

      if (touchPan.moved) {
        if (spreadState.cards.length > 4) {
          spreadState.panOffset -= dxStep * 0.016;
        }
        const nextIdx = resolveHoveredIndex(dom, e.clientX, e.clientY);
        spreadState.hoveredIdx = nextIdx;
        layoutSpreadCards(dom);
      }
    }
  });

  const endTouchPan = (e: PointerEvent) => {
    if (!touchPan.active || e.pointerId !== touchPan.pointerId) return;
    touchPan.active = false;
    if (touchPan.moved) {
      suppressNextClickUntil = performance.now() + 260;
    }
  };

  dom.spreadFan.addEventListener("pointerup", endTouchPan);
  dom.spreadFan.addEventListener("pointercancel", endTouchPan);

  dom.spreadFan.addEventListener("pointerleave", () => {
    if (!spreadState.open || spreadState.hoveredIdx === -1) return;
    spreadState.hoveredIdx = -1;
    layoutSpreadCards(dom);
  });

  // 多卡时支持滚轮轻滑扇面焦点
  dom.spreadFan.addEventListener(
    "wheel",
    (e) => {
      if (!spreadState.open || spreadState.cards.length <= 6) return;
      e.preventDefault();
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      spreadState.panOffset += delta * 0.008;
      layoutSpreadCards(dom);
    },
    { passive: false }
  );
}
