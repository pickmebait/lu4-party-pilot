import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './market.css'
import './market-craft.css'
import './market-analytics.css'
import './farm.css'
import './party-settings.css'
import './schedule-pult.css'
import './media.css'
import { CharsView } from './components/Chars'
import { PaletteMenu } from './components/PaletteMenu'
import { DbStatus } from './components/DbStatus'
import { DemoBar } from './components/DemoBar'
import { SyncBar } from './components/SyncBar'
import { DonateButton } from './components/DonateButton'
import { PartyMenu } from './components/PartyMenu'
import { WarehouseView } from './components/Warehouse'
import { GoalsView } from './components/Goals'
import { ScheduleView } from './components/Schedule'
import { RaidsView } from './components/Raids'
import { MediaView } from './components/Media'
import { MarketView } from './components/Market'
import { FarmView } from './components/farm/FarmExplorer'
import { SummaryView } from './components/Summary'
import { AppTitle } from './components/AppTitle'
import { NewYearLogo } from './components/NewYearLogo'
import { Screensaver } from './components/Screensaver'
import { TelegramLink } from './components/TelegramLink'
import { startCatalogLoad, useCatalog } from './lib/catalog'
import { computeSummary, usedItemIds, type Summary } from './lib/derived'
import { migrateGear, useDb, useSession } from './lib/store'
import type { Db } from './types'
import { applyPalette, loadPalette } from './lib/palette'
import { useBackdropDismiss } from './lib/modal'
import { plural } from './lib/util'
import { isoToday, primeHours, primeOf } from './lib/schedule'

startCatalogLoad()

// Палитру ставим до первой отрисовки, иначе на тёмном фоне мелькнёт светлый.
applyPalette(loadPalette())

type Tab = 'summary' | 'chars' | 'schedule' | 'raids' | 'market' | 'farm' | 'warehouse' | 'wishes' | 'media'

const TABS: { key: Tab; label: string; short: string; badge?: 'new' | 'wip' }[] = [
  { key: 'summary', label: 'Сводка', short: 'Сводка' },
  { key: 'chars', label: 'Персонажи', short: 'Персонажи' },
  { key: 'schedule', label: 'Расписание', short: 'Расписание' },
  { key: 'market', label: 'Рынок', short: 'Рынок', badge: 'wip' },
  { key: 'farm', label: 'Фарм', short: 'Фарм', badge: 'new' },
  { key: 'raids', label: 'Рейды', short: 'Рейды', badge: 'new' },
  { key: 'warehouse', label: 'Общая казна', short: 'Казна', badge: 'wip' },
  { key: 'wishes', label: 'Цели', short: 'Цели', badge: 'wip' },
  { key: 'media', label: 'Медиа', short: 'Медиа', badge: 'new' },
]

/**
 * Разделы, которые на телефоне остаются в нижней полосе.
 *
 * Остальные уезжают в «Ещё»: шесть подписей в ряд на узком экране сжимаются
 * до нечитаемых, а четыре основные всегда под большим пальцем.
 */
const ОСНОВНЫЕ: Tab[] = ['summary', 'chars', 'schedule', 'raids']

/** Куда открывается приложение после входа. */
const НАЧАЛЬНАЯ_ВКЛАДКА: Tab = 'summary'

/**
 * Как шапка показывает разделы при текущей ширине.
 *
 * Ширина колонки под вкладки зависит не только от окна, но и от длины
 * названия пати и подписей инструментов, поэтому пороги в CSS не успевали
 * за реальной раскладкой. Режим выбирает замер: подписи, плотные подписи,
 * значки или значки с кнопкой «Ещё» для тех разделов, что не поместились.
 */
type РежимВкладок = 'labels' | 'compact' | 'icons' | 'overflow' | 'mobile'

interface ПодгонкаВкладок {
  режим: РежимВкладок
  /** Сколько первых вкладок остаётся в строке в режиме «overflow». */
  лимит: number
  /** Пончик донатов показан без подписи — только круглый значок. */
  пончикСвёрнут: boolean
}

/**
 * Вкладка переживает перезагрузку страницы.
 *
 * Обновление приложения перезагружает вкладку само, и человек не должен
 * оказаться в чужом разделе. Храним только ключ раздела: содержимое и
 * выбранные виды при перезагрузке всё равно начинаются с начала. При выходе
 * ключ стирается, поэтому новый вход снова открывает «Сводку».
 */
