/**
 * Поводы «Ждёт меня» и «Требует внимания пати».
 *
 * Собираются отдельно от разметки: у каждого сообщения есть id, важность и
 * условие, а список только рисует готовые строки. Так проверка условий не
 * зависит от того, попал ли повод в видимую часть прокрутки.
 *
 * Свои замечания исключаются из пати, кроме `T-PA-EXPIRED`: истёкший ПА
 * своего персонажа — всё равно событие пати, и человек должен видеть его в
 * общем списке. Остальные личные проблемы уже стоят в «Ждёт меня», и
 * дублировать их в чужом агрегате незачем.
 */
import type {
  АвтолутСводка,
  ОсновнаяСводка,
  ПремиумСводка,
  СледующийПрайм,
  Снаряжение,
  Явка,
} from '@/lib/analytics'
import type { CatalogApi } from '@/lib/catalog'
import { paLeft, paUntil } from '@/lib/pa'
import { autolootLeft, autolootUntil } from '@/lib/autoloot'
import { РОЛЬ_ПОДПИСЬ, roleOfClass, rolesOfSubs, составПоРолям } from '@/lib/roles'
import { addDays, formatDay, isoKey, parseKey, primeOf } from '@/lib/schedule'
import { dayShiftBetween, formatZoneWindow, userWindow } from '@/lib/timezone'
import { plural } from '@/lib/util'
import { SLOT_KEYS, SLOT_MAX, type Char, type Db } from '@/types'
import { датыСловами, естьСвязь } from './format'

export type ТонПовода = 'bad' | 'warn' | 'info'
export type РазделПовода = 'me' | 'party'

export interface ПоводВнимания {
  id: string
  scope: РазделПовода
  tone: ТонПовода
  /** Короткая метка в квадрате: «ПА», «Ц», «@». */
  tag: string
  title: string
  /** Число в пилюле: люди, предметы, дни или «2 / 3». */
  count: number | string
  note: string
  /** Какие галочки рисуются у строки. */
  hide?: 'today' | 'five-days'
}

export interface ВходВнимания {
  db: Db
  сегодня: string
  сейчас: Date
  основные: Char[]
  явка30: Явка
  готовность: ОсновнаяСводка
  премиум: ПремиумСводка
  автолут: АвтолутСводка
  комплекты: Снаряжение['комплекты']
  следующий: СледующийПрайм | null
  праймы7: string[]
  праймы14: string[]
  часовойПояс: string
  ownCharId: string | null
  master: boolean
  catalog?: CatalogApi
  checklist: { готово: number; всего: number; первый: string | null }
  днейБезОбновления: number | null
  /** Скрыто ли личное напоминание сегодня. */
  скрыто: (id: string) => boolean
}

const ПОРЯДОК_ЛИЧНЫХ = [
  'P-PA-EXPIRED',
  'P-PA-EXPIRING',
  'P-PA-MISSING',
  'P-AL-EXPIRED',
  'P-AL-EXPIRING',
  'P-AL-MISSING',
  'P-PROFILE-EMPTY',
  'P-AWAY-NEXT',
  'P-LATE-NEXT',
  'P-GOALS',
  'P-GEAR-INCOMPLETE',
  'P-LEVEL-MISSING',
  'P-CONTACTS-MISSING',
  'P-NAME-MISSING',
  'P-ACTUALIZE',
  'P-CHECKLIST',
  'P-SUBS-EMPTY',
  'P-GOAL-UNASSIGNED',
]

const ПОРЯДОК_ПАТИ = [
  'T-PA-EXPIRED',
  'T-PA-EXPIRING',
  'T-PA-MISSING',
  'T-AL-EXPIRED',
  'T-AL-EXPIRING',
  'T-AL-MISSING',
  'T-CONTACTS-MISSING',
  'T-EMPTY-CHAR',
  'T-GEAR-INCOMPLETE',
  'T-LEVEL-MISSING',
  'T-ROLE-MISSING',
  'T-PRIME-MISSING',
  'T-ABSENCE-NEXT',
  'T-LATE-NEXT',
  'T-DATA-STALE',
  'T-SUBS-EMPTY',
  'T-ATTENDANCE-LOW',
  'T-NAME-MISSING',
  'T-DUPLICATE-NAMES',
  'T-SETS-INCOMPLETE',
  'T-GOALS-UNASSIGNED',
]

