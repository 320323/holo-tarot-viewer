// ==================== 内置高精「XVII · 星星」矢量塔罗回退图 ====================
export const FALLBACK_TAROT_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900">
    <defs>
      <linearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#060c22"/>
        <stop offset="55%" stop-color="#132356"/>
        <stop offset="100%" stop-color="#0a163a"/>
      </linearGradient>
      <linearGradient id="gold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fff2c2"/>
        <stop offset="35%" stop-color="#dfb25c"/>
        <stop offset="65%" stop-color="#ffeaab"/>
        <stop offset="100%" stop-color="#b88430"/>
      </linearGradient>
      <radialGradient id="bfGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#7ce4ff" stop-opacity="0.95"/>
        <stop offset="45%" stop-color="#3898ff" stop-opacity="0.38"/>
        <stop offset="100%" stop-color="#3898ff" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="dress" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="60%" stop-color="#e4f0ff"/>
        <stop offset="100%" stop-color="#a8c9ff"/>
      </linearGradient>
      <linearGradient id="seaWave" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#60a5fa" stop-opacity="0.72"/>
        <stop offset="50%" stop-color="#e0f2fe" stop-opacity="0.98"/>
        <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.72"/>
      </linearGradient>
    </defs>

    <!-- 深邃夜空背景 -->
    <rect width="600" height="900" fill="url(#sky)"/>

    <!-- 交叉星轨 -->
    <ellipse cx="300" cy="360" rx="220" ry="135" fill="none" stroke="url(#gold)" stroke-width="1.2" stroke-dasharray="4 6" opacity="0.55" transform="rotate(-18 300 360)"/>
    <ellipse cx="300" cy="380" rx="195" ry="110" fill="none" stroke="#93c5fd" stroke-width="1" stroke-dasharray="2 7" opacity="0.45" transform="rotate(14 300 380)"/>

    <!-- 繁星与十字星芒 -->
    <g fill="#fff4cf" opacity="0.88">
      <circle cx="130" cy="180" r="2.5"/><circle cx="470" cy="210" r="2"/>
      <circle cx="170" cy="260" r="1.8"/><circle cx="420" cy="320" r="2.2"/>
      <circle cx="115" cy="430" r="2"/><circle cx="495" cy="450" r="2.5"/>
      <circle cx="210" cy="150" r="1.5"/><circle cx="385" cy="145" r="1.8"/>
      <polygon points="150,210 153,221 164,224 153,227 150,238 147,227 136,224 147,221"/>
      <polygon points="462,380 465,390 475,393 465,396 462,406 459,396 449,393 459,390"/>
    </g>

    <!-- 顶部鎏金弯月 -->
    <path d="M300 42 A30 30 0 1 0 330 72 A23 23 0 1 1 300 42 Z" fill="url(#gold)" transform="rotate(-30 300 72)"/>

    <!-- 右上角发光量子蓝蝴蝶 -->
    <circle cx="440" cy="200" r="68" fill="url(#bfGlow)"/>
    <g transform="translate(440, 200) rotate(-18)">
      <path d="M0,0 C-18,-36 -54,-28 -40,-2 C-30,14 -12,8 0,4 C-22,12 -32,34 -14,38 C-4,40 0,20 0,6 Z" fill="#93e5ff" opacity="0.96"/>
      <path d="M0,0 C18,-36 54,-28 40,-2 C30,14 12,8 0,4 C22,12 32,34 14,38 C4,40 0,20 0,6 Z" fill="#60c8ff" opacity="0.96"/>
    </g>
    <path d="M402 282 C382 260 424 238 432 214" fill="none" stroke="#bae6fd" stroke-width="2.2" stroke-linecap="round" opacity="0.72" stroke-dasharray="4 4"/>

    <!-- 侧身纯黑无五官剪影 + 蓝白荷叶边拖尾礼服 -->
    <g>
      <path d="M262 152 C226 172 214 218 228 248 C242 256 266 254 282 246 C272 222 276 184 316 176 C332 172 342 184 344 202 C350 170 326 144 262 152 Z" fill="#23326b" stroke="#93c5fd" stroke-width="1.4"/>
      <ellipse cx="308" cy="148" rx="54" ry="15" fill="#f8fbff" stroke="url(#gold)" stroke-width="1.6" transform="rotate(14 308 148)"/>
      <path d="M272 138 C280 112 332 118 344 148 Z" fill="#eef6ff" stroke="#93c5fd" stroke-width="1.2"/>
      <path d="M294 182 C318 178 340 190 344 212 C346 226 336 244 320 250 C306 256 290 248 286 232 Z" fill="#04050a" stroke="#93c5fd" stroke-width="1.2"/>
      <path d="M286 248 L272 288 L308 310 L368 296 L418 292 C426 290 426 282 414 282 L370 282 L318 284 L306 248 Z" fill="#04050a" stroke="#93c5fd" stroke-width="1.1"/>
      <path d="M262 292 C230 330 190 410 154 480 C198 486 248 470 284 446 C330 468 386 520 448 618 C472 560 446 472 406 410 C376 364 348 320 322 294 Z" fill="url(#dress)" stroke="#60a5fa" stroke-width="1.6"/>
      <path d="M188 456 C236 450 282 426 322 396 C356 426 392 482 426 558" fill="none" stroke="#60a5fa" stroke-width="2" opacity="0.78"/>
      <path d="M220 398 C264 396 306 376 340 348" fill="none" stroke="#93c5fd" stroke-width="1.8" opacity="0.82"/>
      <path d="M312 344 C290 326 276 346 298 358 C278 370 296 388 314 366 C332 388 350 370 330 358 C352 346 338 326 312 344 Z" fill="#3b82f6" stroke="#e0f2fe" stroke-width="1.2"/>
      <path d="M268 468 L286 602 L248 696 L264 704 L306 608 L302 458 Z" fill="#04050a" stroke="url(#gold)" stroke-width="1.1"/>
      <path d="M306 462 L322 598 L338 712 L356 710 L344 594 L334 468 Z" fill="#04050a" stroke="url(#gold)" stroke-width="1.1"/>
    </g>

    <!-- 底部量子之海浪花与水波涟漪 -->
    <path d="M36 742 C96 672 160 698 184 744 C236 718 326 718 398 746 C446 690 508 678 564 742 L564 812 L36 812 Z" fill="#0c1d4a" opacity="0.88"/>
    <path d="M44 740 C98 680 152 706 188 748 C252 726 336 726 404 750 C452 698 506 686 556 740" fill="none" stroke="url(#seaWave)" stroke-width="3.5" stroke-linecap="round"/>
    <ellipse cx="300" cy="768" rx="145" ry="22" fill="none" stroke="#93c5fd" stroke-width="1.6" opacity="0.65"/>
    <ellipse cx="300" cy="768" rx="88" ry="12" fill="none" stroke="#e0f2fe" stroke-width="1.4" opacity="0.82"/>

    <!-- 华丽新艺术烫金蕾丝边框 -->
    <rect x="22" y="22" width="556" height="856" rx="18" fill="none" stroke="url(#gold)" stroke-width="3.2"/>
    <rect x="34" y="34" width="532" height="832" rx="12" fill="none" stroke="url(#gold)" stroke-width="1.6"/>
    <path d="M34 210 C34 86 122 34 246 34 M566 210 C566 86 478 34 354 34" fill="none" stroke="url(#gold)" stroke-width="2.5"/>
    <path d="M34 185 C46 98 118 46 210 42 M566 185 C554 98 482 46 390 42" fill="none" stroke="url(#gold)" stroke-width="1.3" stroke-dasharray="4 4"/>

    <!-- 底部罗马数字 XVII -->
    <path d="M188 836 C206 806 238 800 300 800 C362 800 394 806 412 836 L396 866 L204 866 Z" fill="#091028" stroke="url(#gold)" stroke-width="2.6"/>
    <text x="300" y="848" text-anchor="middle" fill="url(#gold)" font-family="Cinzel, Georgia, serif" font-size="34" font-weight="700" letter-spacing="6">XVII</text>
  </svg>
`;

export const FALLBACK_DATA_URI = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(FALLBACK_TAROT_SVG);
