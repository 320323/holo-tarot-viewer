import "@fontsource/cinzel/600.css";
import "@fontsource/cinzel/700.css";
import "./styles/tokens.css";
import "./styles/stage.css";
import "./styles/holo.css";
import "./styles/ui.css";

import cardBackUrl from "./assets/card-back.jpg";
import { getDomRefs } from "./state";
import { initCardBackArtwork } from "./modules/artwork";
import { initPrismTextures } from "./modules/prismTextures";
import { initSparkles, startAnimationLoop, updateCardSize } from "./modules/physics";
import { createParticleSystem } from "./modules/particles";
import { initDeckAndRestore } from "./modules/deck";
import { bindControls, updateModeIndicator } from "./modules/controls";
import { bindSpreadControls, isSpreadOpen, layoutSpreadCards } from "./modules/spread";

function bootstrap(): void {
  const dom = getDomRefs();
  const particleSystem = createParticleSystem(dom.particleCanvas);

  initPrismTextures(dom.cardScene);
  initCardBackArtwork(dom.cardScene, dom.cardBackImage, cardBackUrl);
  initSparkles(dom);
  particleSystem.resize();
  particleSystem.init();
  updateCardSize(dom);
  bindControls(dom);
  bindSpreadControls(dom, cardBackUrl);

  const handleViewportChange = () => {
    updateCardSize(dom);
    particleSystem.resize();
    if (isSpreadOpen()) {
      layoutSpreadCards(dom);
    }
    const activeBtn = dom.modeTabs.querySelector<HTMLElement>(".mode-tab.active");
    updateModeIndicator(dom, activeBtn);
  };

  window.addEventListener("resize", handleViewportChange);
  window.addEventListener("orientationchange", () => {
    window.setTimeout(handleViewportChange, 120);
  });
  window.visualViewport?.addEventListener("resize", handleViewportChange);

  const syncActiveTab = () => {
    const activeBtn = dom.modeTabs.querySelector<HTMLElement>(".mode-tab.active");
    updateModeIndicator(dom, activeBtn);
  };
  requestAnimationFrame(syncActiveTab);
  if (document.fonts && document.fonts.ready) {
    void document.fonts.ready.then(syncActiveTab);
  }

  // 初始化内置卡并从 IndexedDB 恢复用户多卡收藏
  void initDeckAndRestore(dom);
  startAnimationLoop(dom, particleSystem.render);
}

bootstrap();
