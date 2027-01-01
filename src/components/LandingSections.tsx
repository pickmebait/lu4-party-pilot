import { useEffect, useState } from 'react'
import { APP_NAME } from '@/lib/brand'
import { API_URL, CONFIGURED } from '@/lib/config'
import type { AuthMode } from '@/lib/partyAuth'
import { Login } from './Login'
import { DonateButton } from './DonateButton'
import { PaletteBar } from './PaletteBar'
import { NewYearLogo } from './NewYearLogo'

interface РазделНавигации {
  href: string
  label: string
  /** Открывать в новой вкладке: публичный Писькамер живёт без входа в пати. */
  newTab?: boolean
}

const РАЗДЕЛЫ: РазделНавигации[] = [
  { href: '#features', label: 'Разделы' },
  { href: '#guides', label: 'Справочник' },
  { href: '#start', label: 'Как начать' },
  { href: '#faq', label: 'Вопросы' },
  { href: './schlongoscope', label: 'Писькамер', newTab: true },
]

const РАЗДЕЛЫ_ПОДВАЛА: РазделНавигации[] = [
  ...РАЗДЕЛЫ,
  { href: '#login', label: 'Вход' },
]

/** Шапка лендинга: название, разделы, палитра, демо, вход и создание пати. */
export function LandingHeader({ onEnter }: { onEnter: (mode: AuthMode) => void }) {
  return (
    <header className="site-head">
      <div className="wrap head-in">
        <a className="brand" href="#top" aria-label={`${APP_NAME} — наверх`}>
          <span className="logo">
            <NewYearLogo />
          </span>
          <span className="brand-name">
            <b>{APP_NAME}</b>
            <small>трекер пати · Lu4: Gamma</small>
          </span>
        </a>
        <nav className="nav" aria-label="Разделы страницы">
          {РАЗДЕЛЫ.map((раздел) => (
            <a
              href={раздел.href}
              key={раздел.href}
              className={раздел.newTab ? 'nav-piskamer' : undefined}
              {...(раздел.newTab
                ? { target: '_blank', rel: 'noopener noreferrer' }
                : {})}
            >
              {раздел.label}
              {раздел.newTab ? <span aria-hidden="true"> ↗</span> : null}
            </a>
          ))}
        </nav>
        <div className="head-palette">
          <PaletteBar />
        </div>
        <div className="head-actions">
          <DonateButton />
          <a className="btn demo head-demo" href="./demo/">
            Демо-пати
          </a>
          <a className="btn ghost head-login" href="#login" onClick={() => onEnter('enter')}>
            Войти
          </a>
          <a
            className="btn primary head-create"
            href="#login"
            onClick={() => onEnter('create')}
          >
            Создать пати
          </a>
        </div>
      </div>
    </header>
  )
}

/**
 * Число пати для счётчика на первом экране.
 *
 * Стартовое значение посчитано при сборке по файлам data/parties — оно же
 * попадает в статическую разметку для поисковика. После загрузки страницы
 * число уточняется у публичного /api/stats: новая база пати появляется в
 * репозитории без пересборки сайта, и зашитая цифра быстро отстаёт. Если
 * сервер не ответил, остаётся число из сборки — счётчик не пропадает.
 */
function usePartyCount(): number {
  const [parties, setParties] = useState(__PARTY_COUNT__)

  useEffect(() => {
    if (!CONFIGURED) return
    const отмена = new AbortController()
    void (async () => {
      try {
        const res = await fetch(`${API_URL}/api/stats`, {
          headers: { Accept: 'application/json' },
          signal: отмена.signal,
        })
        if (!res.ok) return
        const data = (await res.json()) as { parties?: unknown }
        if (typeof data.parties === 'number' && Number.isFinite(data.parties) && data.parties >= 0) {
          setParties(Math.floor(data.parties))
        }
      } catch {
        // Нет связи — показываем число, посчитанное при сборке.
      }
    })()
    return () => отмена.abort()
  }, [])

  return parties
}

/** Счётчик пати: крупное число и подпись, что оно значит. */
function PartyCounter() {
  const parties = usePartyCount()
  const число = String(parties).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')
  return (
    <div className="party-counter">
      <span className="pc-label">
        <i className="pc-dot" aria-hidden="true" />
        Счётчик пати
      </span>
      <span className="pc-value">
        <b className="pc-num">{число}</b>
        <span className="pc-copy">
          <span className="pc-title">пати уже пользуются приложением</span>
          <span className="pc-note">состав, рынок, фарм и рейды — в одном месте</span>
        </span>
      </span>
    </div>
  )
}

/**
 * Первый экран: обещание, цифры и вход.
 *
 * Карточка входа стоит рядом с заголовком, а не на отдельной странице:
 * иначе человеку пришлось бы искать кнопку входа по меню. На узком экране
 * она поднимается сразу под лид — до преимуществ и цифр, чтобы вход был
 * виден без долгой прокрутки.
 */