const TAB_KEY = 'pp:tab'

function прочитатьВкладку(): Tab {
  if (typeof sessionStorage === 'undefined') return НАЧАЛЬНАЯ_ВКЛАДКА
  try {
    const saved = sessionStorage.getItem(TAB_KEY)
    return TABS.some((t) => t.key === saved) ? (saved as Tab) : НАЧАЛЬНАЯ_ВКЛАДКА
  } catch {
    return НАЧАЛЬНАЯ_ВКЛАДКА
  }
}

/**
 * Значки нижней навигации.
 *
 * На телефоне подписи разделов стоят внизу экрана, и одних слов мало: взгляд
 * должен находить раздел по форме, не читая каждую подпись. На широком экране
 * значки скрыты — там вкладки и без них помещаются в шапку.
 *
 * Рисуются текущим цветом и не несут смысла сверх подписи, поэтому
 * помечены aria-hidden: диктор прочитает название вкладки, а не «картинка».
 */
function TabIcon({ name }: { name: Tab }) {
  return (
    <span className="tab-icon" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {name === 'summary' && (
          <>
            <rect x="3.5" y="3.5" width="7" height="7" rx="1.4" />
            <rect x="13.5" y="3.5" width="7" height="7" rx="1.4" />
            <rect x="3.5" y="13.5" width="7" height="7" rx="1.4" />
            <rect x="13.5" y="13.5" width="7" height="7" rx="1.4" />
          </>
        )}
        {name === 'chars' && (
          <>
            <circle cx="9" cy="8" r="3.2" />
            <path d="M3.4 19.2c.6-3.2 2.8-5 5.6-5s5 1.8 5.6 5" />
            <path d="M16 5.3a3 3 0 0 1 0 5.8" />
            <path d="M17.6 14.2c2 .5 3.2 2 3.6 4.3" />
          </>
        )}
        {name === 'schedule' && (
          <>
            <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
            <path d="M3.5 9.5h17" />
            <path d="M8 3.5V6M16 3.5V6" />
            <path d="M7.5 13h3M13.5 13h3M7.5 17h3M13.5 17h3" />
          </>
        )}
        {name === 'raids' && (
          <>
            <path d="M4 4.5 15.5 16M4 4.5h3.4M4 4.5v3.4" />
            <path d="M20 4.5 8.5 16M20 4.5h-3.4M20 4.5v3.4" />
            <path d="m9.5 14.5-4.2 4.2M14.5 14.5l4.2 4.2" />
          </>
        )}
        {name === 'market' && (
          <>
            <path d="M3.5 9.5h17" />
            <path d="M4.5 9.5 6 4h12l1.5 5.5" />
            <path d="M5.5 9.5V20h13V9.5" />
            <path d="M9.5 20v-5h5v5" />
            <path d="M8 6.8h8" />
          </>
        )}
        {name === 'farm' && (
          <>
            <path d="M3.5 6.5 9 4.5v13l-5.5 2z" />
            <path d="M9 4.5l6 2v13l-6-2z" />
            <path d="M15 6.5l5.5-2v13l-5.5 2z" />
            <circle cx="12" cy="11.4" r="1.3" />
            <path d="M12 12.7v2.6" />
          </>
        )}
        {name === 'warehouse' && (
          <>
            <path d="M3.5 8.5 12 4l8.5 4.5v8.8L12 21l-8.5-3.7z" />
            <path d="M3.5 8.5 12 13l8.5-4.5" />
            <path d="M12 13v8" />
          </>
        )}
        {name === 'wishes' && (
          <path d="m12 3.2 2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.9z" />
        )}
        {name === 'media' && (
          <>
            <rect x="3.5" y="5" width="17" height="14" rx="3" />
            <path d="m10 9 5 3-5 3z" />
          </>
        )}
      </svg>
    </span>
  )
}

/**
 * Цифры под названием вкладки.
 *
 * Раньше сводка стояла отдельной строкой под вкладками: чтобы увидеть,
 * сколько занято слотов или лежит в казне, надо было бросить взгляд ниже и
 * вправо. Теперь каждая цифра стоит под своим разделом — там, где её и
 * ждут, потому что вкладка уже открыта именно за этим.
 */
