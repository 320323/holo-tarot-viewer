# 全息塔罗闪卡预览器 · 多卡典藏版

> **✨ 在线访问地址（手机 / 电脑直接点开）：**  
> 👉 **[https://320323.github.io/holo-tarot-viewer/](https://320323.github.io/holo-tarot-viewer/)**

一个基于 **Vite + TypeScript + Pure CSS** 构建的 3D 全息塔罗闪卡展陈与把玩应用，支持桌面端与手机端真机陀螺仪体感浏览。

## 核心特性

- **6 种全息镀膜工艺**：宇宙星斑 / 碎钻棱镜 / 主题极光 / 鎏金微雕 / 细闪星沙 / 虹彩光栅，支持自动分区护白与「单卡 × 单光效」独立记忆。
- **5 种实体金属卡边 + 鎏金星盘牌背**：香槟鎏金 / 冰川铂银 / 玫瑰鎏金 / 幻彩镭射 / 黑曜暗金，卡背带独立烫金扫光。
- **3D 扇形牌阵与盲抽**：支持正面展陈、洗牌、背面盲抽与翻面金色揭示扫光。
- **WebGL 高清晒卡导出**：一键导出 `1080×1440` 高清展卡 PNG 海报、4 秒无缝循环摇晃短片、5 秒正反翻面短片。
- **移动端把玩与陀螺仪体感**：支持 `DeviceOrientation` 真机实感倾斜与持握零点校准、左右轻划切卡、触控防误删二次确认与 Web Audio 轻量实体音效。
- **本地离线收藏**：IndexedDB Blob 存储多张自定义卡面、拖拽排序、重命名与 JSON 备份/恢复。

## 本地开发

```bash
npm install
npm run dev
```

构建生产包：

```bash
npm run build
```

## GitHub Pages 自动部署

仓库已内置 [.github/workflows/deploy.yml](.github/workflows/deploy.yml)，推送到 `main` 分支即自动构建并上线 HTTPS 站点：

1. 在 GitHub 新建一个公开仓库（例如 `holo-tarot-viewer`）。
2. 将本地代码推送到该仓库的 `main` 分支。
3. 打开仓库的 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。
4. 等待 **Actions** 中的 `Deploy to GitHub Pages` 变绿，即可通过 `https://<你的用户名>.github.io/<仓库名>/` 在手机和电脑上访问（自带 HTTPS，手机可直接开启陀螺仪体感）。
