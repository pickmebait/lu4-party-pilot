import type { ReactNode } from 'react'

/**
 * Рамка «браузера» вокруг скриншота раздела.
 *
 * Скриншоты и нарисованные мини-превью должны читаться одинаково: рамка с
 * адресной строкой отделяет интерфейс приложения от самой страницы и не даёт
 * превью слиться с фоном лендинга.
 */
export function BrowserFrame({
  address,
  live = true,
  className = '',
  hidden,
  id,
  role,
  ariaLabelledby,
  children,
}: {
  address: string
  live?: boolean
  className?: string
  hidden?: boolean
  id?: string
  role?: 'tabpanel'
  ariaLabelledby?: string
  children: ReactNode
}) {
  return (
    <figure
      className={className ? `frame ${className}` : 'frame'}
      hidden={hidden}
      id={id}
      role={role}
      aria-labelledby={ariaLabelledby}
    >
      <div className="frame-bar">
        <span className="frame-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="frame-url">
          pickmebait.github.io/lu4-party-pilot <b>{address}</b>
        </span>
        {live && <span className="frame-live">live</span>}
      </div>
      {children}
    </figure>
  )
}

/** Настоящий скриншот пати «Поросята» в рамке браузера. */
export function AppShot({
  src,
  width,
  height,
  alt,
  address,
  crop = 'crop',
  caption,
}: {
  src: string
  width: number
  height: number
  alt: string
  address: string
  crop?: string
  caption?: ReactNode
}) {
  return (
    <BrowserFrame address={address}>
      <div className={`frame-body ${crop}`}>
        <img
          src={src}
          width={width}
          height={height}
          alt={alt}
          loading="lazy"
          decoding="async"
        />
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </BrowserFrame>
  )
}

/*
 * Мини-превью общей казны и целей.
 *
 * В демо-базе казна пуста, а целей всего три, поэтому разделы показаны
 * собранными в стиле приложения карточками с настоящими предметами и их
 * иконками из public/icons-mw. Иконки берутся относительным путём: лендинг
 * живёт в корне сайта, а в статической разметке для поисковика путь не
 * зависит от базового адреса сборки.
 */

interface СтрокаКазны {
  icon: string
  name: string
  grade?: string
  who: string
  when: string
  qty: string
}

const КАЗНА: СтрокаКазны[] = [
  {
    icon: 'weapon_tallum_blade_i00.png',
    name: 'Tallum Blade',
    grade: 'A',
    who: 'Мастер',
    when: '28 ноя',
    qty: '× 1',
  },
  {
    icon: 'etc_piece_bone_white_i00.png',
    name: 'Animal Bone',
    who: 'Мастер',
    when: '25 дек',
    qty: '× 8 130',
  },
  {
    icon: 'etc_lump_gray_i00.png',
    name: 'Iron Ore',
    who: 'Мастер',
    when: '25 дек',
    qty: '× 3 605',
  },
  {
    icon: 'etc_skein_white_i00.png',
    name: 'Thread',
    who: 'Мастер',
    when: '25 дек',
    qty: '× 3 050',
  },
  {
    icon: 'accessory_ring_of_queen_ant_i00.png',
    name: 'Physical Ring of Queen Ant',
    grade: 'C',
    who: 'PickMeBait',
    when: '24 дек',
    qty: '× 1',
  },
]

const КОМПЛЕКТЫ = [
  { name: 'Majestic Set · броня', done: '3 из 4', width: '75%' },
  { name: 'Tallum Set · броня', done: '2 из 5', width: '40%' },
] as const

/** Пример заполненной общей казны: стопки предметов и сборка комплектов. */
export function WarehousePreview() {
  return (
    <div className="ui ui-warehouse" aria-label="Пример интерфейса общей казны">
      <div className="ui-head">
        <b>Общая казна</b>
        <small>5 позиций · 14 787 шт.</small>
      </div>
      {КАЗНА.map((row) => (
        <div className="wh-row" key={row.name}>
          <img
            src={`./icons-mw/${row.icon}`}
            alt=""
            width={26}
            height={26}
            loading="lazy"
            decoding="async"
          />
          <span className="wh-name">
            {row.name}
            {row.grade && <span className="wh-grade">{row.grade}</span>}
            <span className="wh-meta">
              положил: {row.who} · {row.when}
            </span>
          </span>
          <span className="wh-qty">{row.qty}</span>
        </div>
      ))}
      <div className="wh-sets">
        {КОМПЛЕКТЫ.map((set) => (
          <div key={set.name}>
            <div className="wh-set-top">
              <span>{set.name}</span>
              <b>{set.done}</b>
            </div>
            <div className="wh-bar">
              <i style={{ width: set.width }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

interface КарточкаЦели {
  icon: string
  name: string
  grade: string
}

const ЦЕЛИ: КарточкаЦели[] = [
  { icon: 'accessary_inferno_necklace_i00.png', name: 'Majestic Necklace', grade: 'R +3' },
  { icon: 'accessary_inferno_ring_i00.png', name: 'Majestic Ring', grade: 'R +3' },
  {
    icon: 'accessory_ring_of_queen_ant_i00.png',
    name: 'Physical Ring of Queen Ant C',
    grade: '+3',
  },
]

/** Пример целей пати: приоритет «Нужно», прогресс и кнопка «Всё добыто». */
export function GoalsPreview() {
  return (
    <div className="ui ui-goals" aria-label="Пример интерфейса целей пати">
      <div className="ui-head">
        <b>Цели</b>
        <small>Активные · 3</small>
      </div>
      {ЦЕЛИ.map((goal) => (
        <div className="goal" key={goal.name}>
          <div className="goal-top">
            <span className="goal-badge need">НУЖНО</span>
            <span className="goal-for">для PickMeBait</span>
            <span className="goal-count">0 из 1</span>
          </div>
          <h4>{goal.name}</h4>
          <div className="ui-progress">
            <i style={{ width: '0%' }} />
          </div>
          <div className="goal-item">
            <img
              src={`./icons-mw/${goal.icon}`}
              alt=""
              width={22}
              height={22}
              loading="lazy"
              decoding="async"
            />
            <span>{goal.name}</span>
            <em>{goal.grade}</em>
          </div>
          <div className="goal-foot">
            <span>ищет: Мастер</span>
            <span className="goal-cta">Всё добыто</span>
          </div>
        </div>
      ))}
    </div>
  )
}