function заметка(ключ: Tab, s: Summary, db: Db): string {
  switch (ключ) {
    case 'summary':
      return s.chars === 0
        ? 'пусто'
        : `${s.chars} ${plural(s.chars, 'персонаж', 'персонажа', 'персонажей')}`
    case 'chars':
      return `${s.gearSlots.filled}/${s.gearSlots.total} слотов`
    case 'schedule': {
      const часов = primeHours(db.schedule)
      const ушли = db.chars.reduce((a, c) => a + Object.keys(c.away ?? {}).length, 0)
      if (часов === 0) return ушли ? `нет прайма, нет ${ушли}` : 'пусто'
      return `${часов} ${plural(часов, 'час', 'часа', 'часов')}${ушли ? `, нет ${ушли}` : ''}`
    }
    case 'warehouse': {
      // Комплекты переехали в казну, и цифра собранного идёт под ней же.
      const казна = s.warehouseKinds === 0
        ? 'пусто'
        : `${s.warehouseKinds} ${plural(s.warehouseKinds, 'позиция', 'позиции', 'позиций')} · ${s.warehouseItems} шт.`
      return s.setsTotal === 0
        ? казна
        : `${казна} · компл. ${s.setsDone} из ${s.setsTotal}`
    }
    case 'raids': {
      const отмечено = Object.keys(db.raids.kills).length
      return отмечено ? `${отмечено} отмечено` : 'Lu4: Gamma'
    }
    case 'market':
      return 'цены в Adena'
    case 'farm':
      return 'карта · цены пати'
    case 'wishes':
      return `${s.goalsOpen} ${plural(s.goalsOpen, 'активная', 'активные', 'активных')}`
    case 'media': {
      const роликов = db.media?.videos?.length ?? 0
      return роликов
        ? `${роликов} ${plural(роликов, 'ролик', 'ролика', 'роликов')}`
        : 'видео пати'
    }
  }
}

/**
 * Компактная пометка вкладки.
 *
 * Цифры разделов ушли в подсказку, но заметные случаи должны быть видны
 * сразу: новый раздел, раздел в разработке и сегодняшний прайм, на который
 * кто-то не придёт. Пометка отвечает на вопрос «нужно ли что-то решать
 * сейчас», а не считает все отсутствия в календаре: прошедшие дни и дни без
 * прайма её не зажигают.
 */
function бейдж(t: (typeof TABS)[number], db: Db): 'new' | 'wip' | '!' | null {
  if (t.badge) return t.badge
  if (t.key === 'schedule') {
    const сегодня = isoToday()
    if (primeOf(db.schedule, сегодня).kind !== 'окно') return null
    return db.chars.some((c) => c.affil !== 'window' && c.away?.[сегодня]) ? '!' : null
  }
  return null
}

