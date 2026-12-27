import { useState, type ReactNode } from 'react'
import charsMobileShot from '@/assets/landing/party-pigs-chars-mobile.png'
import farmShot from '@/assets/landing/party-pigs-farm.png'
import marketAnalyticsShot from '@/assets/landing/party-pigs-market-analytics.png'
import marketCraftShot from '@/assets/landing/party-pigs-market-craft.png'
import marketDealsShot from '@/assets/landing/party-pigs-market-deals.png'
import marketPricesShot from '@/assets/landing/party-pigs-market-prices.png'
import mediaMobileShot from '@/assets/landing/party-pigs-media-mobile.png'
import raidsShot from '@/assets/landing/party-pigs-raids.png'
import scheduleShot from '@/assets/landing/party-pigs-schedule.png'
import summaryShot from '@/assets/landing/party-pigs-summary.png'
import { AppShot, BrowserFrame, GoalsPreview, WarehousePreview } from './LandingPreviews'

interface ПодразделРынка {
  key: string
  label: string
  address: string
  src: string
  alt: string
  caption: ReactNode
}

/*
 * Четыре рабочих стола рынка. По умолчанию открыта аналитика: по ней сразу
 * видно, что раздел — не просто список цен, а ещё и графики, тепловая карта
 * и сигналы. Остальные вкладки лежат в разметке скрытыми, чтобы поисковик и
 * проверка видели все четыре скриншота.
 */
const РЫНОК: ПодразделРынка[] = [
  {
    key: 'prices',
    label: 'Цены',
    address: '/ рынок · цены',
    src: marketPricesShot,
    alt: 'Поросята: рынок — 2 961 позиция, категории, цены продажи и скупки, NPC-цена и избранное',
    caption: (
      <>
        <b>Цены</b> · категории, продажа и скупка, NPC-цена, актуальность и избранное
      </>
    ),
  },
  {
    key: 'craft',
    label: 'Крафт',
    address: '/ рынок · крафт',
    src: marketCraftShot,
    alt: 'Поросята: мастерская — Tallum Blade, дерево крафта, стоимость ингредиентов и список закупки',
    caption: (
      <>
        <b>Крафт</b> · 659 рецептов, дерево ингредиентов, стоимость крафта и список закупки
      </>
    ),
  },
  {
    key: 'analytics',
    label: 'Аналитика',
    address: '/ рынок · аналитика',
    src: marketAnalyticsShot,
    alt: 'Поросята: аналитика рынка — индекс 107,2, динамика за 18 дней, тепловая карта, календарь спроса и сигналы',
    caption: (
      <>
        <b>Аналитика</b> · индекс рынка 107,2, динамика, тепловая карта, календарь спроса и
        сигналы
      </>
    ),
  },
  {
    key: 'deals',
    label: 'Возможности',
    address: '/ рынок · возможности',
    src: marketDealsShot,
    alt: 'Поросята: возможности рынка — Arcsmit’s Anvil, прибыль партии +766,8 тыс., маржа +62,2%',
    caption: (
      <>
        <b>Возможности</b> · 42 идеи: крафт, переработка и флипы с расчётом прибыли и маржи
      </>
    ),
  },
]