const РАНГ_ТОНА: Record<ТонПовода, number> = { bad: 0, warn: 1, info: 2 }

/** Короткие подписи слотов: в строке повода длинные не помещаются. */
const СЛОТ_КОРОТКО: Record<string, string> = {
  rhand: 'правая рука',
  lhand: 'левая рука',
  head: 'шлем',
  chest: 'верх',
  legs: 'низ',
  gloves: 'перчатки',
  feet: 'ботинки',
  neck: 'ожерелье',
  ear: 'серьги',
  ring: 'кольца',
}

function имя(c: Char | undefined): string {
  return c?.name.trim() || 'Без имени'
}

function перечислить(значения: string[], предел = 6): string {
  if (значения.length <= предел) return значения.join(', ')
  return `${значения.slice(0, предел).join(', ')} и ещё ${значения.length - предел}`
}

function днейНазад(дней: number): string {
  if (дней <= 0) return 'сегодня'
  if (дней === 1) return 'вчера'
  return `${дней} ${plural(дней, 'день', 'дня', 'дней')} назад`
}

function склонениеЦелей(n: number): string {
  return `${n} ${plural(n, 'цель', 'цели', 'целей')}`
}

function строкаГотовности(
  c: Char,
  готовность: ОсновнаяСводка,
): { занято: number; всего: number; свободные: string[] } {
  const ряд = готовность.поПерсонажам.find((п) => п.charId === c.id)
  const свободные: string[] = []
  let занято = 0
  let всего = 0
  for (const слот of SLOT_KEYS) {
    const максимум = SLOT_MAX[слот]
    всего += максимум
    const ячейки = c.slots?.[слот] ?? []
    let занятоВСлоте = 0
    for (let i = 0; i < максимум; i++) if (ячейки[i]) занятоВСлоте++
    занято += занятоВСлоте
    const свободно = максимум - занятоВСлоте
    if (свободно > 0) {
      const подпись = СЛОТ_КОРОТКО[слот] ?? слот
      свободные.push(свободно > 1 ? `${подпись} (${свободно})` : подпись)
    }
  }
  return { занято: ряд?.занято ?? занято, всего: ряд?.всего ?? всего, свободные }
}

function пустойПрофиль(
  c: Char,
  готовность: ОсновнаяСводка,
): boolean {
  const ряд = строкаГотовности(c, готовность)
  return !c.cls.trim() || ряд.занято === 0
}

function последнееОбновление(c: Char, db: Db): string | null {
  if (c.updatedAt && Number.isFinite(Date.parse(c.updatedAt))) return c.updatedAt
  let последняя: string | null = null
  for (const запись of db.history ?? []) {
    if (запись.charId !== c.id) continue
    if (!последняя || запись.ts > последняя) последняя = запись.ts
  }
  return последняя
}

function предметСловами(
  предмет: { itemId: number; mod?: number; rare?: boolean },
  catalog?: CatalogApi,
): string {
  const название = catalog?.nameOf(предмет.itemId) ?? `Предмет #${предмет.itemId}`
  const заточка = предмет.mod ? ` +${предмет.mod}` : ''
  const редкий = предмет.rare ? ' (ред.)' : ''
  return `${название}${заточка}${редкий}`
}

function активныеЦели(db: Db) {
  return db.goals.filter(
    (цель) => !цель.rejected && цель.items.some((предмет) => !предмет.готово),
  )
}

function отсортировать(поводы: ПоводВнимания[], порядок: string[]): ПоводВнимания[] {
  return [...поводы].sort((a, b) => {
    const тон = РАНГ_ТОНА[a.tone] - РАНГ_ТОНА[b.tone]
    if (тон !== 0) return тон
    return порядок.indexOf(a.id) - порядок.indexOf(b.id)
  })
}