export function LandingHero({
  mode,
  onModeChange,
}: {
  mode: AuthMode
  onModeChange: (mode: AuthMode) => void
}) {
  return (
    <section className="hero">
      <div className="wrap hero-in">
        <div className="hero-lead">
          <span className="kicker">Трекер пати · Lineage 2 Lu4: Gamma</span>
          <h1>
            Вся пати —
            <br />
            <span className="gold">от прайма до осады</span>
          </h1>
          <p className="lead">
            Девять разделов вместо таблиц в Discord и скриншотов в чате: состав с экипировкой,
            расписание, рынок с крафтом и аналитикой, фарм, рейд-боссы, казна, цели и кинозал
            пати. Вход по токену — без почты, паролей и платных тарифов.
          </p>
          <PartyCounter />
          <div className="hero-demo">
            <a className="btn demo big hero-demo-btn" href="./demo/">
              <span className="demo-play" aria-hidden="true" />
              Открыть демо-пати
            </a>
            <span className="hero-demo-note">
              Без токена и регистрации: все 9 разделов с данными пати. Правки остаются только
              в вашем браузере.
            </span>
          </div>
        </div>

        <div className="hero-extra">
          <div className="hero-points">
            <span className="chip accent">
              <span className="dot" aria-hidden="true" /> 9 разделов
            </span>
            <span className="chip">Вход по токену</span>
            <span className="chip">Без регистрации</span>
            <span className="chip">Бесплатно</span>
          </div>
          <ul className="hero-ticks">
            <li>Данные — в вашем GitHub-репозитории</li>
            <li>Синхронизация между участниками</li>
            <li>Работает на телефоне и десктопе</li>
          </ul>
        </div>

        <div className="auth-slot" id="login">
          <Login mode={mode} onModeChange={onModeChange} />
        </div>
      </div>

      <div className="wrap">
        <dl className="hero-stats">
          <div>
            <dt>9</dt>
            <dd>разделов приложения</dd>
          </div>
          <div>
            <dt>2&nbsp;961</dt>
            <dd>позиция на рынке</dd>
          </div>
          <div>
            <dt>13&nbsp;034</dt>
            <dd>точки фарма на карте</dd>
          </div>
          <div>
            <dt>159</dt>
            <dd>рейд-боссов Lu4</dd>
          </div>
          <div>
            <dt>0&nbsp;₽</dt>
            <dd>без тарифов</dd>
          </div>
        </dl>
      </div>
    </section>
  )
}

const ШАГИ = [
  {
    title: 'Создайте пати',
    text: 'Введите название — приложение заведёт отдельную базу и покажет мастер-токен.',
    note: 'занимает минуту',
  },
  {
    title: 'Сохраните мастер-токен',
    text: 'Он показывается один раз. Если потеряется — перевыпустите в меню доступа.',
    note: 'только у лидера',
  },
  {
    title: 'Выдайте токены игрокам',
    text: 'Каждый входит по своему токену, видит всю пати и правит только своего героя.',
    note: 'без регистрации',
  },
]

const ДОВЕРИЕ = [
  'Без почты и паролей',
  'Токен хранится в браузере',
  'Правки синхронизируются',
  'Данные — в вашем репозитории',
  '8 палитр оформления',
]

/** Как начать: три шага от создания пати до игроков внутри. */
export function LandingStart() {
  return (
    <section className="section" id="start">
      <div className="wrap">
        <div className="section-head">
          <div>
            <span className="eyebrow">Как начать</span>
            <h2>Три шага до общего экрана</h2>
          </div>
          <p>
            Мастер-токен остаётся у лидера. Игрокам выдаются отдельные токены — по одному на
            персонажа.
          </p>
        </div>
        <ol className="steps">
          {ШАГИ.map((шаг, i) => (
            <li className="step" key={шаг.title}>
              <span className="step-n" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <h3>{шаг.title}</h3>
              <p>{шаг.text}</p>
              <span className="mini-note">{шаг.note}</span>
            </li>
          ))}
        </ol>
        <div className="trust-row">
          {ДОВЕРИЕ.map((пункт) => (
            <span className="chip" key={пункт}>
              {пункт}
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}

/** Нижний призыв: те же входы, что и на первом экране, плюс демо. */
export function LandingCta({ onEnter }: { onEnter: (mode: AuthMode) => void }) {
  return (
    <section className="cta" id="cta">
      <div className="wrap">
        <div className="cta-card">
          <div>
            <span className="eyebrow">Готовы собрать пати?</span>
            <h2>
              Соберите пати
              <br />в одном месте
            </h2>
            <p>
              Войдите по токену или создайте новую пати — без регистрации, почты и платных
              тарифов.
            </p>
          </div>
          <div className="cta-actions">
            <a className="btn primary big" href="#login" onClick={() => onEnter('enter')}>
              Войти по токену
            </a>
            <a className="btn big" href="#login" onClick={() => onEnter('create')}>
              Создать пати
            </a>
            <a className="btn demo big" href="./demo/">
              Открыть демо-пати
            </a>
            <small>
              Токен хранится в браузере. Данные — в вашем репозитории. Демо-пати открывается
              без токена и ничего не отправляет на сервер.
            </small>
            <a
              className="cta-piskamer"
              href="./schlongoscope"
              target="_blank"
              rel="noopener noreferrer"
            >
              <img
                className="cta-piskamer-logo"
                src="./schlongoscope.svg"
                alt=""
                width="34"
                height="34"
                loading="lazy"
              />
              <span className="cta-piskamer-copy">
                <b>
                  Писькамер <span aria-hidden="true">↗</span>
                </b>
                <small>
                  доска почёта публичных видео пати · без токена и регистрации
                </small>
              </span>
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

/** Подвал: название и те же разделы, чтобы не листать наверх. */
export function LandingFooter() {
  return (
    <footer className="footer">
      <div className="wrap foot-in">
        <span className="foot-brand">{APP_NAME} · pre-alpha</span>
        <span className="foot-links">
          {РАЗДЕЛЫ_ПОДВАЛА.map((раздел) => (
            <a
              href={раздел.href}
              key={раздел.href}
              className={раздел.newTab ? 'foot-piskamer' : undefined}
              {...(раздел.newTab
                ? { target: '_blank', rel: 'noopener noreferrer' }
                : {})}
            >
              {раздел.label}
              {раздел.newTab ? <span aria-hidden="true"> ↗</span> : null}
            </a>
          ))}
        </span>
        <span className="foot-note">трекер пати · Lineage 2 Lu4: Gamma</span>
      </div>
    </footer>
  )
}
