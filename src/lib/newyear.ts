/**
 * Общие мелочи новогоднего оформления: случайный знак, случайная сцена
 * скринсейвера и обратный отсчёт до Нового года.
 *
 * Знак выбирается один раз на загрузку приложения, чтобы шапка приложения и
 * шапка лендинга не показывали разные варианты, если пользователь войдёт или
 * выйдет без перезагрузки страницы.
 */
import { plural } from './util'

export type NewYearLogoVariant = 'a' | 'b'
export type ScreensaverScene = 'a' | 'b'

let logoVariant: NewYearLogoVariant | null = null

/** Один случайный новогодний знак на загрузку: A «Полярная звезда» или B «Ёлочный шар». */
export function newYearLogoVariant(): NewYearLogoVariant {
  if (!logoVariant) logoVariant = Math.random() < 0.5 ? 'a' : 'b'
  return logoVariant
}

/** Случайная сцена для очередного показа скринсейвера. */
export function pickScreensaverScene(): ScreensaverScene {
  return Math.random() < 0.5 ? 'a' : 'b'
}

export interface CountdownUnit {
  value: string
  label: string
}

export interface NewYearCountdown {
  days: CountdownUnit
  hours: CountdownUnit
  minutes: CountdownUnit
  seconds: CountdownUnit
}

const COUNTDOWN_FORMS = {
  days: ['день', 'дня', 'дней'],
  hours: ['час', 'часа', 'часов'],
  minutes: ['минута', 'минуты', 'минут'],
  seconds: ['секунда', 'секунды', 'секунд'],
} as const

/**
 * Сколько осталось до ближайшего Нового года по местным часам.
 *
 * Считаем от полуночи 1 января следующего года: 31 декабря это ещё
 * наступающий праздник, а 1 января — уже следующий.
 */
export function readNewYearCountdown(now = new Date()): NewYearCountdown {
  const target = new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0, 0)
  const total = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000))
  const values = {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
  const unit = (key: keyof typeof COUNTDOWN_FORMS): CountdownUnit => {
    const forms = COUNTDOWN_FORMS[key]
    return {
      value: String(values[key]).padStart(2, '0'),
      label: plural(values[key], forms[0], forms[1], forms[2]),
    }
  }
  return {
    days: unit('days'),
    hours: unit('hours'),
    minutes: unit('minutes'),
    seconds: unit('seconds'),
  }
}
