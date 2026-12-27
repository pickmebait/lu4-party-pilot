import bossCore from '@/assets/landing/landing-boss-core.jpg'
import bossOrfen from '@/assets/landing/landing-boss-orfen.jpg'
import bossQueenAnt from '@/assets/landing/landing-boss-queen-ant.jpg'

/**
 * Открытый справочник и частые вопросы на лендинге.
 *
 * Это единственные разделы главной, которые видны поисковику без входа в
 * пати: они объясняют, для какого сервера приложение и что можно смотреть
 * без токена, и ведут на статические страницы рейд-боссов, монстров и
 * комплектов. Тексты вопросов продублированы в разметке FAQPage в
 * index.html — проверка scripts/check-seo.mjs следит, чтобы они не разошлись.
 */

const РАЗДЕЛЫ_СПРАВОЧНИКА = [
  {
    href: './raids/',
    kicker: 'Рейд-боссы',
    num: '159',
    text: 'Уровень, характеристики, умения, дроп, время возрождения и точка на карте.',
    example: 'Queen Ant · Core · Orfen · Death Lord Hallate',
    more: 'Открыть справочник',
  },
  {
    href: './monsters/',
    kicker: 'Монстры',
    num: '998',
    text: 'Уровень, раса, характеристики, дроп, спойл, умения и карта спавнов.',
    example: 'Bearded Keltir · Elpy · Gremlin',
    more: 'Открыть бестиарий',
  },
  {
    href: './sets/',
    kicker: 'Комплекты',
    num: '78',
    text: 'Состав комплектов брони и бижутерии, бонусы, редкие варианты и бонусы заточки.',
    example: 'Majestic Set · Tallum Set · Adamantite Set',
    more: 'Открыть комплекты',
  },
]

export const ВОПРОСЫ_И_ОТВЕТЫ: [string, string][] = [
  [
    'Что такое Const Party Pilot?',
    'Бесплатный трекер пати для Lineage 2 (Lu4: Gamma, Masterwork). В одном месте собраны сводка, персонажи, расписание, рынок с крафтом и аналитикой, фарм, рейд-боссы, общая казна, цели и медиа.',
  ],
  [
    'Нужна ли регистрация?',
    'Нет. Лидер создаёт пати и получает мастер-токен, а игрокам выдаются личные токены. Вход по токену, без почты и паролей; токен хранится только в браузере.',
  ],
  [
    'Сколько стоит приложение?',
    'Нисколько: платных тарифов нет. Данные пати хранятся в вашем GitHub-репозитории, а справочник открыт всем без входа.',
  ],
  [
    'Для какого сервера Lineage 2?',
    'Для Lu4: Gamma (Masterwork): учитывает экипировку, саб-классы, рейд-боссов, монстров, рынок, крафт и аналитику этого сервера.',
  ],
  [
    'Чем это лучше таблицы в Discord или Google Sheets?',
    'Данные пати синхронизируются между участниками: каждый видит актуальный состав, прайм, казну и цели, а правит только своего персонажа. Ничего не нужно пересылать вручную.',
  ],
  [
    'Можно ли смотреть справочник без входа?',
    'Да. 159 рейд-боссов, 998 монстров и 78 комплектов экипировки Lu4: Gamma открыты отдельными страницами без токена.',
  ],
]

/** Справочник: три открытые страницы, которые не требуют токена пати. */
export function LandingGuides() {
  return (
    <section className="guides-band" id="guides">
      <div className="wrap">
        <div className="guides-art" aria-hidden="true">
          <img src={bossQueenAnt} alt="" width={1200} height={800} loading="lazy" decoding="async" />
          <img src={bossCore} alt="" width={1200} height={800} loading="lazy" decoding="async" />
          <img src={bossOrfen} alt="" width={1200} height={800} loading="lazy" decoding="async" />
        </div>
        <div className="section-head guides-head">
          <div>
            <span className="eyebrow">Справочник · без входа</span>
            <h2>
              Lu4: Gamma <span className="gold">без токена</span>
            </h2>
          </div>
          <p>
            Рейд-боссы, монстры и комплекты экипировки открыты отдельными страницами. Их можно
            читать и присылать друзьям — вход в пати не нужен.
          </p>
        </div>
        <div className="guide-grid">
          {РАЗДЕЛЫ_СПРАВОЧНИКА.map((раздел) => (
            <a className="guide-card" href={раздел.href} key={раздел.href}>
              <span className="guide-kicker">{раздел.kicker}</span>
              <span className="guide-num">{раздел.num}</span>
              <p>{раздел.text}</p>
              <span className="guide-ex">{раздел.example}</span>
              <span className="guide-more">
                {раздел.more} <span aria-hidden="true">→</span>
              </span>
            </a>
          ))}
        </div>
        <div className="guides-foot">
          <span className="chip ok">
            <span className="dot" aria-hidden="true" /> 1 235 страниц справочника
          </span>
          <span className="guides-foot-note">
            Каждая страница со своей картой, дропом и ссылками на соседних боссов и монстров.
          </span>
        </div>
      </div>
    </section>
  )
}

/** Частые вопросы: короткие ответы для тех, кто впервые видит приложение. */
export function LandingFaq() {
  return (
    <section className="section faq-section" id="faq">
      <div className="wrap faq-wrap">
        <div className="faq-intro">
          <span className="eyebrow">Вопросы</span>
          <h2>Частые вопросы</h2>
          <p>
            Коротко о том, как устроены вход, хранение данных и справочник. А если что-то осталось
            неясным — просто создайте пати и посмотрите сами.
          </p>
        </div>
        <div className="faq">
          {ВОПРОСЫ_И_ОТВЕТЫ.map(([вопрос, ответ], i) => (
            <details className="faq-item" key={вопрос} open={i === 0}>
              <summary>{вопрос}</summary>
              <p className="faq-a">{ответ}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}
