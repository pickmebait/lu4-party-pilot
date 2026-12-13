/**
 * Проверка времени и цен рынка.
 *
 * Цена хранится моментом (epoch-ms), а показывается в поясе пользователя —
 * так же, как время в расписании и рейдах. Ошибка здесь не роняет сохранение,
 * но история цен начинает путать дни и «последнее обновление» врёт.
 *
 * Пояс передаётся в формат явно, поэтому проверка не зависит от часов машины.
 */
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ТЕСТ = `
import {
  formatAge,
  formatDate,
  formatDateTime,
  parsePrice,
  staleOf,
} from '@/lib/market.ts'

let пройдено = 0
const ошибки: string[] = []

const равно = (подпись: string, получили: unknown, ждём: unknown) => {
  пройдено++
  const a = JSON.stringify(получили)
  const b = JSON.stringify(ждём)
  if (a !== b) ошибки.push(подпись + '\\n      получили: ' + a + '\\n      ждём:     ' + b)
}

const правда = (подпись: string, условие: boolean) => {
  пройдено++
  if (!условие) ошибки.push(подпись)
}

/* ---------------------------------------------------------- время в поясе */

/* 10 января 2026, 20:30 UTC: в Москве ещё 23:30, во Владивостоке уже 06:30. */
const МОМЕНТ = Date.UTC(2026, 0, 10, 20, 30)

равно('дата в поясе пользователя', formatDate(МОМЕНТ, 'Europe/Moscow'), '10 янв. 26')
равно('восточный пояс переводит дату на следующие сутки', formatDate(МОМЕНТ, 'Asia/Vladivostok'), '11 янв. 26')
равно('время в поясе пользователя', formatDateTime(МОМЕНТ, 'Europe/Moscow'), '10.01.26, 23:30')
равно('восточный пояс показывает своё время', formatDateTime(МОМЕНТ, 'Asia/Vladivostok'), '11.01.26, 06:30')
равно('пустая цена показывает прочерк', formatDate(null), '—')
равно('битое время показывает прочерк', formatDateTime(0), '—')

/* -------------------------------------------------------------- свежесть */

const сутки = 86_400_000
const история = [{ id: 'a', price: 10, at: МОМЕНТ }]
const свежая = staleOf(1, () => история, МОМЕНТ + 6 * сутки)
равно('свежесть считается в сутках', Math.floor(свежая.days ?? -1), 6)
равно('шесть суток — ещё не устарело', свежая.group, 'fresh')
равно('без цены свежести нет', staleOf(1, () => [], МОМЕНТ).group, 'none')
равно('возраст словами', formatAge(1), '1 день')
равно('возраст во множественном числе', formatAge(3), '3 дня')

/* ------------------------------------------------------------------ цены */

равно('цена с k', parsePrice('1.5k'), 1500)
равно('цена с kk', parsePrice('1,25kk'), 1250000)
равно('цена с пробелами', parsePrice('1 250 000'), 1250000)
равно('ноль не цена', parsePrice(0), null)
равно('пустая строка не цена', parsePrice(''), null)
равно('цена сверх потолка обрезается', parsePrice('9999999999999'), 999_999_999_999)

export default { пройдено, ошибки }
`

const папка = mkdtempSync(join(tmpdir(), 'рынок-'))
const вход = join(папка, 'тест.mts')
const выход = join(папка, 'тест.mjs')
writeFileSync(вход, ТЕСТ, 'utf8')

try {
  await build({
    entryPoints: [вход],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    outfile: выход,
    logLevel: 'silent',
    define: { 'import.meta.env.BASE_URL': '"/"' },
    alias: { '@': new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') },
  })
  const модуль = await import(pathToFileURL(выход).href)
  const { пройдено, ошибки } = модуль.default
  if (ошибки.length) {
    console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
    for (const о of ошибки) console.error('  ✗ ' + о)
    process.exit(1)
  }
  console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено})`)
} finally {
  rmSync(папка, { recursive: true, force: true })
}
