/**
 * Общие мелочи новогоднего оформления: случайный знак и случайная сцена
 * скринсейвера.
 *
 * Знак выбирается один раз на загрузку приложения, чтобы шапка приложения и
 * шапка лендинга не показывали разные варианты, если пользователь войдёт или
 * выйдет без перезагрузки страницы.
 */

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
