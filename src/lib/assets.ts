/**
 * Пути к статическим файлам из public.
 *
 * Сборка использует относительный base ('./'), чтобы сайт работал и из
 * подпапки GitHub Pages. Но демо-пати открывается на уровень глубже (/demo/),
 * и обычный относительный путь там указывал бы в /demo/. Поэтому корень
 * сайта определяем по разметке страницы: у demo/index.html есть
 * data-page="demo". В dev-режиме и тестах BASE_URL обычно равен '/', и
 * помощник возвращает привычные корневые пути.
 */
function viteBase(): string {
  try {
    return import.meta.env.BASE_URL || './'
  } catch {
    return './'
  }
}

export function siteRoot(): string {
  const base = viteBase()
  // Абсолютный путь или полный адрес уже указывают на корень.
  if (base.startsWith('/') || /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(base)) {
    return base.endsWith('/') ? base : `${base}/`
  }
  if (typeof document !== 'undefined' && document.baseURI) {
    try {
      const demo = document.documentElement?.dataset?.page === 'demo'
      return new URL(demo ? '../' : './', document.baseURI).href
    } catch {
      /* некорректный адрес — останется относительный base */
    }
  }
  return base.endsWith('/') ? base : `${base}/`
}

/** Адрес файла из public от корня сайта; внешние ссылки и data: не трогаем. */
export function siteAsset(path: string | null | undefined): string {
  const value = String(path ?? '')
  if (!value) return ''
  if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(value) || value.startsWith('data:')) return value
  return `${siteRoot()}${value.replace(/^\/+/, '')}`
}