export default function App() {
  const db = useDb()
  const session = useSession()
  const демо = session?.demo === true
  const [tab, setTab] = useState<Tab>(прочитатьВкладку)
  const [менюРазделов, setМенюРазделов] = useState(false)
  const естьСессия = Boolean(session)
  const sheetBackdrop = useBackdropDismiss(() => setМенюРазделов(false))
  const вкладкиRef = useRef<HTMLElement>(null)
  const [подгонка, setПодгонка] = useState<ПодгонкаВкладок>(() => {
    const мобильный =
      typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches
    return {
      режим: мобильный ? 'mobile' : 'labels',
      лимит: TABS.length,
      пончикСвёрнут: мобильный,
    }
  })
  const подгонкаСейчас = useRef(подгонка)
  подгонкаСейчас.current = подгонка
  const пересчитатьВкладки = useRef<() => void>(() => {})

  /*
   * Подгоняем вкладки под свободное место до отрисовки и при каждом
   * изменении ширины. Замер идёт по живой строке: набор data-fit на навигации
   * включает нужные правила, а getBoundingClientRect показывает, поместились
   * ли кнопки в границы .tabs. В конце возвращаем сохранённый режим, чтобы
   * React сам обновил атрибуты, если режим действительно сменился.
   */
  useLayoutEffect(() => {
    const nav = вкладкиRef.current
    if (!nav) return
    const шапка = nav.closest<HTMLElement>('.top')

    const помещается = () => {
      const рамка = nav.getBoundingClientRect()
      let левый = Infinity
      let правый = -Infinity
      for (const кнопка of nav.querySelectorAll<HTMLButtonElement>(':scope > button')) {
        if (getComputedStyle(кнопка).display === 'none') continue
        const r = кнопка.getBoundingClientRect()
        if (r.width === 0) continue
        левый = Math.min(левый, r.left)
        правый = Math.max(правый, r.right)
      }
      return левый >= рамка.left - 0.5 && правый <= рамка.right + 0.5
    }

    const кнопки = () =>
      Array.from(nav.querySelectorAll<HTMLButtonElement>(':scope > button:not(.tabs-more)'))

    const применить = (режим: РежимВкладок, лимит: number, пончикСвёрнут: boolean) => {
      if (режим === 'mobile') delete nav.dataset.fit
      else nav.dataset.fit = режим
      if (шапка) {
        if (режим !== 'mobile' && пончикСвёрнут) шапка.dataset.donate = 'mini'
        else delete шапка.dataset.donate
      }
      кнопки().forEach((кнопка, индекс) => {
        кнопка.classList.toggle('tab-fit-hidden', режим === 'overflow' && индекс >= лимит)
      })
    }

    const пересчитать = () => {
      if (!nav.isConnected) return
      const текущая = подгонкаСейчас.current

      if (window.matchMedia('(max-width: 760px)').matches) {
        применить(текущая.режим, текущая.лимит, текущая.пончикСвёрнут)
        if (текущая.режим !== 'mobile' || !текущая.пончикСвёрнут) {
          setПодгонка({ режим: 'mobile', лимит: TABS.length, пончикСвёрнут: true })
        }
        return
      }

      const пробовать = (режим: 'labels' | 'compact' | 'icons', пончикСвёрнут: boolean) => {
        применить(режим, TABS.length, пончикСвёрнут)
        return помещается()
      }

      /*
       * Сначала пробуем сохранить подпись пончика и лишь потом ужимаем
       * разделы в значки. По ширине это даёт порядок:
       *   подписи → плотные подписи → пончик без подписи → значки разделов.
       * «Плотные подписи» остаются текстом, поэтому не считаются сворачиванием
       * разделов в иконки.
       */
      let следующая: ПодгонкаВкладок
      if (пробовать('labels', false)) {
        следующая = { режим: 'labels', лимит: TABS.length, пончикСвёрнут: false }
      } else if (пробовать('compact', false)) {
        следующая = { режим: 'compact', лимит: TABS.length, пончикСвёрнут: false }
      } else if (пробовать('labels', true)) {
        следующая = { режим: 'labels', лимит: TABS.length, пончикСвёрнут: true }
      } else if (пробовать('compact', true)) {
        следующая = { режим: 'compact', лимит: TABS.length, пончикСвёрнут: true }
      } else if (пробовать('icons', true)) {
        следующая = { режим: 'icons', лимит: TABS.length, пончикСвёрнут: true }
      } else {
        let лимит = 1
        for (let n = TABS.length - 1; n >= 1; n--) {
          применить('overflow', n, true)
          if (помещается()) {
            лимит = n
            break
          }
        }
        следующая = { режим: 'overflow', лимит, пончикСвёрнут: true }
      }

      применить(текущая.режим, текущая.лимит, текущая.пончикСвёрнут)
      if (
        текущая.режим !== следующая.режим ||
        текущая.лимит !== следующая.лимит ||
        текущая.пончикСвёрнут !== следующая.пончикСвёрнут
      ) {
        setПодгонка(следующая)
      }
    }

    пересчитатьВкладки.current = пересчитать
    пересчитать()

    const наблюдатель =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => пересчитать()) : null
    наблюдатель?.observe(nav)
    window.addEventListener('resize', пересчитать)
    const медиа = window.matchMedia('(max-width: 760px)')
    медиа.addEventListener?.('change', пересчитать)
    const шрифты = typeof document !== 'undefined' ? document.fonts : undefined
    шрифты?.addEventListener?.('loadingdone', пересчитать)
    шрифты?.ready?.then(() => пересчитать()).catch(() => undefined)

    return () => {
      наблюдатель?.disconnect()
      window.removeEventListener('resize', пересчитать)
      медиа.removeEventListener?.('change', пересчитать)
      шрифты?.removeEventListener?.('loadingdone', пересчитать)
      пересчитатьВкладки.current = () => {}
    }
  }, [])

  // Пометки «new», «WIP» и «!» меняют ширину вкладок, поэтому пересчитываем
  // раскладку и после обновления базы.
  useLayoutEffect(() => {
    пересчитатьВкладки.current()
  }, [db])

  // На широком экране лист разделов существует только ради «Ещё»: если
  // вкладки снова помещаются целиком, лист закрывается сам.
  useEffect(() => {
    if (!менюРазделов) return
    if (подгонка.режим !== 'mobile' && подгонка.режим !== 'overflow') setМенюРазделов(false)
  }, [менюРазделов, подгонка.режим])

  const вкладкаВЛисте =
    подгонка.режим === 'overflow'
      ? TABS.findIndex((t) => t.key === tab) >= подгонка.лимит
      : подгонка.режим === 'mobile'
        ? !ОСНОВНЫЕ.includes(tab)
        : false

  /*
   * Переключение вкладки начинается сверху.
   *
   * Раньше страница прокручивалась целиком, и после «Персонажей» вкладка
   * «Расписание» открывалась на той же глубине: шапка с меню уезжала вверх,
   * а человек оказывался в середине чужого раздела. Теперь рамка держит
   * шапку на месте, но сброс всё равно нужен: содержимое вкладки живёт в
   * собственной прокрутке, и вернувшись в раздел, его надо показать сначала.
   */
  const сменитьВкладку = (next: Tab) => {
    setTab(next)
    setМенюРазделов(false)
    window.scrollTo(0, 0)
  }

  /*
   * «Ещё» на телефоне — это лист разделов, а не ещё одна вкладка. Escape
   * закрывает его так же, как любое другое меню приложения.
   */
  useEffect(() => {
    if (!менюРазделов) return
    const клавиша = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setМенюРазделов(false)
    }
    document.addEventListener('keydown', клавиша)
    return () => document.removeEventListener('keydown', клавиша)
  }, [менюРазделов])

  /*
   * Без сессии запоминать нечего: при следующем входе приложение должно
   * открыться на «Сводке», а не там, где человек остановился в прошлый раз.
   * Пока сессия есть, ключ переживает перезагрузку и возвращает тот же раздел.
   */
  useEffect(() => {
    if (typeof sessionStorage === 'undefined') return
    try {
      if (естьСессия) sessionStorage.setItem(TAB_KEY, tab)
      else sessionStorage.removeItem(TAB_KEY)
    } catch {
      /* приватный режим — просто не запоминаем */
    }
    if (!естьСессия) setTab(НАЧАЛЬНАЯ_ВКЛАДКА)
  }, [tab, естьСессия])

  const catalog = useCatalog(useMemo(() => usedItemIds(db), [db]), db.customNames)

  // Считаем сводку до раннего выхода, чтобы порядок хуков не зависел от сессии.
  const sum = computeSummary(db)

  /*
   * Миграция снаряжения, которой нужен справочник.
   *
   * Запускается только мастер: токен персонажа не имеет права сохранять
   * чужие ветки, а миграция правит сразу всех. Ждём загрузки справочника из
   * market.json — до неё не отличить двуручное оружие от обычного.
   *
   * db в зависимостях намеренно: после загрузки серверной базы её надо
   * прогнать ещё раз, а повторный вызов на уже исправленной базе ничего
   * не сохраняет.
   */
  const items = catalog.catalog?.items
  useEffect(() => {
    // В демо не мигрируем: снимок уже в актуальном виде, а правка снимка
    // при первом открытии выглядела бы как чужая и меняла бы дату базы.
    if (session?.demo || session?.role !== 'master' || !items?.length) return
    /*
     * Миграция меняет базу и сохраняется как обычная правка. Пока серверная
     * версия ни разу не прочитана, локальная копия может быть старой — и
     * запись миграции увезла бы её на сервер вместо свежего расписания.
     * Поэтому ждём метку сервера: после загрузки база уже настоящая, и
     * миграция применяется к ней.
     */
    if (!session.lastSyncedAt) return
    migrateGear(items)
  }, [items, db, session?.demo, session?.role, session?.lastSyncedAt])

  // Без токена пати приложением пользоваться нельзя: вся база живёт на сервере.
  // Гостя сюда не пускает Root, но на случай выхода посреди кадра — пустой экран.
  if (!session) return null

  return (
    <div
      className={`app${демо ? ' app-demo' : ''}${tab === 'schedule' ? ' app-schedule' : ''}${tab === 'farm' ? ' app-farm' : ''}`}
    >
      {/*
        «Тихий пульт»: одна строка, разделы по центру, инструменты справа.
        Ссылка на Telegram стоит в строке названия, палитра ужата до одного
        кружка, а свежесть базы идёт перед ней. Цифры разделов ушли в
        подсказки: на виду остаются только пометки «new», «WIP» и «!».
      */}
      <header
        className="top"
        data-donate={
          подгонка.режим !== 'mobile' && подгонка.пончикСвёрнут ? 'mini' : undefined
        }
      >
        <div className="brand">
          <span className="logo">
            <NewYearLogo />
          </span>
          <div className="brand-text">
            <div className="brand-title">
              <AppTitle />
              <TelegramLink />
            </div>
          </div>
        </div>

        <nav
          ref={вкладкиRef}
          className="tabs"
          aria-label="Разделы"
          data-fit={подгонка.режим === 'mobile' ? undefined : подгонка.режим}
        >
          {TABS.map((t, индекс) => {
            const пометка = бейдж(t, db)
            const скрыта = подгонка.режим === 'overflow' && индекс >= подгонка.лимит
            return (
              <button
                key={t.key}
                className={`${tab === t.key ? 'on' : ''}${ОСНОВНЫЕ.includes(t.key) ? '' : ' tab-extra'}${скрыта ? ' tab-fit-hidden' : ''}`}
                aria-current={tab === t.key ? 'page' : undefined}
                title={`${t.label} — ${заметка(t.key, sum, db)}`}
                onClick={() => сменитьВкладку(t.key)}
              >
                <TabIcon name={t.key} />
                <span className="tab-label">{t.label}</span>
                <span className="tab-short">{t.short}</span>
                {пометка && (
                  <span className={`tab-badge ${пометка === '!' ? 'warn' : пометка}`}>
                    {пометка}
                  </span>
                )}
              </button>
            )
          })}
          <button
            type="button"
            className={`tabs-more${вкладкаВЛисте ? ' on' : ''}`}
            aria-expanded={менюРазделов}
            aria-controls="tabs-sheet"
            title="Ещё разделы"
            onClick={() => setМенюРазделов(true)}
          >
            <span className="tab-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="1.7" />
                <circle cx="12" cy="12" r="1.7" />
                <circle cx="19" cy="12" r="1.7" />
              </svg>
            </span>
            <span className="tab-short">Ещё</span>
          </button>
        </nav>

        <div className="head-tools">
          {!демо && <DbStatus />}
          <PaletteMenu />
          <DonateButton />
          <PartyMenu />
        </div>
        {!демо && <SyncBar />}
      </header>

      {демо && <DemoBar />}

      {менюРазделов && (
        <div className="tabs-sheet-backdrop" {...sheetBackdrop}>
          <div
            className="tabs-sheet"
            id="tabs-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Все разделы"
          >
            <div className="tabs-sheet-head">
              <b>Все разделы</b>
              <button
                type="button"
                className="tabs-sheet-close"
                aria-label="Закрыть"
                onClick={() => setМенюРазделов(false)}
              >
                ✕
              </button>
            </div>
            <div className="tabs-sheet-grid">
              {TABS.map((t) => {
                const пометка = бейдж(t, db)
                return (
                  <button
                    key={t.key}
                    type="button"
                    className={`tabs-sheet-item${tab === t.key ? ' on' : ''}`}
                    onClick={() => сменитьВкладку(t.key)}
                  >
                    <TabIcon name={t.key} />
                    <span>
                      <b>{t.label}</b>
                      <small>{заметка(t.key, sum, db)}</small>
                    </span>
                    {пометка && (
                      <em className={`tab-badge ${пометка === '!' ? 'warn' : пометка}`}>
                        {пометка}
                      </em>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      <main>
        {tab === 'summary' && (
          <SummaryView
            onOpenSchedule={() => сменитьВкладку('schedule')}
            onOpenRaids={() => сменитьВкладку('raids')}
            catalog={catalog}
          />
        )}
        {tab === 'chars' && <CharsView catalog={catalog} />}
        {tab === 'schedule' && <ScheduleView />}
        {tab === 'raids' && <RaidsView />}
        {tab === 'market' && <MarketView />}
        {tab === 'farm' && <FarmView />}
        {tab === 'warehouse' && <WarehouseView catalog={catalog} />}
        {tab === 'wishes' && <GoalsView catalog={catalog} />}
        {tab === 'media' && <MediaView />}
      </main>

      {/* Заставка после 120 с простоя: случайная сцена поверх всего окна. */}
      <Screensaver />
    </div>
  )
}
