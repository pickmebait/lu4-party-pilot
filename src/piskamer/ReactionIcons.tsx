/**
 * Свои иконки реакций Писькамера — нарисованы вручную, без эмодзи.
 *
 * Один раз в приложение вставляется спрайт с градиентами и символами
 * (ReactionIconSprite), а каждая иконка — маленький <svg><use …></svg>.
 * Так градиенты и блики не дублируются на сотни кнопок, а выглядят
 * иконки объёмно и «натуралистично»: со светом, тенью и бликом.
 */
import type { PiskamerReactionKey } from '@shared/piskamer'

export function ReactionIconSprite() {
  return (
    <svg className="pk-ri-sprite" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        {/*
          Камшот: капля стекающей спермы с маленькими подтёками. Один
          градиент на всю иконку (userSpaceOnUse), чтобы капля, подтёки и
          нити сливались без швов, как настоящая тягучая жидкость.
        */}
        <linearGradient id="pk-ri-cam-fill" x1="6" y1="2" x2="26" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fffef9" />
          <stop offset="0.3" stopColor="#fcf6ea" />
          <stop offset="0.62" stopColor="#f1e6d1" />
          <stop offset="0.86" stopColor="#dfd0b3" />
          <stop offset="1" stopColor="#c9b693" />
        </linearGradient>

        {/* член: кожа с тенью и объёмом */}
        <linearGradient id="pk-ri-dick-shaft" x1="9" y1="25" x2="23" y2="11" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#c97e61" />
          <stop offset="0.35" stopColor="#efa987" />
          <stop offset="0.62" stopColor="#f6bd9d" />
          <stop offset="0.86" stopColor="#dd9574" />
          <stop offset="1" stopColor="#b76a51" />
        </linearGradient>
        <radialGradient id="pk-ri-dick-head" cx="34%" cy="30%" r="78%">
          <stop offset="0" stopColor="#ffc2b5" />
          <stop offset="0.45" stopColor="#ea8d84" />
          <stop offset="0.82" stopColor="#cf6a6a" />
          <stop offset="1" stopColor="#a94b52" />
        </radialGradient>
        <radialGradient id="pk-ri-dick-ball" cx="35%" cy="30%" r="78%">
          <stop offset="0" stopColor="#f6bb9a" />
          <stop offset="0.55" stopColor="#dc9071" />
          <stop offset="1" stopColor="#a85e49" />
        </radialGradient>

        {/* рыгачка: зелёная блевота */}
        <linearGradient id="pk-ri-burp-fill" x1="16" y1="4" x2="16" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#dcfa63" />
          <stop offset="0.42" stopColor="#a6dc32" />
          <stop offset="0.8" stopColor="#77b524" />
          <stop offset="1" stopColor="#5a941c" />
        </linearGradient>
        <linearGradient id="pk-ri-burp-arm" x1="16" y1="4" x2="16" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#e7ff86" />
          <stop offset="1" stopColor="#9ad22d" />
        </linearGradient>
        <radialGradient id="pk-ri-burp-chunk" cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset="0.6" stopColor="#f0a13b" />
          <stop offset="1" stopColor="#c9761c" />
        </radialGradient>

        {/* кринж: перекошенное лицо */}
        <radialGradient id="pk-ri-cringe-face" cx="38%" cy="30%" r="82%">
          <stop offset="0" stopColor="#fff0a6" />
          <stop offset="0.42" stopColor="#ffd257" />
          <stop offset="0.8" stopColor="#e9a02c" />
          <stop offset="1" stopColor="#bf7417" />
        </radialGradient>
        <linearGradient id="pk-ri-sweat" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e6f8ff" />
          <stop offset="0.55" stopColor="#8fd5f7" />
          <stop offset="1" stopColor="#4aa9de" />
        </linearGradient>

        {/* клоун: грим, парик и красный нос */}
        <radialGradient id="pk-ri-clown-face" cx="38%" cy="28%" r="84%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.52" stopColor="#f4f0e8" />
          <stop offset="0.84" stopColor="#d8d0c0" />
          <stop offset="1" stopColor="#b6ac9b" />
        </radialGradient>
        <radialGradient id="pk-ri-clown-hair" cx="35%" cy="28%" r="80%">
          <stop offset="0" stopColor="#ffb15c" />
          <stop offset="0.5" stopColor="#f2642b" />
          <stop offset="1" stopColor="#c3331a" />
        </radialGradient>
        <radialGradient id="pk-ri-clown-nose" cx="34%" cy="28%" r="78%">
          <stop offset="0" stopColor="#ffb9b0" />
          <stop offset="0.35" stopColor="#f24a4a" />
          <stop offset="0.78" stopColor="#d31f29" />
          <stop offset="1" stopColor="#93101a" />
        </radialGradient>

        {/* скука: сонное лицо и слюнка */}
        <radialGradient id="pk-ri-snooze-face" cx="38%" cy="28%" r="82%">
          <stop offset="0" stopColor="#f2f8ff" />
          <stop offset="0.45" stopColor="#cddbee" />
          <stop offset="0.82" stopColor="#9fb2cd" />
          <stop offset="1" stopColor="#7c90ae" />
        </radialGradient>
        <radialGradient id="pk-ri-snooze-mouth" cx="50%" cy="35%" r="75%">
          <stop offset="0" stopColor="#5b3f5c" />
          <stop offset="1" stopColor="#2e1f33" />
        </radialGradient>
      </defs>

      {/* ============================================================ камшот */}
      <symbol id="pk-ri-camshot" viewBox="0 0 32 32">
        {/* слева: маленькая клякса с брызгами */}
        <path
          d="M4.6 15.8C4.8 14 5.4 12.8 6.2 11.8C6.5 13 6.4 14.2 6 15.4C6.8 15.8 7 16.9 6.6 17.8C7.4 18.4 7.6 19.6 6.9 20.5C6.4 21.2 5.4 21.4 4.7 21C4.5 22.1 3.6 23 2.6 22.9C1.6 22.8 1.1 21.8 1.3 20.8C0.7 19.9 0.9 18.7 1.8 18.1C1.6 17.1 2.4 16 3.6 15.8Z"
          fill="url(#pk-ri-cam-fill)"
        />
        {/* справа: брызги-капли, летящие вверх-вправо */}
        <g fill="url(#pk-ri-cam-fill)">
          <circle cx="4.2" cy="25.8" r="0.65" />
          <circle cx="1.6" cy="14" r="0.6" />
          <circle cx="7.4" cy="13.4" r="0.5" />
          <circle cx="25.2" cy="15.4" r="1.15" />
          <circle cx="24.2" cy="11.8" r="0.55" />
          <circle cx="28.4" cy="13.2" r="0.7" />
          <circle cx="28.8" cy="17.4" r="0.9" />
          <circle cx="30" cy="21" r="0.6" />
          <circle cx="27.4" cy="21.6" r="0.72" />
          <circle cx="15.4" cy="30.5" r="1.15" />
        </g>
        {/* основная капля с тягучим хвостом */}
        <path
          d="M15.4 1.2C16.5 1.2 17.2 1.9 17 2.9C16.8 4 16.3 5 16.3 6.2C16.3 7.4 16.8 8.4 17.5 9.4C18 10.4 18.4 11.6 18.7 12.8C20.6 14.8 22 17.2 22.3 20C22.6 23.2 20.2 26.2 17 27.6C15.8 28.2 14 28.2 12.8 27.6C9.8 26.2 8.4 23.4 8.8 20.4C9.2 17.6 10.8 15.4 12.8 13.6C13.6 12.8 14.2 11.6 14.1 10.2C14 8.6 13.6 7.4 13.9 6.2C14.2 5 14.8 3.8 14.4 2.8C14.2 1.8 14.7 1.2 15.4 1.2Z"
          fill="url(#pk-ri-cam-fill)"
        />
        {/* мокрые блики */}
        <g fill="#ffffff">
          <ellipse cx="18.6" cy="18.4" rx="0.8" ry="1.5" opacity="0.42" transform="rotate(-15 18.6 18.4)" />
          <ellipse cx="2.8" cy="19.4" rx="0.55" ry="0.9" opacity="0.78" transform="rotate(-18 2.8 19.4)" />
          <circle cx="15" cy="30.1" r="0.33" opacity="0.85" />
          <circle cx="4.9" cy="17.6" r="0.32" opacity="0.8" />
          <circle cx="24.9" cy="15" r="0.36" opacity="0.85" />
          <circle cx="28.5" cy="17" r="0.28" opacity="0.8" />
          <circle cx="27.1" cy="21.3" r="0.24" opacity="0.8" />
          <circle cx="4" cy="25.5" r="0.22" opacity="0.8" />
        </g>
        <g fill="none" stroke="#ffffff" strokeLinecap="round">
          <path d="M15.2 2.8C15.4 4.4 15 5.8 14.9 7.4" strokeWidth="0.6" opacity="0.7" />
          <path d="M14.8 13.8C12.6 15.6 11.4 18.2 11.6 21.2" strokeWidth="1.7" opacity="0.82" />
          <path d="M12.2 25.2C13.6 26.3 15.8 26.6 17.8 25.8" strokeWidth="0.8" opacity="0.45" />
          <path d="M5.6 13C5.4 14 5.2 14.8 4.8 15.5" strokeWidth="0.45" opacity="0.6" />
          <path d="M25.3 14.4C25.8 14.6 26.3 14.8 26.7 15.1" strokeWidth="0.4" opacity="0.5" />
        </g>
      </symbol>

      {/* ============================================================== член */}
      <symbol id="pk-ri-dick" viewBox="0 0 32 32">
        <ellipse cx="9.6" cy="25.8" rx="4.2" ry="3.6" fill="url(#pk-ri-dick-ball)" stroke="#8a4a38" strokeWidth="0.7" />
        <ellipse
          cx="14.8" cy="27.2" rx="3.8" ry="3.2"
          fill="url(#pk-ri-dick-ball)" stroke="#8a4a38" strokeWidth="0.7"
        />
        <ellipse cx="8.2" cy="24.6" rx="1.5" ry="0.85" fill="#ffe2cf" opacity="0.5" transform="rotate(-22 8.2 24.6)" />
        <ellipse cx="13.6" cy="26.2" rx="1.3" ry="0.75" fill="#ffe2cf" opacity="0.45" transform="rotate(-18 13.6 26.2)" />
        <path
          d="M9.1 23.4c1.8-3.9 5-8.1 8.9-12.4l4.6 3.2c-1.4 3-4.4 7-8.1 12.8z"
          fill="url(#pk-ri-dick-shaft)"
          stroke="#8a4a38"
          strokeWidth="0.7"
          strokeLinejoin="round"
        />
        <path
          d="M11.8 22.4c1.5-3 3.9-6.4 7-9.2"
          fill="none" stroke="#ffe1cc" strokeWidth="1.5" strokeLinecap="round" opacity="0.55"
        />
        <path
          d="M14 21.4c1.4-2 3-4 4.6-5.6"
          fill="none" stroke="#bd6c54" strokeWidth="0.55" strokeLinecap="round" opacity="0.65"
        />
        <path
          d="M21.6 14.9c-1.3 2.8-3.8 6.3-6.7 10.2"
          fill="none" stroke="#a95c46" strokeWidth="1" strokeLinecap="round" opacity="0.35"
        />
        <ellipse
          cx="21.6" cy="10.2" rx="4.7" ry="3.7"
          fill="url(#pk-ri-dick-head)" stroke="#8f4a42" strokeWidth="0.7"
          transform="rotate(-56 21.6 10.2)"
        />
        <path
          d="M17.6 12.8c1-1.4 2.2-2.5 3.6-3.3"
          fill="none" stroke="#ffd3c9" strokeWidth="0.9" strokeLinecap="round" opacity="0.55"
        />
        <ellipse cx="20.1" cy="8.7" rx="1.6" ry="0.85" fill="#ffffff" opacity="0.45" transform="rotate(-36 20.1 8.7)" />
        <path d="M23.2 7.6l1.1-.9" fill="none" stroke="#7e3a3a" strokeWidth="0.8" strokeLinecap="round" opacity="0.75" />
      </symbol>

      {/* =========================================================== рыгачка */}
      <symbol id="pk-ri-burp" viewBox="0 0 32 32">
        <g stroke="#3f7515" strokeWidth="0.65" strokeLinejoin="round">
          <path d="M10.6 18C8.6 15 6.8 11.8 6.2 7.8c2.7 2.5 4.8 5.5 6.2 8.9z" fill="url(#pk-ri-burp-arm)" />
          <path d="M15 16c-.7-3.6-.4-7.2 1-10.8 1.7 3.3 2.3 7 1.9 10.9z" fill="url(#pk-ri-burp-arm)" />
          <path d="M20.8 16.8c1-3.1 2.9-5.8 5.6-7.9-.4 3.2-1.7 6.2-3.7 8.9z" fill="url(#pk-ri-burp-arm)" />
          <path
            d="M4.6 24c.6-2.6 3.4-3.8 6.2-3.9 1.2-2.5 4.4-3.8 7.2-3 1.4-2.3 4.8-3.4 7.6-2 2.4-1.2 5.4-.3 6.2 2 .7 2.2-.8 4.3-3.2 4.9-1.5.4-2.9.2-4.2.8-1.5.7-2 2.1-3.9 2.6-1.5.4-2.7-.2-4.1-.2-1.7 0-3 1-4.9.9-2.4-.1-5.6-.6-6.9-2.1z"
            fill="url(#pk-ri-burp-fill)"
          />
          <circle cx="4.2" cy="14.2" r="1.4" fill="url(#pk-ri-burp-arm)" />
          <circle cx="28.6" cy="9.6" r="1.6" fill="url(#pk-ri-burp-arm)" />
          <circle cx="11.2" cy="4.6" r="1.3" fill="url(#pk-ri-burp-arm)" />
          <circle cx="25" cy="4.2" r="1.1" fill="url(#pk-ri-burp-arm)" />
          <circle cx="3" cy="20.2" r="1" fill="url(#pk-ri-burp-arm)" />
        </g>
        <rect
          x="13.8" y="19.2" width="3.4" height="2.3" rx="1"
          fill="url(#pk-ri-burp-chunk)" stroke="#9c5c14" strokeWidth="0.4" transform="rotate(-18 15.5 20.35)"
        />
        <rect
          x="19.2" y="21.4" width="2.9" height="2" rx="0.9"
          fill="#f0e089" stroke="#a8953f" strokeWidth="0.4" transform="rotate(24 20.65 22.4)"
        />
        <circle cx="10.4" cy="22.8" r="1.2" fill="#4f8a1d" opacity="0.85" />
        <circle cx="23.4" cy="18.9" r="1" fill="#549220" opacity="0.85" />
        <g fill="#efffa8" opacity="0.6">
          <ellipse cx="11.6" cy="19.6" rx="2.8" ry="1.25" transform="rotate(-18 11.6 19.6)" />
          <ellipse cx="20.2" cy="18.2" rx="2.1" ry="1" transform="rotate(-14 20.2 18.2)" />
          <ellipse cx="16.6" cy="9.2" rx="0.55" ry="1.5" opacity="0.8" />
          <ellipse cx="7.6" cy="12.4" rx="0.45" ry="1.2" opacity="0.7" transform="rotate(-30 7.6 12.4)" />
        </g>
      </symbol>

      {/* ============================================================= кринж */}
      <symbol id="pk-ri-cringe" viewBox="0 0 32 32">
        <circle cx="16" cy="16.4" r="12.8" fill="url(#pk-ri-cringe-face)" stroke="#7c4a10" strokeWidth="0.8" />
        <path
          d="M6.6 20.6c1.4 4.3 5.1 7.1 9.4 7.1s8-2.8 9.4-7.1"
          fill="none" stroke="#a35c12" strokeWidth="1.3" opacity="0.32"
        />
        <g fill="none" stroke="#a86915" strokeWidth="0.7" strokeLinecap="round" opacity="0.75">
          <path d="M11 9.4c3.1-1.5 7-1.5 10 0" />
          <path d="M12.6 7.7c2.2-.9 4.8-.9 7 0" />
        </g>
        <g fill="none" stroke="#6b3c0b" strokeLinecap="round">
          <path d="M8.6 12.8c2.4-.4 4.4-1.4 6-2.9" strokeWidth="1.5" />
          <path d="M17.4 9.9c1.6 1.5 3.6 2.5 6 2.9" strokeWidth="1.5" />
          <path d="M10.2 14.9l4 3.6M14.2 14.9l-4 3.6" strokeWidth="1.5" />
          <path d="M17.8 14.9l4 3.6M21.8 14.9l-4 3.6" strokeWidth="1.5" />
          <path d="M7.4 16.4l1.6.3M24.6 16.4l-1.6.3" strokeWidth="1" />
        </g>
        <ellipse cx="9.2" cy="20.8" rx="2.3" ry="1.3" fill="#e86d45" opacity="0.42" />
        <ellipse cx="22.8" cy="20.8" rx="2.3" ry="1.3" fill="#e86d45" opacity="0.42" />
        <path
          d="M9 21.6c2.6-1.3 9.8-1.4 13.8-.2.6.2.9.7.8 1.3-.6 2.8-3 4.9-6.2 5.1-3.6.2-6.9-1.3-8.3-4.1-.4-.8-.8-1.6-.1-2.1z"
          fill="#482107" stroke="#6b3c0b" strokeWidth="0.6"
        />
        <path
          d="M9.8 22.7c2.8-.9 8.6-1 12.4-.3.2.5.2 1 .1 1.4-3.6-.5-8.1-.5-12.3.1z"
          fill="#fff7e4" stroke="#c9a16b" strokeWidth="0.35"
        />
        <path
          d="M11 25.9c3-.6 6.9-.5 10 .1-.7 1.5-2.4 2.5-4.7 2.5-2.2 0-4.2-.9-5.3-2.6z"
          fill="#fff7e4" stroke="#c9a16b" strokeWidth="0.35"
        />
        <g stroke="#c39a63" strokeWidth="0.5" opacity="0.9">
          <path d="M13.4 22.5v1.5M15.9 22.4v1.5M18.4 22.5v1.5M20.7 22.7v1.4" />
          <path d="M14 26.1l.3 2.1M17 26.2v2.1M20 26.1l-.2 2.1" />
        </g>
        <path
          d="M25.4 8.8c1.2 1.9 1.8 3.1 1.8 3.9a1.8 1.8 0 1 1-3.6 0c0-.8.6-2 1.8-3.9z"
          fill="url(#pk-ri-sweat)" stroke="#3e8fc0" strokeWidth="0.5"
        />
        <ellipse cx="25.8" cy="11.9" rx="0.5" ry="0.8" fill="#ffffff" opacity="0.8" />
      </symbol>

      {/* ============================================================= клоун */}
      <symbol id="pk-ri-clown" viewBox="0 0 32 32">
        <g fill="url(#pk-ri-clown-hair)" stroke="#962612" strokeWidth="0.6">
          <circle cx="5" cy="11.6" r="3.5" />
          <circle cx="4" cy="16.6" r="3.4" />
          <circle cx="5.4" cy="21.4" r="3.3" />
          <circle cx="27" cy="11.6" r="3.5" />
          <circle cx="28" cy="16.6" r="3.4" />
          <circle cx="26.6" cy="21.4" r="3.3" />
        </g>
        <circle cx="16" cy="16.4" r="12.5" fill="url(#pk-ri-clown-face)" stroke="#847a6c" strokeWidth="0.8" />
        <path
          d="M6.8 20.8c1.3 4.2 4.9 6.9 9.2 6.9s7.9-2.7 9.2-6.9"
          fill="none" stroke="#8d8475" strokeWidth="1.3" opacity="0.35"
        />
        <g fill="#3f7fdd" stroke="#234f9e" strokeWidth="0.45">
          <path d="M10.8 9.9l3.1 3.4-3.1 3.4-3.1-3.4z" />
          <path d="M21.2 9.9l3.1 3.4-3.1 3.4-3.1-3.4z" />
        </g>
        <g>
          <ellipse cx="10.8" cy="13.3" rx="1.9" ry="1.45" fill="#ffffff" stroke="#2c4a7d" strokeWidth="0.4" />
          <ellipse cx="21.2" cy="13.3" rx="1.9" ry="1.45" fill="#ffffff" stroke="#2c4a7d" strokeWidth="0.4" />
          <circle cx="11" cy="13.4" r="1" fill="#1f2c44" />
          <circle cx="21" cy="13.4" r="1" fill="#1f2c44" />
          <circle cx="10.65" cy="13.05" r="0.35" fill="#ffffff" />
          <circle cx="20.65" cy="13.05" r="0.35" fill="#ffffff" />
        </g>
        <g fill="none" stroke="#5a4636" strokeWidth="0.9" strokeLinecap="round">
          <path d="M7.9 9.4c1.7-1.2 3.5-1.6 5.3-1.4" />
          <path d="M24.1 9.4c-1.7-1.2-3.5-1.6-5.3-1.4" />
        </g>
        <ellipse cx="8.6" cy="19.4" rx="2.2" ry="1.3" fill="#f28b8b" opacity="0.45" />
        <ellipse cx="23.4" cy="19.4" rx="2.2" ry="1.3" fill="#f28b8b" opacity="0.45" />
        <path
          d="M8.4 20.9c1.4 4.6 4.3 6.8 7.6 6.8s6.2-2.2 7.6-6.8c-2.3 1.3-4.9 1.9-7.6 1.9s-5.3-.6-7.6-1.9z"
          fill="#d92a31" stroke="#8c151c" strokeWidth="0.6"
        />
        <path
          d="M11.2 22.9c1.4 2.3 2.9 3.4 4.8 3.4s3.4-1.1 4.8-3.4c-1.6.6-3.2.8-4.8.8s-3.2-.2-4.8-.8z"
          fill="#540d13"
        />
        <path d="M11.9 23.2c2.7.55 5.5.55 8.2 0l-.4 1.05c-2.4.5-5 .5-7.4 0z" fill="#fff8ea" />
        <ellipse cx="15.9" cy="25.5" rx="2" ry="0.8" fill="#e2606d" opacity="0.9" />
        <circle cx="16" cy="17" r="3.6" fill="url(#pk-ri-clown-nose)" stroke="#7e0e15" strokeWidth="0.6" />
        <ellipse cx="14.6" cy="15.6" rx="1.15" ry="0.7" fill="#ffffff" opacity="0.7" transform="rotate(-28 14.6 15.6)" />
        <circle cx="17.5" cy="18.3" r="0.45" fill="#ffffff" opacity="0.55" />
        <ellipse cx="16" cy="20.7" rx="2.6" ry="0.75" fill="#000000" opacity="0.13" />
      </symbol>

      {/* ============================================================= скука */}
      <symbol id="pk-ri-snooze" viewBox="0 0 32 32">
        <circle cx="15" cy="16" r="12.6" fill="url(#pk-ri-snooze-face)" stroke="#5f7492" strokeWidth="0.8" />
        <path
          d="M5.8 20.4c1.4 4.2 5 6.9 9.2 6.9s7.8-2.7 9.2-6.9"
          fill="none" stroke="#6b7f9c" strokeWidth="1.3" opacity="0.35"
        />
        <g fill="none" stroke="#43566f" strokeLinecap="round">
          <path d="M8.2 12.6c1.8-1 4-1.1 5.8-.3" strokeWidth="1.15" />
          <path d="M16.4 12.3c1.8-.8 4-.7 5.8.3" strokeWidth="1.15" />
          <path d="M7.8 15.8c1.7 1.6 4 1.6 5.7 0" strokeWidth="1.5" />
          <path d="M16.5 15.8c1.7 1.6 4 1.6 5.7 0" strokeWidth="1.5" />
          <path d="M8 16l-1 .7M10.6 17.2l-.4 1.1M21.4 17.2l.4 1.1M22 16l1 .7" strokeWidth="0.7" />
        </g>
        <ellipse cx="15.2" cy="22.2" rx="4.5" ry="3.9" fill="url(#pk-ri-snooze-mouth)" stroke="#42556f" strokeWidth="0.7" />
        <ellipse cx="15.2" cy="24.4" rx="2.6" ry="1.4" fill="#e57d8d" />
        <path
          d="M15.2 25.2c1-1 2.2-1 3.2 0"
          fill="none" stroke="#b95e6d" strokeWidth="0.5" strokeLinecap="round"
        />
        <path
          d="M19.2 23.6c1.6 1.2 2.2 2.4 2.2 4.1a1.6 1.6 0 1 1-3.2 0c0-1 .4-2.2 1-4.1z"
          fill="url(#pk-ri-sweat)" stroke="#3f8fbe" strokeWidth="0.45"
        />
        <ellipse cx="17.9" cy="26.9" rx="0.4" ry="0.7" fill="#ffffff" opacity="0.8" />
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          <path d="M22.2 2.8h5l-4.7 5.6h5" stroke="#2f4d70" strokeWidth="3" opacity="0.55" />
          <path d="M22.2 2.8h5l-4.7 5.6h5" stroke="#f2fbff" strokeWidth="1.7" />
          <path d="M27.8 9.4h3.2l-3 3.6h3.2" stroke="#2f4d70" strokeWidth="2.2" opacity="0.5" />
          <path d="M27.8 9.4h3.2l-3 3.6h3.2" stroke="#d4edff" strokeWidth="1.15" />
        </g>
      </symbol>
    </svg>
  )
}

/** Одна иконка реакции: `name` — ключ реакции из общего словаря. */
export function ReactionIcon({
  name,
  className = '',
}: {
  name: PiskamerReactionKey
  className?: string
}) {
  return (
    <svg
      className={`pk-ri pk-ri-${name}${className ? ` ${className}` : ''}`}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <use href={`#pk-ri-${name}`} />
    </svg>
  )
}
