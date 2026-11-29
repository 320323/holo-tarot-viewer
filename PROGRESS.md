# 全息塔罗闪卡预览器 · 项目进度与架构说明

## 技术栈与原则
- **技术栈**：Vite 6 + TypeScript + 纯 CSS（零 Tailwind、零外部 CDN，本地打包 `@fontsource/cinzel` 字体，支持完全离线运行）
- **核心原则**：任何优化与新功能开发都必须保持原有视觉特效与交互手感（3D 弹簧倾斜/翻转/长按悬浮、4 种全息光效、分区护白与烫金遮罩、主题色自适应牌背、斜线像素粒子切卡转场）不降级。

## 目录结构
- `index.html`：主页面结构与自适应星象牌背 SVG
- `src/main.ts`：启动入口
- `src/types.ts` / `src/state.ts`：全局类型定义、弹簧物理集合与 DOM 引用
- `src/assets/fallbackTarot.ts`：内置「XVII · 星星」矢量示例塔罗牌
- `src/styles/`：`tokens.css`（变量与重置）、`stage.css`（舞台与 3D 卡片）、`holo.css`（4 种全息层与星闪）、`ui.css`（卡册与底部控制台）
- `src/modules/`：
  - `artwork.ts`：36-bin 色相直方图主题色提取、护白/烫金遮罩生成与 `card.id` 缓存管理
  - `imageProcessor.ts`：导入图片分辨率限制（长边 <= 1600px）、WebP/JPEG Blob 编码与 160px 轻量缩略图生成
  - `storage.ts`：`HoloTarotDeckDB`（IndexedDB v2，Blob + 缩略图存储，向后兼容 v1 `dataUrl`，预留 `order` / `holoMode` / `intensity` 扩展字段）
  - `deck.ts`：增量卡册渲染、ObjectURL 生命周期释放、可隐藏内置示例卡与空卡册兜底恢复
  - `physics.ts`：9 组物理弹簧主循环、`.card-scene` 局部 CSS 变量更新、星闪 GPU 合成与后台标签页自动休眠
  - `prismTextures.ts`：碎钻棱镜程序化晶体切面与焦散闪片纹理
  - `transition.ts`：随机角落斜向像素粒子转场引擎
  - `particles.ts`：背景星尘视差粒子
  - `controls.ts`：Pointer 手势、控制台交互、快捷键与外部文件拖拽导入

## 迭代进度

### ✅ 阶段一：工程化迁移（已完成）
- 从单文件 HTML 迁移至 Vite + TypeScript + 纯 CSS 模块化架构
- 去除 Tailwind 与 Google Fonts CDN，实现离线可用与本地开发热更新

### ✅ 阶段二：性能与底层存储优化（已完成）
- **存储瘦身**：IndexedDB 升级至 v2，改用 `imageBlob` + `thumbBlob` 存储（导入大图自动缩放至长边 <= 1600px，缩略图宽 <= 160px），使用 `URL.createObjectURL` 并在删卡/卸载时自动释放防泄漏；自动在空闲时把旧版 v1 `dataUrl` 迁移为 Blob
- **缓存优化**：`artworkAnalysisCache` 缓存键由超长图片字符串改为 `card.id`，删卡同步清理缓存
- **渲染作用域收窄**：每帧更新的 ~20 个 3D/光学/投影 CSS 变量从 `:root` 下移至 `.card-scene`，避免每帧触发全文档样式重算
- **星闪与功耗优化**：移除 9 个星闪的 `filter: drop-shadow` 改为径向渐变光晕 + 直接写入 `transform/opacity` 走 GPU 合成；监听 `visibilitychange` 切后台自动暂停 `requestAnimationFrame`
- **卡册体验修复**：改为 DOM 增量更新（切卡 O(1) 切换 `active`，不再重建缩略图）；导入自定义牌后允许删除/隐藏内置示例卡，清空全部自定义卡时自动恢复示例卡兜底
- **阶段三字段预留**：IndexedDB 记录已预留 `order`、`holoMode`、`intensity` 字段

### 🚧 阶段三：新功能与体验升级（进行中）
- ✅ **基础体验收口**：`localStorage` 持久化偏好（全息模式、光效强度、分区护白、自动悬浮、卡册展开态与上次停留在哪张卡）；新增快捷键 `F` 翻面、`1-4` 切光效、`↑/↓` ±5% 调光效强度；支持 `prefers-reduced-motion` 与卡片键盘焦点（`tabindex="0"`）
- ✅ **典藏新牌背 + 独立烫金扫光**：内置高清深蓝星空鎏金星盘牌背图（`src/assets/card-back.jpg`），启动时一次性生成牌背专属烫金线稿遮罩（`--back-gold-mask`），翻面把玩时金色蕾丝、四向弯月与中央罗盘呈现锐利烫金扫光，暗蓝底保持哑光丝绒质感并叠加正面主题微光
- ✅ **卡册「典藏管理」升级**：
  - 缩略图拖拽排序（带左右插入鎏金提示线，单事务持久化至 IndexedDB 与内置卡元数据，不误触外部文件拖拽）
  - 单卡独立光效与卡边记忆（每张牌记住自己的全息模式、强度与卡边材质，切卡沿像素斜线无闪动同步显影；「调光」面板内提供「单卡记光效」开关）
  - 卡片重命名（缩略图双击 / 右键，或在「调光」面板点击当前卡名，弹出极简玻璃态重命名弹窗）
  - 整套卡册一键导出 / 恢复备份（`src/modules/backup.ts`，自包含 JSON 备份，支持非破坏性智能合并恢复）