export function собратьВнимание(вход: ВходВнимания): {
  личные: ПоводВнимания[]
  пати: ПоводВнимания[]
} {
  const {
    db,
    сегодня,
    сейчас,
    основные,
    явка30,
    готовность,
    премиум,
    автолут,
    комплекты,
    следующий,
    праймы7,
    праймы14,
    часовойПояс,
    ownCharId,
    catalog,
    checklist,
    днейБезОбновления,
    скрыто,
  } = вход

  const own = ownCharId ? db.chars.find((c) => c.id === ownCharId) : undefined
  const местноеОкно =
    следующий ? userWindow(следующий.день, следующий.окно, часовойПояс) : null
  const окноСловами = местноеОкно ? formatZoneWindow(местноеОкно) : ''
  const датаСледующего = следующий ? датыСловами([следующий.день]) : ''
  const личные: ПоводВнимания[] = []
  const пати: ПоводВнимания[] = []

  /* ------------------------------------------------------------- личное */

  if (own && !вход.master) {
    const осталось = paLeft(own.pa, сегодня)
    if (осталось !== null && осталось <= 0) {
      личные.push({
        id: 'P-PA-EXPIRED',
        scope: 'me',
        tone: 'bad',
        tag: 'ПА',
        title: 'Премиум истёк',
        count: 1,
        note: `ПА закончился ${днейНазад(-осталось)}, ${formatDay(paUntil(own.pa!, сегодня))}. Персонаж без премиума.`,
      })
    } else if (осталось !== null && осталось <= 7) {
      личные.push({
        id: 'P-PA-EXPIRING',
        scope: 'me',
        tone: 'warn',
        tag: 'ПА',
        title: 'Премиум заканчивается',
        count: осталось,
        note: `Осталось ${осталось} ${plural(осталось, 'день', 'дня', 'дней')}, до ${formatDay(paUntil(own.pa!, сегодня))}.`,
      })
    } else if (осталось === null) {
      личные.push({
        id: 'P-PA-MISSING',
        scope: 'me',
        tone: 'warn',
        tag: 'ПА',
        title: 'ПА не указан',
        count: 1,
        note: 'Дата покупки и срок не заполнены — срок не проверить.',
      })
    }

    const алОсталось = autolootLeft(own.autoloot, сегодня)
    if (алОсталось !== null && алОсталось <= 0) {
      личные.push({
        id: 'P-AL-EXPIRED',
        scope: 'me',
        tone: 'bad',
        tag: 'АЛ',
        title: 'Автолут истёк',
        count: 1,
        note: `Автолут закончился ${днейНазад(-алОсталось)}, ${formatDay(autolootUntil(own.autoloot!, сегодня))}. Персонаж без автолута.`,
      })
    } else if (алОсталось !== null && алОсталось <= 7) {
      личные.push({
        id: 'P-AL-EXPIRING',
        scope: 'me',
        tone: 'warn',
        tag: 'АЛ',
        title: 'Автолут заканчивается',
        count: алОсталось,
        note: `Осталось ${алОсталось} ${plural(алОсталось, 'день', 'дня', 'дней')}, до ${formatDay(autolootUntil(own.autoloot!, сегодня))}.`,
      })
    } else if (алОсталось === null) {
      личные.push({
        id: 'P-AL-MISSING',
        scope: 'me',
        tone: 'warn',
        tag: 'АЛ',
        title: 'Автолут не указан',
        count: 1,
        note: 'Дата покупки и срок не заполнены — срок не проверить.',
      })
    }

    const ряд = строкаГотовности(own, готовность)
    const пустой = пустойПрофиль(own, готовность)
    if (пустой) {
      const причины = [
        !own.cls.trim() ? 'не задан класс' : '',
        ряд.занято === 0 ? `${ряд.занято} из ${ряд.всего} слотов` : '',
      ].filter(Boolean)
      личные.push({
        id: 'P-PROFILE-EMPTY',
        scope: 'me',
        tone: 'bad',
        tag: '!',
        title: 'Профиль не заполнен',
        count: 1,
        note: `${причины.join(', ')}.`,
      })
    }

    if (следующий && own.away?.[следующий.день]) {
      const свои = праймы14.filter((д) => own.away?.[д])
      личные.push({
        id: 'P-AWAY-NEXT',
        scope: 'me',
        tone: 'bad',
        tag: 'К',
        title: 'Вы не сможете прийти на прайм',
        count: свои.length,
        note: `Отмечены отсутствующим ${датаСледующего}, в день прайма ${окноСловами}.${свои.length > 1 ? ` Ещё ${свои.length - 1} ${plural(свои.length - 1, 'день', 'дня', 'дней')} в ближайшие 14 дней.` : ''}`,
      })
    } else if (следующий && own.late?.[следующий.день]) {
      const свои = праймы14.filter((д) => own.late?.[д] && !own.away?.[д])
      личные.push({
        id: 'P-LATE-NEXT',
        scope: 'me',
        tone: 'warn',
        tag: 'О',
        title: 'Вы опоздаете на прайм',
        count: свои.length,
        note: `Отмечено опоздание на ${датаСледующего}, в день прайма ${окноСловами}.${свои.length > 1 ? ` Ещё ${свои.length - 1} ${plural(свои.length - 1, 'день', 'дня', 'дней')} в ближайшие 14 дней.` : ''}`,
      })
    }

    const моиЦели = активныеЦели(db).filter((цель) => цель.forCharId === own.id)
    const моиПредметы = моиЦели.flatMap((цель) =>
      цель.items.filter((предмет) => !предмет.готово),
    )
    if (моиПредметы.length > 0) {
      const первые = моиПредметы.slice(0, 3).map((п) => предметСловами(п, catalog))
      const ещё = моиПредметы.length > 3 ? ` и ещё ${моиПредметы.length - 3}` : ''
      личные.push({
        id: 'P-GOALS',
        scope: 'me',
        tone: моиЦели.some((цель) => цель.priority === 1) ? 'bad' : 'warn',
        tag: 'Ц',
        title: 'Цели ждут',
        count: моиПредметы.length,
        note: `Не добыто ${моиПредметы.length} ${plural(моиПредметы.length, 'предмет', 'предмета', 'предметов')}: ${первые.join(', ')}${ещё}.`,
      })
    }

    if (!пустой && own.cls.trim() && ряд.занято > 0 && ряд.занято < ряд.всего) {
      const свободно = ряд.всего - ряд.занято
      const слоты = ряд.свободные.slice(0, 3)
      const ещё = ряд.свободные.length > 3 ? ` и ещё ${ряд.свободные.length - 3}` : ''
      личные.push({
        id: 'P-GEAR-INCOMPLETE',
        scope: 'me',
        tone: 'warn',
        tag: 'Э',
        title: 'Экипировка не собрана',
        count: свободно,
        note: `Свободно ${свободно} из ${ряд.всего}: ${слоты.join(', ')}${ещё}.`,
      })
    }

    if (!пустой && own.cls.trim() && own.level <= 0) {
      личные.push({
        id: 'P-LEVEL-MISSING',
        scope: 'me',
        tone: 'warn',
        tag: 'УР',
        title: 'Не указан уровень',
        count: 1,
        note: 'Средний уровень пати считается без вас.',
      })
    }

    if (!естьСвязь(own)) {
      личные.push({
        id: 'P-CONTACTS-MISSING',
        scope: 'me',
        tone: 'warn',
        tag: '@',
        title: 'Нет канала связи',
        count: 1,
        note: 'Не заполнены телефон, телеграм и дискорд.',
      })
    }

    if (!own.name.trim()) {
      личные.push({
        id: 'P-NAME-MISSING',
        scope: 'me',
        tone: 'warn',
        tag: 'И',
        title: 'Не задан ник',
        count: 1,
        note: 'В списках вы будете «Без имени».',
      })
    }

    const последнее = последнееОбновление(own, db)
    /*
     * Считаем не «полные сутки», а прошедшее время: персонаж, которого не
     * трогали 5 дней и 2 часа, уже не обновлялся больше пяти дней. Иначе
     * напоминание опаздывало бы почти на сутки.
     */
    const прошлоСОбновления = последнее
      ? сейчас.getTime() - Date.parse(последнее)
      : null
    if (прошлоСОбновления !== null && прошлоСОбновления > 5 * 86_400_000) {
      const днейБезПравки = Math.floor(прошлоСОбновления / 86_400_000)
      личные.push({
        id: 'P-ACTUALIZE',
        scope: 'me',
        tone: 'info',
        tag: 'А',
        title: 'Актуализируйте данные',
        count: днейБезПравки,
        note: `Последнее обновление — ${днейНазад(днейБезПравки)}. Проверьте экипировку, уровень и контакты.`,
        hide: 'five-days',
      })
    }

    const неотмечено = checklist.всего - checklist.готово
    if (следующий && следующий.доНачала <= 48 * 60 && неотмечено > 0) {
      личные.push({
        id: 'P-CHECKLIST',
        scope: 'me',
        tone: 'info',
        tag: '✓',
        title: 'Чеклист к прайму',
        count: `${checklist.готово} / ${checklist.всего}`,
        note: checklist.первый
          ? `Осталось: «${checklist.первый}»${неотмечено > 1 ? ` и ещё ${неотмечено - 1}` : ''}.`
          : 'Осталось пройти чеклист.',
        hide: 'today',
      })
    }

    if (own.subUnlocked && !own.subs.some((саб) => саб.cls.trim())) {
      личные.push({
        id: 'P-SUBS-EMPTY',
        scope: 'me',
        tone: 'info',
        tag: 'С',
        title: 'Сабы не заполнены',
        count: 1,
        note: 'Квест на саб пройден, но ни один саб не добавлен.',
      })
    }

    const моиБезПерсонажа = активныеЦели(db).filter(
      (цель) => цель.создатель === own.id && !цель.forCharId,
    )
    if (моиБезПерсонажа.length > 0) {
      личные.push({
        id: 'P-GOAL-UNASSIGNED',
        scope: 'me',
        tone: 'info',
        tag: 'Ц',
        title: моиБезПерсонажа.length === 1 ? 'Цель без персонажа' : 'Цели без персонажа',
        count: моиБезПерсонажа.length,
        note: `${склонениеЦелей(моиБезПерсонажа.length)} вы завели, но ни к кому не привязали.`,
      })
    }
  }

  /* --------------------------------------------------------------- пати */

  const неСвои = (c: Char) => c.id !== ownCharId

  const истёкшие = премиум.поПерсонажам.filter(
    (п): п is typeof п & { осталось: number } =>
      п.осталось !== null && п.осталось <= 0,
  )
  if (истёкшие.length > 0) {
    пати.push({
      id: 'T-PA-EXPIRED',
      scope: 'party',
      tone: 'bad',
      tag: 'ПА',
      title: 'Премиум истёк',
      count: истёкшие.length,
      note: `${перечислить(истёкшие.map((п) => п.имя))} — без премиума; проверить, не мешает ли это прайму.`,
    })
  }

  const истекают = премиум.поПерсонажам.filter(
    (п): п is typeof п & { осталось: number } =>
      п.осталось !== null && п.осталось > 0 && п.осталось <= 7 && п.charId !== ownCharId,
  )
  if (истекают.length > 0) {
    пати.push({
      id: 'T-PA-EXPIRING',
      scope: 'party',
      tone: 'warn',
      tag: 'ПА',
      title: 'Премиум заканчивается',
      count: истекают.length,
      note: истекают
        .map(
          (п) =>
            `${п.имя} — ${п.осталось} ${plural(п.осталось, 'день', 'дня', 'дней')} (до ${formatDay(isoKey(addDays(parseKey(сегодня), п.осталось)))})`,
        )
        .join(' · '),
    })
  }

  const безПА = премиум.поПерсонажам.filter(
    (п) => п.осталось === null && п.charId !== ownCharId,
  )
  if (безПА.length > 0) {
    пати.push({
      id: 'T-PA-MISSING',
      scope: 'party',
      tone: 'warn',
      tag: 'ПА',
      title: 'ПА не указан',
      count: безПА.length,
      note: `${безПА.length} ${plural(безПА.length, 'человек', 'человека', 'человек')} не заполнили дату премиума — срок таких людей проверка пропускает.`,
    })
  }

  const алИстёкшие = автолут.поПерсонажам.filter(
    (п): п is typeof п & { осталось: number } =>
      п.осталось !== null && п.осталось <= 0,
  )
  if (алИстёкшие.length > 0) {
    пати.push({
      id: 'T-AL-EXPIRED',
      scope: 'party',
      tone: 'bad',
      tag: 'АЛ',
      title: 'Автолут истёк',
      count: алИстёкшие.length,
      note: `${перечислить(алИстёкшие.map((п) => п.имя))} — без автолута; добыча не подбирается автоматически.`,
    })
  }

  const алИстекают = автолут.поПерсонажам.filter(
    (п): п is typeof п & { осталось: number } =>
      п.осталось !== null &&
      Number.isFinite(п.осталось) &&
      п.осталось > 0 &&
      п.осталось <= 7 &&
      п.charId !== ownCharId,
  )
  if (алИстекают.length > 0) {
    пати.push({
      id: 'T-AL-EXPIRING',
      scope: 'party',
      tone: 'warn',
      tag: 'АЛ',
      title: 'Автолут заканчивается',
      count: алИстекают.length,
      note: алИстекают
        .map(
          (п) =>
            `${п.имя} — ${п.осталось} ${plural(п.осталось, 'день', 'дня', 'дней')} (до ${formatDay(isoKey(addDays(parseKey(сегодня), п.осталось)))})`,
        )
        .join(' · '),
    })
  }

  const безАЛ = автолут.поПерсонажам.filter(
    (п) => п.осталось === null && п.charId !== ownCharId,
  )
  if (безАЛ.length > 0) {
    пати.push({
      id: 'T-AL-MISSING',
      scope: 'party',
      tone: 'warn',
      tag: 'АЛ',
      title: 'Автолут не указан',
      count: безАЛ.length,
      note: `${безАЛ.length} ${plural(безАЛ.length, 'человек', 'человека', 'человек')} не заполнили дату автолута — срок таких людей проверка пропускает.`,
    })
  }

  const безСвязи = db.chars.filter(
    (c) => c.affil !== 'window' && неСвои(c) && !естьСвязь(c),
  )
  if (безСвязи.length > 0) {
    пати.push({
      id: 'T-CONTACTS-MISSING',
      scope: 'party',
      tone: 'warn',
      tag: '@',
      title: 'Нет канала связи',
      count: безСвязи.length,
      note: `${перечислить(безСвязи.map(имя))} — без телефона, телеграма или дискорда.`,
    })
  }

  const пустые = db.chars.filter(
    (c) => неСвои(c) && пустойПрофиль(c, готовность),
  )
  if (пустые.length > 0) {
    пати.push({
      id: 'T-EMPTY-CHAR',
      scope: 'party',
      tone: 'bad',
      tag: '!',
      title: 'Пустой персонаж',
      count: пустые.length,
      note: перечислить(
        пустые.map((c) => {
          const ряд = строкаГотовности(c, готовность)
          const причины = [
            !c.cls.trim() ? 'не задан класс' : '',
            ряд.занято === 0 ? `${ряд.занято} из ${ряд.всего} слотов` : '',
          ].filter(Boolean)
          return `${имя(c)} — ${причины.join(', ')}`
        }),
        4,
      ),
    })
  }

  const неполнаяЭкипировка = db.chars.filter((c) => {
    if (!неСвои(c) || пустойПрофиль(c, готовность) || !c.cls.trim()) return false
    const ряд = строкаГотовности(c, готовность)
    return ряд.занято > 0 && ряд.занято < ряд.всего
  })
  if (неполнаяЭкипировка.length > 0) {
    пати.push({
      id: 'T-GEAR-INCOMPLETE',
      scope: 'party',
      tone: 'warn',
      tag: 'Э',
      title: 'Экипировка не собрана',
      count: неполнаяЭкипировка.length,
      note: перечислить(
        неполнаяЭкипировка.map((c) => {
          const ряд = строкаГотовности(c, готовность)
          const слоты = ряд.свободные.slice(0, 2)
          const ещё = ряд.свободные.length > 2 ? ` и ещё ${ряд.свободные.length - 2}` : ''
          return `${имя(c)} — не занято: ${слоты.join(', ')}${ещё} (${ряд.занято} из ${ряд.всего})`
        }),
        4,
      ),
    })
  }

  const безУровня = db.chars.filter((c) => {
    if (!неСвои(c) || пустойПрофиль(c, готовность) || !c.cls.trim()) return false
    return c.level <= 0
  })
  if (безУровня.length > 0) {
    пати.push({
      id: 'T-LEVEL-MISSING',
      scope: 'party',
      tone: 'warn',
      tag: 'УР',
      title: 'Не указан уровень',
      count: безУровня.length,
      note: `${перечислить(безУровня.map(имя))} — средний уровень считается без них.`,
    })
  }

  /*
   * «Состав» по ролям сверяется с сохранённым в настройках пати составом:
   * у старой пати без поля — норматив 4 ДД, 2 хила, 1 бард, 1 баф, 1 танк.
   * Считаются именно основы «Состава» (roster): «Десятка» и «Окно» —
   * источник замен, а не часть норматива. Роль, которой не хватает, можно
   * закрыть сабом — тогда повод жёлтый, а не красный.
   */
  const ролейОснов = new Map<string, number>()
  for (const c of основные) {
    if (c.affil !== 'roster') continue
    const роль = roleOfClass(c.cls)
    if (роль === 'без роли') continue
    ролейОснов.set(роль, (ролейОснов.get(роль) ?? 0) + 1)
  }
  const нехватка = составПоРолям(db.composition).map((норма) => ({
    role: норма.role,
    нехватка: Math.max(0, норма.need - (ролейОснов.get(норма.role) ?? 0)),
  })).filter((н) => н.нехватка > 0)
  if (нехватка.length > 0) {
    const ролиСабов = new Set(db.chars.flatMap((c) => rolesOfSubs(c)))
    const неЗакрыты = нехватка.filter((н) => !ролиСабов.has(н.role))
    const закрытыСабами = нехватка.filter((н) => ролиСабов.has(н.role))
    const словами = (список: typeof нехватка) =>
      список
        .map((н) => {
          const подпись = н.role === 'ДД' ? 'ДД' : РОЛЬ_ПОДПИСЬ[н.role].toLowerCase()
          return `${подпись} — ${н.нехватка}`
        })
        .join(', ')
    пати.push({
      id: 'T-ROLE-MISSING',
      scope: 'party',
      tone: неЗакрыты.length > 0 ? 'bad' : 'warn',
      tag: 'Р',
      title: 'Роль не закрыта',
      count: нехватка.reduce((сумма, н) => сумма + н.нехватка, 0),
      note:
        неЗакрыты.length > 0 && закрытыСабами.length > 0
          ? `В составе не хватает: ${словами(неЗакрыты)}. Сабы закрывают: ${словами(закрытыСабами)}.`
          : неЗакрыты.length > 0
            ? `В составе не хватает: ${словами(неЗакрыты)}.`
            : `В основах не хватает: ${словами(нехватка)}; сабы их закрывают — проверьте, кто будет играть.`,
    })
  }

  /*
   * «Прайм не задан» покрывает и рваное время: для состава это одна и та же
   * проблема — непонятно, когда собираться. Окна сравниваются уже в поясе
   * пользователя: при переходе на летнее время московские 21:00 могут стать
   * разными местными часами, и это действительно разные окна.
   */
  const окна7 = праймы7.flatMap((день) => {
    const состояние = primeOf(db.schedule, день)
    if (состояние.kind !== 'окно') return []
    const местное = userWindow(день, состояние.window, часовойПояс)
    return [
      {
        label: formatZoneWindow(местное),
        key: `${местное.from.minutes}:${местное.to.minutes}:${dayShiftBetween(местное.from.key, местное.to.key)}`,
      },
    ]
  })
  const окна7Словами = [...new Map(окна7.map((о) => [о.key, о.label])).values()]
  if (праймы7.length === 0 || окна7Словами.length > 1) {
    пати.push({
      id: 'T-PRIME-MISSING',
      scope: 'party',
      tone: 'bad',
      tag: 'ПР',
      title: 'Прайм не задан',
      count: праймы7.length === 0 ? 7 : окна7Словами.length,
      note:
        праймы7.length === 0
          ? 'На ближайшие 7 дней окна нет — составу не на что ориентироваться.'
          : `Окна разного времени: ${окна7Словами.join(', ')}.`,
    })
  }

  const отсутствуют = следующий
    ? db.chars.filter((c) => неСвои(c) && c.away?.[следующий.день])
    : []
  if (отсутствуют.length > 0) {
    пати.push({
      id: 'T-ABSENCE-NEXT',
      scope: 'party',
      tone: 'bad',
      tag: 'К',
      title: 'Не придут на ближайший прайм',
      count: отсутствуют.length,
      note: `${перечислить(отсутствуют.map(имя))} — ${датаСледующего}, ${окноСловами}.`,
    })
  }

  const опаздывают = следующий
    ? db.chars.filter(
        (c) => неСвои(c) && !c.away?.[следующий.день] && c.late?.[следующий.день],
      )
    : []
  if (опаздывают.length > 0) {
    пати.push({
      id: 'T-LATE-NEXT',
      scope: 'party',
      tone: 'warn',
      tag: 'О',
      title: 'Опоздают на ближайший прайм',
      count: опаздывают.length,
      note: `${перечислить(опаздывают.map(имя))} — ${датаСледующего}, ${окноСловами}.`,
    })
  }

  if (днейБезОбновления !== null && днейБезОбновления >= 7) {
    пати.push({
      id: 'T-DATA-STALE',
      scope: 'party',
      tone: 'warn',
      tag: 'БД',
      title: 'Данные давно не обновлялись',
      count: днейБезОбновления,
      note: `Последнее изменение — ${днейНазад(днейБезОбновления)}. Если правки были, синхронизация могла отвалиться.`,
    })
  }

  const безСабов = db.chars.filter(
    (c) => неСвои(c) && c.subUnlocked && !c.subs.some((саб) => саб.cls.trim()),
  )
  if (безСабов.length > 0) {
    пати.push({
      id: 'T-SUBS-EMPTY',
      scope: 'party',
      tone: 'info',
      tag: 'С',
      title: 'Сабы не заполнены',
      count: безСабов.length,
      note: `${перечислить(безСабов.map(имя))} — квест пройден, но сабы не добавлены.`,
    })
  }

  const низкаяЯвка =
    явка30.праймов >= 3
      ? явка30.поПерсонажам.filter((п) => п.доля >= 50 && п.charId !== ownCharId)
      : []
  if (низкаяЯвка.length > 0) {
    пати.push({
      id: 'T-ATTENDANCE-LOW',
      scope: 'party',
      tone: 'warn',
      tag: 'Я',
      title: 'Низкая явка',
      count: низкаяЯвка.length,
      note: перечислить(
        низкаяЯвка.map(
          (п) => `${п.имя} — ${п.пропусков} из ${явка30.праймов} праймов`,
        ),
        4,
      ),
    })
  }

  const безИмён = db.chars.filter((c) => неСвои(c) && !c.name.trim())
  if (безИмён.length > 0) {
    пати.push({
      id: 'T-NAME-MISSING',
      scope: 'party',
      tone: 'warn',
      tag: 'И',
      title: 'Без имени',
      count: безИмён.length,
      note: `${безИмён.length} ${plural(безИмён.length, 'персонаж', 'персонажа', 'персонажей')} без ника — в списках и целях их не отличить.`,
    })
  }

  const поНикам = new Map<string, string[]>()
  for (const c of db.chars) {
    if (!неСвои(c)) continue
    const ник = c.name.trim()
    if (!ник) continue
    const люди = поНикам.get(ник) ?? []
    люди.push(c.id)
    поНикам.set(ник, люди)
  }
  const одинаковые = [...поНикам.entries()].filter(([, люди]) => люди.length > 1)
  if (одинаковые.length > 0) {
    пати.push({
      id: 'T-DUPLICATE-NAMES',
      scope: 'party',
      tone: 'info',
      tag: 'И',
      title: 'Одинаковые ники',
      count: одинаковые.length,
      note: перечислить(
        одинаковые.map(
          ([ник, люди]) =>
            `${ник} — ${люди.length} ${plural(люди.length, 'персонаж', 'персонажа', 'персонажей')}`,
        ),
        4,
      ),
    })
  }

  const неполныеКомплекты: string[] = []
  for (const c of db.chars) {
    if (!неСвои(c) || пустойПрофиль(c, готовность)) continue
    for (const комплект of комплекты) {
      const человек = комплект.поЛюдям.find((п) => п.charId === c.id)
      if (!человек) continue
      if (человек.надето > 0 && человек.надето < комплект.всего) {
        неполныеКомплекты.push(
          `${имя(c)} — ${комплект.set.name}: ${человек.надето}/${комплект.всего}`,
        )
        break
      }
    }
  }
  if (неполныеКомплекты.length > 0) {
    пати.push({
      id: 'T-SETS-INCOMPLETE',
      scope: 'party',
      tone: 'info',
      tag: 'КМ',
      title: 'Комплекты не собраны',
      count: неполныеКомплекты.length,
      note: перечислить(неполныеКомплекты, 4),
    })
  }

  const безПерсонажа = активныеЦели(db).filter(
    (цель) => !цель.forCharId && (!ownCharId || цель.создатель !== ownCharId),
  )
  if (безПерсонажа.length > 0) {
    пати.push({
      id: 'T-GOALS-UNASSIGNED',
      scope: 'party',
      tone: 'info',
      tag: 'Ц',
      title: 'Цели без персонажа',
      count: безПерсонажа.length,
      note: `${склонениеЦелей(безПерсонажа.length)} ${безПерсонажа.length === 1 ? 'не привязана' : 'не привязаны'} к персонажу — непонятно, кто их закрывает.`,
    })
  }

  return {
    личные: отсортировать(
      личные.filter((повод) => !скрыто(повод.id)),
      ПОРЯДОК_ЛИЧНЫХ,
    ),
    пати: отсортировать(пати, ПОРЯДОК_ПАТИ),
  }
}