/** Вкладки «Цены · Крафт · Аналитика · Возможности» внутри карточки рынка. */
function MarketTabs() {
  const [active, setActive] = useState('analytics')

  return (
    <div className="market-demo">
      <div className="tabs-row" role="tablist" aria-label="Подразделы рынка">
        {РЫНОК.map((tab) => {
          const on = tab.key === active
          return (
            <button
              key={tab.key}
              id={`market-tab-${tab.key}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`market-panel-${tab.key}`}
              className={on ? 'tab on' : 'tab'}
              onClick={() => setActive(tab.key)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      {РЫНОК.map((tab) => (
        <BrowserFrame
          key={tab.key}
          address={tab.address}
          className="tab-panel"
          hidden={tab.key !== active}
          id={`market-panel-${tab.key}`}
          role="tabpanel"
          ariaLabelledby={`market-tab-${tab.key}`}
        >
          <div className="frame-body crop">
            <img
              src={tab.src}
              width={1440}
              height={900}
              alt={tab.alt}
              loading="lazy"
              decoding="async"
            />
          </div>
          <figcaption>{tab.caption}</figcaption>
        </BrowserFrame>
      ))}
    </div>
  )
}

/**
 * Бенто-витрина девяти разделов приложения с настоящими скриншотами пати
 * «Поросята»: от сводки и персонажей до казны, целей и кинозала.
 */
export function LandingFeatures() {
  return (
    <section className="section" id="features">
      <div className="wrap">
        <div className="section-head">
          <div>
            <span className="eyebrow">Что внутри</span>
            <h2>
              Один экран вместо
              <br />
              десяти таблиц
            </h2>
          </div>
          <p>
            Каждый раздел отвечает на свой вопрос перед праймом и после него. На скриншотах —
            настоящая пати «Поросята» из демо-базы приложения.
          </p>
        </div>

        <div className="bento">
          {/* 01 · Сводка */}
          <article className="card span-8">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">01</span>
                <span className="card-tag">Сводка</span>
              </div>
              <h3>Что с пати прямо сейчас</h3>
              <p>
                Следующий прайм с таймером, явка, готовность и экипировка, премиум и автолут,
                респавны РБ рядом и состав по ролям — на одном экране. Периоды: за 30 дней, 90
                дней или за всё время.
              </p>
              <div className="chips">
                <span className="chip accent">
                  <span className="dot" aria-hidden="true" /> 21:00–23:30 · 9 ч 37 мин
                </span>
                <span className="chip">
                  Экипировка <b>7/7</b>
                </span>
                <span className="chip">
                  Премиум <b>6/13</b>
                </span>
              </div>
            </div>
            <AppShot
              src={summaryShot}
              width={1440}
              height={900}
              address="/ сводка"
              alt="Поросята: сводка пати — явка 6,8 из 7, экипировка 7/7, следующий прайм 21:00–23:30, респавны рядом и состав по ролям"
            />
          </article>

          {/* 02 · Персонажи */}
          <article className="card span-4">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">02</span>
                <span className="card-tag">Персонажи</span>
              </div>
              <h3>Каждый герой как на ладони</h3>
              <p>
                Класс, уровень, GS, ПА, до трёх сабов, таланты, татуировки и полная экипировка с
                заточкой. Видно, кто готов, а кто ещё собирается.
              </p>
              <div className="chips">
                <span className="chip">
                  Abyss Walker · <b>GS 1850</b>
                </span>
                <span className="chip">
                  Soul Separator <b>+3</b>
                </span>
                <span className="chip">3 саба</span>
              </div>
            </div>
            <div className="phone-col">
              <div className="phone cut">
                <div className="phone-screen">
                  <img
                    src={charsMobileShot}
                    width={780}
                    height={1688}
                    alt="Поросята: карточка PickMeBait на телефоне — Abyss Walker 75, GS 1850, сабы, таланты и экипировка"
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              </div>
              <p className="shot-note">
                <b>Поросята</b> · мобильный вид «Персонажи»
              </p>
            </div>
          </article>

          {/* 03 · Расписание */}
          <article className="card span-5">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">03</span>
                <span className="card-tag">Расписание</span>
              </div>
              <h3>Прайм, явка и события сервера</h3>
              <p>
                Календарь на день, неделю и месяц: окна прайма, сдвиги на праздники и события
                Lu4 — Ant Queen, Core, Orfen, осады КХ и замков. Видно, кто придёт, опоздает или
                отсутствует.
              </p>
              <div className="chips">
                <span className="chip accent">
                  <span className="dot" aria-hidden="true" /> Прайм 21:00–23:30
                </span>
                <span className="chip">7 из 7 придут</span>
                <span className="chip">Ant Queen · 11 янв.</span>
              </div>
              <ul className="card-list">
                <li>День, неделя и месяц — с выходными и праздниками</li>
                <li>Явка: приду, опоздаю или не смогу</li>
                <li>События: Ant Queen, Core, Orfen, осады КХ и замков</li>
              </ul>
            </div>
            <AppShot
              src={scheduleShot}
              width={1440}
              height={900}
              address="/ расписание"
              alt="Поросята: расписание — прайм 21:00–23:30, явка 7 из 7, неделя с выходными и события Ant Queen, Core, Orfen и осады"
            />
          </article>

          {/* 04 · Рынок */}
          <article className="card span-7">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">04</span>
                <span className="card-tag">Рынок</span>
              </div>
              <h3>Цены, крафт и аналитика рынка</h3>
              <p>
                2 961 позиция: цены продажи и скупки, история и NPC-цена. Внутри — мастерская с
                деревом крафта на 659 рецептов, аналитика с индексом рынка и «Возможности» с
                прибылью партии.
              </p>
              <div className="chips">
                <span className="chip accent">
                  <span className="dot" aria-hidden="true" /> Индекс рынка 107,2
                </span>
                <span className="chip">659 рецептов</span>
                <span className="chip">42 возможности</span>
              </div>
            </div>
            <MarketTabs />
          </article>

          {/* 05 · Фарм */}
          <article className="card span-6">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">05</span>
                <span className="card-tag">Фарм</span>
              </div>
              <h3>Где качаться и что с этого выйдет</h3>
              <p>
                947 монстров, 154 локации и 13 034 точки спавна на карте. Фильтры по уровню, расе
                и КДЛ, опыт, дроп и спойл, а «Просчитать спот» покажет доход за час по ценам
                рынка.
              </p>
              <div className="chips">
                <span className="chip">947 монстров</span>
                <span className="chip">13 034 точки</span>
                <span className="chip">1 562 предмета с ценой</span>
              </div>
            </div>
            <AppShot
              src={farmShot}
              width={1440}
              height={900}
              address="/ фарм"
              alt="Поросята: фарм — карта Lu4 с точками спавна, список спотов с опытом, дропом и спойлом и карточка спота"
            />
          </article>

          {/* 06 · Рейды */}
          <article className="card span-6">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">06</span>
                <span className="card-tag">Рейды</span>
              </div>
              <h3>159 рейд-боссов под контролем</h3>
              <p>
                Ростер с уровнем, расой и палилкой, карта спавнов и окна возрождения. Очередь
                респавна, отметка убийств, история и карточка босса с характеристиками,
                умениями, дропом, пересчет окна возрождения при пропуске убийства.
              </p>
              <div className="chips">
                <span className="chip accent">
                  <span className="dot" aria-hidden="true" /> 159 РБ
                </span>
                <span className="chip">Окно 05:31–17:31</span>
                <span className="chip">Ancient Drake · 20 дн. 17 ч</span>
              </div>
            </div>
            <AppShot
              src={raidsShot}
              width={1440}
              height={900}
              address="/ рейды"
              alt="Поросята: рейды — ростер из 159 боссов, карта спавнов, очередь респавна и карточка Discarded Guardian с характеристиками и добычей"
            />
          </article>

          {/* 07 · Общая казна */}
          <article className="card span-4">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">07</span>
                <span className="card-tag">Общая казна</span>
              </div>
              <h3>Общий склад пати</h3>
              <p>
                Стопки предметов и комплекты: сколько надето, сколько лежит в казне и каких
                частей не хватает. История хранит, кто положил и кто забрал.
              </p>
              <div className="chips">
                <span className="chip">Стопки и комплекты</span>
                <span className="chip">История операций</span>
              </div>
            </div>
            <WarehousePreview />
          </article>

          {/* 08 · Цели */}
          <article className="card span-4">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">08</span>
                <span className="card-tag">Цели</span>
              </div>
              <h3>Хотелки с прогрессом</h3>
              <p>
                Что пати хочет добыть: предметы и сеты, приоритет, кто ищет и комментарий.
                Прогресс по позициям, «Всё добыто» и связь с казной: нашёл — сразу на склад.
              </p>
              <div className="chips">
                <span className="chip">3 активных</span>
                <span className="chip">Приоритет и прогресс</span>
              </div>
            </div>
            <GoalsPreview />
          </article>

          {/* 09 · Медиа */}
          <article className="card span-4">
            <div className="card-copy">
              <div className="card-top">
                <span className="card-num">09</span>
                <span className="card-tag">Медиа</span>
              </div>
              <h3>Кинозал пати</h3>
              <p>
                18 роликов от 7 авторов: осады, эпики, дейли, Олимп, гайды и «Хихи-хаха». Плеер с
                таймкодами, лента, избранное, «Не смотрел», поиск и категории до трёх тегов.
              </p>
              <div className="chips">
                <span className="chip accent">
                  <span className="dot" aria-hidden="true" /> 18 роликов
                </span>
                <span className="chip">6 категорий</span>
                <span className="chip">Таймкоды</span>
                <span className="chip">Избранное</span>
              </div>
            </div>
            <div className="phone-col">
              <div className="phone cut">
                <div className="phone-screen">
                  <img
                    src={mediaMobileShot}
                    width={780}
                    height={1688}
                    alt="Поросята: медиа на телефоне — плеер с осадой Lu4, поиск, категории и действия с роликом"
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              </div>
              <p className="shot-note">
                <b>Поросята</b> · мобильный вид «Медиа»
              </p>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}