- ✅ **展示效果升级（工艺材质 + 3D 扇形牌阵 + 摄影棚氛围舞台）**：
  - 新增 2 种全息工艺：「细闪星沙 (`stardust`)」（预解码 PNG 微米珠光颗粒干涉，零白闪）与「虹彩光栅 (`laser`)」（宽幅双层斜向全息衍射条纹），支持快捷键 `1-6`
  - **单卡 × 每种光效强度彻底独立记忆**：每张牌的 6 种光效各自记住专属强度（`modeIntensities`），未调过的卡或模式回归默认 75% 互不串味，支持 JSON 备份导入导出
  - 新增 5 种金属卡边材质切换（香槟鎏金 / 冰川铂银 / 玫瑰鎏金 / 幻彩镭射 / 黑曜暗金），联动 6 层实体卡边厚度切片与倒角亮边，支持单卡记住与备份
  - 保留 2 套零掉帧摄影棚舞台氛围（原版深空星尘 / 纯 GPU 合成的随卡面主色极夜流光幕布，彻底移除高开销实时 Canvas blur 滤镜）
  - 新增「3D 扇形牌阵与盲抽」视图（`src/modules/spread.ts`，快捷键 `G`）：静止槽位几何+滞回防抖彻底消除边缘悬停跳动，支持「正面展陈」「背面盲抽」「洗牌」动效、悬停浮起与相邻避让力学、盲抽背面落台后点击翻面揭示仪式扫光
  - 新增「一键晒卡导出」（`src/modules/exporter.ts`）：基于 WebGL 硬件透视 3D 投影 + MSAA & 亚像素抗锯齿（带 2D 双三角网格回退）的离屏摄影棚渲染管线，彻底消除倾斜透视底边锯齿，支持一键导出 `1080×1440` 高清典藏展卡 PNG 海报、4 秒无缝循环摇晃短片、5 秒正反翻面短片（自动优先 MP4，不支持时降级高码率 WebM，带实时进度条与取消）
  - 新增「移动端把玩与陀螺仪体感」（`src/modules/gyroscope.ts` + 响应式触控交互）：基于无万向节死锁的四元数相对姿态算法（解决真机竖直握持 `beta≈90°` 时欧拉角符号突变闪烁），支持 iOS 权限弹窗、横竖屏轴向自动映射、持握零点自适应与一键重校、单帧突变限速防抖；同步修复移动端 16-bit 深度缓冲 Z-fighting 与 `mix-blend-mode` 合成层闪烁（`isolation: isolate`、加大正背与切片 Z 间距、静态投影与非翻面隐藏对侧卡面），新增手机左右划切卡、微震动、扇形牌阵触摸拖移与防误删二次确认
  - 新增「轻量实体质感音效」（`src/modules/sound.ts`）：纯 Web Audio API 代码合成零音频体积（默认关闭，可在「调光」开启并持久化），覆盖翻面卡纸空气掠过声、切卡纸张滑过泛音、牌阵洗牌叠合声、盲抽揭示星光三音琶音与切模式微触音
  - 新增「GitHub Pages 自动部署」（`.github/workflows/deploy.yml`、`public/favicon.svg`、`public/.nojekyll`、`README.md`）：推送 `main` 分支自动构建并发布免费 HTTPS 站点，真机手机扫码即可直接开启陀螺仪体感与 IndexedDB 持久卡册
  - 按 `clean-frontend-design` 规范精修全站 UI（`tokens.css`、`stage.css`、`ui.css`、`index.html`、`deck.ts`、`spread.ts`）：全面消除「调光 / 晒卡 / 底部栏」内的盒中套盒与多余分割线，统一暗色中性色系统（`#0F0F10` / `#18181B` / `#F4F4F5` / `#A1A1AA`）、`Geist` 字体栈与 `600/500/400` 字重层级、严格 `4px` 间距栅格与 1.5 倍留白、统一 `1.5px` 描边图标容器，并补齐所有交互控件的 `hover` / `active` / `focus-visible` 状态
- 🔜 后续待选：便携单文件 HTML 打包（`vite-plugin-singlefile`）
