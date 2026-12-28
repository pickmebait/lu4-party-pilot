/**
 * Логотип «Писькамера»: глянцевые губы с серебряным пирсингом, растянутые
 * вокруг красного шара БДСМ-кляпа, и кожаные ремни с золотой пряжкой.
 *
 * Знак самодостаточный: внутри свой тёмный скруглённый квадрат, градиенты и
 * блики, поэтому в шапке, подвале и на загрузке он выглядит одинаково.
 */
export function PiskamerLogo({ className = '' }: { className?: string }) {
  return (
    <svg
      className={`pk-brand-logo${className ? ` ${className}` : ''}`}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="pk-logo-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#521350" />
          <stop offset="1" stopColor="#1c0a2c" />
        </linearGradient>
        <linearGradient id="pk-logo-lip-top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff8cc0" />
          <stop offset="1" stopColor="#f04b96" />
        </linearGradient>
        <linearGradient id="pk-logo-lip-bottom" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff6aa9" />
          <stop offset="0.6" stopColor="#e23a88" />
          <stop offset="1" stopColor="#b32465" />
        </linearGradient>
        <linearGradient id="pk-logo-leather" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4c2a3e" />
          <stop offset="0.5" stopColor="#2a1422" />
          <stop offset="1" stopColor="#140912" />
        </linearGradient>
        <linearGradient id="pk-logo-steel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.4" stopColor="#dfe8f3" />
          <stop offset="0.75" stopColor="#9aa9bd" />
          <stop offset="1" stopColor="#5d6a7c" />
        </linearGradient>
        <radialGradient id="pk-logo-gagball" cx="35%" cy="30%" r="78%">
          <stop offset="0" stopColor="#ffb3b3" />
          <stop offset="0.4" stopColor="#ef3a4a" />
          <stop offset="0.75" stopColor="#c31a2c" />
          <stop offset="1" stopColor="#7e0c18" />
        </radialGradient>
      </defs>

      {/* тёмный скруглённый квадрат */}
      <rect x="1" y="1" width="62" height="62" rx="15" fill="url(#pk-logo-tile)" />
      <rect x="1" y="1" width="62" height="62" rx="15" fill="none" stroke="#ffd166" strokeOpacity="0.5" strokeWidth="1" />

      {/* кожаные ремни кляпа по бокам (позади губ) */}
      <path
        d="M1.4 30.8C6 30.2 11 30.2 16.6 30.8L16.6 40.8C11 41.4 6 41.4 1.4 40.8Z"
        fill="url(#pk-logo-leather)"
        stroke="#0b0509"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      <path
        d="M47.8 30.8C53 30.2 58 30.2 62.6 30.8L62.6 40.8C58 41.4 53 41.4 47.8 40.8Z"
        fill="url(#pk-logo-leather)"
        stroke="#0b0509"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      <path
        d="M10.6 35.8C12.2 35.6 13.8 35.6 15.4 35.6"
        fill="none"
        stroke="#f0c36a"
        strokeWidth="0.7"
        strokeDasharray="1.5 1.3"
        opacity="0.85"
      />
      <path
        d="M51 35.6C54.6 35.4 58 35.5 61.6 36"
        fill="none"
        stroke="#f0c36a"
        strokeWidth="0.7"
        strokeDasharray="1.5 1.3"
        opacity="0.85"
      />

      {/* пряжка */}
      <rect x="3.6" y="31.8" width="5.8" height="8" rx="1.8" fill="#ffd166" stroke="#7a5410" strokeWidth="0.55" />
      <rect x="5.2" y="33.4" width="2.6" height="4.8" rx="0.8" fill="#2a1422" />
      <path d="M6.4 33.5V38.1" stroke="#ffd166" strokeWidth="0.75" />

      {/* заклёпки на ремнях */}
      <circle cx="10.8" cy="33.2" r="1.05" fill="#ffd166" stroke="#7a5410" strokeWidth="0.35" />
      <circle cx="10.8" cy="38.6" r="1.05" fill="#ffd166" stroke="#7a5410" strokeWidth="0.35" />
      <circle cx="56.6" cy="33.4" r="1.05" fill="#ffd166" stroke="#7a5410" strokeWidth="0.35" />
      <circle cx="60" cy="33.8" r="1" fill="#ffd166" stroke="#7a5410" strokeWidth="0.35" />
      <circle cx="57" cy="38.6" r="1" fill="#ffd166" stroke="#7a5410" strokeWidth="0.35" />
      <circle cx="60.4" cy="38.4" r="1.05" fill="#ffd166" stroke="#7a5410" strokeWidth="0.35" />

      {/* губы: основа (контур) */}
      <path
        d="M11.2 35.6C14.2 27.8 20.6 23.2 27 24.6C29.6 25.2 31.2 26.8 32.2 28.6C33.2 26.8 34.8 25.2 37.4 24.6C43.8 23.2 50.2 27.8 53.2 35.6C51.8 44.6 43.8 52.4 32.2 52.4C20.6 52.4 12.6 44.6 11.2 35.6Z"
        fill="url(#pk-logo-lip-bottom)"
        stroke="#8f1442"
        strokeWidth="0.7"
      />
      {/* тёмная полость рта */}
      <path
        d="M19.4 36C21.8 31 26.4 28.6 32.2 28.6C38 28.6 42.6 31 45 36C44 41.6 39 45.4 32.2 45.4C25.4 45.4 20.4 41.6 19.4 36Z"
        fill="#3a0924"
      />

      {/* красный глянцевый шар кляпа во рту */}
      <circle cx="32.2" cy="36.4" r="9.9" fill="url(#pk-logo-gagball)" stroke="#5f0a14" strokeWidth="0.8" />
      <ellipse cx="28.2" cy="31.8" rx="3.4" ry="1.8" transform="rotate(-28 28.2 31.8)" fill="#fff" opacity="0.78" />
      <circle cx="36.6" cy="33.4" r="1.05" fill="#fff" opacity="0.5" />
      <path
        d="M24.6 42.2C27.2 44.2 30.2 44.8 33 44.6"
        fill="none"
        stroke="#7e0c18"
        strokeWidth="1.2"
        strokeLinecap="round"
        opacity="0.5"
      />

      {/* верхняя губа поверх шара: губы растянуты и сжаты вокруг кляпа */}
      <path
        d="M11.2 35.6C14.2 27.8 20.6 23.2 27 24.6C29.6 25.2 31.2 26.8 32.2 28.6C33.2 26.8 34.8 25.2 37.4 24.6C43.8 23.2 50.2 27.8 53.2 35.6C49.4 35.3 46.8 35.6 45 36.2C42.6 31 38 28.6 32.2 28.6C26.4 28.6 21.8 31 19.4 36.2C17.6 35.6 15 35.3 11.2 35.6Z"
        fill="url(#pk-logo-lip-top)"
        stroke="#8f1442"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      {/* нижняя губа поверх шара */}
      <path
        d="M11.2 35.6C15 35.3 17.6 35.6 19.4 36.2C20.4 41.6 25.4 45.4 32.2 45.4C39 45.4 44 41.6 45 36.2C46.8 35.6 49.4 35.3 53.2 35.6C51.8 44.6 43.8 52.4 32.2 52.4C20.6 52.4 12.6 44.6 11.2 35.6Z"
        fill="url(#pk-logo-lip-bottom)"
        stroke="#8f1442"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />

      {/* блики губ */}
      <path
        d="M16.8 31C19.8 26.8 24 24.8 27.6 25.2"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.5"
      />
      <ellipse cx="38.2" cy="26.6" rx="2.8" ry="1.1" transform="rotate(18 38.2 26.6)" fill="#fff" opacity="0.4" />
      <path
        d="M20.4 45.8C24.2 49.2 29.4 50.8 35 50.4"
        fill="none"
        stroke="#fff"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.45"
      />
      <ellipse cx="43.2" cy="47.4" rx="1.8" ry="0.8" transform="rotate(30 43.2 47.4)" fill="#fff" opacity="0.3" />

      {/* складки натяжения у уголков */}
      <path
        d="M15.2 30.4C16.4 29.2 17.8 28.2 19.4 27.6M15 41.2C16.2 42.4 17.6 43.4 19 44"
        fill="none"
        stroke="#c22463"
        strokeWidth="0.65"
        strokeLinecap="round"
        opacity="0.55"
      />
      <path
        d="M49.2 30.4C48 29.2 46.6 28.2 45 27.6M49.4 41.2C48.2 42.4 46.8 43.4 45.4 44"
        fill="none"
        stroke="#c22463"
        strokeWidth="0.65"
        strokeLinecap="round"
        opacity="0.55"
      />

      {/* пирсинг губ (серебро) */}
      <circle cx="22.4" cy="27.6" r="1.3" fill="url(#pk-logo-steel)" stroke="#4d5968" strokeWidth="0.45" />
      <circle cx="22" cy="27.2" r="0.4" fill="#fff" opacity="0.9" />
      <circle cx="41.8" cy="27.4" r="1.3" fill="url(#pk-logo-steel)" stroke="#4d5968" strokeWidth="0.45" />
      <circle cx="41.4" cy="27" r="0.4" fill="#fff" opacity="0.9" />
      {/* кольца на нижней губе */}
      <circle cx="18.8" cy="47.2" r="2.6" fill="none" stroke="#4d5968" strokeWidth="2.5" opacity="0.6" />
      <circle cx="18.8" cy="47.2" r="2.6" fill="none" stroke="url(#pk-logo-steel)" strokeWidth="1.6" />
      <path
        d="M16.9 45.9C17.3 45.1 18.1 44.5 18.9 44.3"
        fill="none"
        stroke="#fff"
        strokeWidth="0.6"
        strokeLinecap="round"
        opacity="0.85"
      />
      <circle cx="45.4" cy="47" r="2.45" fill="none" stroke="#4d5968" strokeWidth="2.4" opacity="0.6" />
      <circle cx="45.4" cy="47" r="2.45" fill="none" stroke="url(#pk-logo-steel)" strokeWidth="1.55" />
      <path
        d="M43.6 45.8C44 45 44.7 44.5 45.4 44.3"
        fill="none"
        stroke="#fff"
        strokeWidth="0.55"
        strokeLinecap="round"
        opacity="0.85"
      />
      {/* вертикальный лабрет по центру */}
      <path d="M32.2 48L32.2 50.2" stroke="#4d5968" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M32.2 48L32.2 50" stroke="url(#pk-logo-steel)" strokeWidth="0.9" strokeLinecap="round" />
      <circle cx="32.2" cy="50.8" r="1.55" fill="url(#pk-logo-steel)" stroke="#4d5968" strokeWidth="0.45" />
      <circle cx="31.7" cy="50.3" r="0.45" fill="#fff" opacity="0.9" />
    </svg>
  )
}
