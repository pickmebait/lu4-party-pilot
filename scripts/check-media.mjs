/**
 * Проверка раздела «Медиа»: разбор ссылок YouTube, теги, поиск, обложки,
 * слияние медиатеки и ключевые куски интерфейса и прав.
 */
import { build } from 'esbuild'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const читать = (путь) =>
  readFileSync(new URL(`../${путь}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const ТЕСТ = `
import {
  MEDIA_TAGS,
  cleanMediaTags,
  formatMediaDuration,
  highlightMediaText,
  mediaArtUri,
  mediaDateLabel,
  mediaSearch,
  mediaSort,
  mediaThumbUrl,
  mediaWatchUrl,
  normalizeMedia,
  parseYouTube,
} from '@/lib/media.ts'
import { слитьБазы, слитьМедиа } from '@/lib/dbMerge.ts'
import { слитьСвое, ктоЗатронут } from '@/lib/merge.ts'

let пройдено = 0
const ошибки: string[] = []

const равно = (подпись, получили, ждём) => {
  пройдено++
  const a = JSON.stringify(получили)
  const b = JSON.stringify(ждём)
  if (a !== b) ошибки.push(подпись + '\\n      получили: ' + a + '\\n      ждём:     ' + b)
}

const правда = (подпись, условие) => {
  пройдено++
  if (!условие) ошибки.push(подпись)
}

/* ----------------------------------------------------------- ссылки */

равно('watch-ссылка разбирается', parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.id, 'dQw4w9WgXcQ')
равно('короткая ссылка youtu.be', parseYouTube('https://youtu.be/dQw4w9WgXcQ?t=42')?.id, 'dQw4w9WgXcQ')
равно('Shorts', parseYouTube('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.id, 'dQw4w9WgXcQ')
равно('embed', parseYouTube('https://www.youtube.com/embed/dQw4w9WgXcQ')?.id, 'dQw4w9WgXcQ')
равно('live', parseYouTube('https://www.youtube.com/live/dQw4w9WgXcQ')?.id, 'dQw4w9WgXcQ')
равно('ссылка без протокола', parseYouTube('youtube.com/watch?v=dQw4w9WgXcQ')?.id, 'dQw4w9WgXcQ')
равно('голый id', parseYouTube('dQw4w9WgXcQ')?.id, 'dQw4w9WgXcQ')
равно('чужой домен не принимается', parseYouTube('https://example.com/watch?v=dQw4w9WgXcQ'), null)
равно('мусор не принимается', parseYouTube('просто текст'), null)
равно('короткий id не принимается', parseYouTube('https://www.youtube.com/watch?v=short'), null)
равно('пустая строка не принимается', parseYouTube('   '), null)
равно(
  'каноническая ссылка',
  parseYouTube('https://youtu.be/dQw4w9WgXcQ')?.url,
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
)
равно('обложка с i.ytimg', mediaThumbUrl('dQw4w9WgXcQ'), 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')
равно(
  'ссылка с секундой старта',
  mediaWatchUrl({ youtubeId: 'dQw4w9WgXcQ' }, 95),
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=95s',
)

/* ----------------------------------------------------------- теги */

равно(
  'список тегов ровно как просили',
  MEDIA_TAGS.map((t) => t.label),
  ['Дейли', 'Осады', 'Эпики', 'Олимп', 'Гайды', 'Хихи-хаха'],
)
равно(
  'неизвестные теги отбрасываются, дубли и лишние убираются',
  cleanMediaTags(['siege', 'wrong', 'siege', 'daily', 'epic', 'fun', 'guides']),
  ['siege', 'daily', 'epic'],
)
равно('пустой список тегов', cleanMediaTags(null), [])

/* ----------------------------------------------------- нормализация */

const baseVideo = {
  id: 'v1',
  youtubeId: 'dQw4w9WgXcQ',
  title: '  Осада   Гирана  ',
  description: '  Бой за замок  ',
  tags: ['siege', 'epic', 'daily', 'fun', 'wrong'],
  authorCharId: '',
  authorName: '  Зарина ',
  addedAt: '2026-12-27T10:00:00+03:00',
  duration: 750,
  favorite: true,
  watched: false,
}
const norm = normalizeMedia({
  videos: [
    baseVideo,
    { ...baseVideo, id: 'v0', addedAt: '2026-12-26T10:00:00.000Z', favorite: false, watched: true },
    { ...baseVideo, id: 'bad-yt', youtubeId: 'short' },
    { ...baseVideo, id: 'bad-date', addedAt: 'вчера' },
    { ...baseVideo, id: 'no-title', title: '   ' },
    { ...baseVideo, id: 'v2', title: 'Второй', tags: ['fun'], authorName: '  ', authorCharId: 'c1', addedAt: '2026-12-28T10:00:00.000Z', duration: -5, public: true },
  ],
})
равно('в медиатеке остались только пригодные ролики', norm.videos.map((v) => v.id), ['v0', 'v1', 'v2'])
равно('старый ролик без отметки «публичный» считается непубличным', norm.videos[0].public, false)
равно('отметка «публичный» сохраняется', norm.videos[2].public, true)
равно(
  'небулева отметка «публичный» читается как нет',
  normalizeMedia({ videos: [{ ...baseVideo, id: 'p', public: 'да' }] }).videos[0].public,
  false,
)
равно('теги ролика чистятся и ограничены тремя', norm.videos[1].tags, ['siege', 'epic', 'daily'])
равно('название и описание обрезаются по краям', norm.videos[1].title, 'Осада Гирана')
равно('пустое authorCharId не пишется', 'authorCharId' in norm.videos[1], false)
равно('имя автора чистится', norm.videos[1].authorName, 'Зарина')
равно('пустое имя автора заменяется на Мастера', norm.videos[2].authorName, 'Мастер')
равно('authorCharId сохраняется', norm.videos[2].authorCharId, 'c1')
равно('отметки сохраняются как есть', [norm.videos[0].watched, norm.videos[0].favorite, 'favorite' in norm.videos[0]], [true, undefined, false])
равно('duration сохраняется только положительный', [norm.videos[1].duration, 'duration' in norm.videos[2]], [750, false])
равно('порядок фиксируется по времени добавления', norm.videos.map((v) => v.addedAt), [
  '2026-12-26T10:00:00.000Z',
  '2026-12-27T07:00:00.000Z',
  '2026-12-28T10:00:00.000Z',
])
равно('пустая/битая медиатека — пустой список', normalizeMedia(null), { videos: [] })

/* --------------------------------------------------------- поиск */

const pool = [
  { ...baseVideo, id: 'a', title: 'Осада Гирана', tags: ['siege'], authorName: 'Zarra', addedAt: '2026-12-20T10:00:00.000Z' },
  { ...baseVideo, id: 'b', title: 'Гайд по алхимии', description: 'Для новичков', tags: ['guides', 'daily'], authorName: 'Саргор', addedAt: '2026-12-22T10:00:00.000Z' },
  { ...baseVideo, id: 'c', title: 'Olympiad finals', tags: ['olymp'], authorName: 'Пик', addedAt: '2026-12-21T10:00:00.000Z' },
]
равно('поиск по названию', mediaSearch(pool, 'осада', []).map((v) => v.id), ['a'])
равно('поиск по описанию и автору', mediaSearch(pool, 'новичков саргор', []).map((v) => v.id), ['b'])
равно('поиск по подписи тега', mediaSearch(pool, 'олимп', []).map((v) => v.id), ['c'])
равно('один тег в фильтре', mediaSearch(pool, '', ['guides']).map((v) => v.id), ['b'])
равно('два тега — объединение', mediaSearch(pool, '', ['siege', 'olymp']).map((v) => v.id), ['a', 'c'])
равно('сортировка новых первой', mediaSort(pool, 'new').map((v) => v.id), ['b', 'c', 'a'])
равно('сортировка старых первой', mediaSort(pool, 'old').map((v) => v.id), ['a', 'c', 'b'])
равно('сортировка по названию', mediaSort(pool, 'title').map((v) => v.id), ['b', 'a', 'c'])
равно('подсветка запроса', highlightMediaText('Осада Гирана', 'осада'), [
  { text: 'Осада', match: true },
  { text: ' Гирана', match: false },
])
равно('формат длительности', [formatMediaDuration(47), formatMediaDuration(768), formatMediaDuration(3725)], ['0:47', '12:48', '1:02:05'])
равно(
  'дата по-человечески',
  mediaDateLabel(new Date(2026, 11, 27, 10).toISOString(), new Date(2026, 11, 27, 12)),
  'сегодня',
)

/* ------------------------------------------------------- обложки */

const artSiege = mediaArtUri('siege', 'abc')
const artDaily = mediaArtUri('daily', 'abc')
правда('обложка — data:image/svg+xml', artSiege.startsWith('data:image/svg+xml'))
правда('обложки разных тегов различаются', artSiege !== artDaily)
правда('обложка детерминирована', mediaArtUri('siege', 'abc') === artSiege)
правда('в обложке нет пробелов и кавычек', !/["'() ]/.test(artSiege.slice('data:image/svg+xml;charset=utf-8,'.length)))

/* ------------------------------------------------------ слияние */

const video = (id, over = {}) => ({
  id,
  youtubeId: 'dQw4w9WgXcQ',
  title: 'Ролик ' + id,
  tags: ['daily'],
  authorName: 'Мастер',
  addedAt: '2026-12-2' + id.slice(-1) + 'T10:00:00.000Z',
  ...over,
})
const mbase = (over = {}) => ({
  version: 21,
  updatedAt: '2026-12-27T10:00:00.000Z',
  updatedBy: 'Мастер',
  chars: [],
  warehouse: { stacks: [], log: [] },
  goals: [],
  sets: [],
  customNames: {},
  schedule: { prime: {}, primeTheme: {}, offs: [], checklist: [] },
  raids: { kills: {}, accounts: {}, favorites: [], queueHidden: [] },
  market: { prices: {}, favorites: [] },
  media: { videos: [] },
  composition: [],
  main: { masterTz: { mode: 'auto', zone: '' }, charTz: {} },
  charTags: {},
  ...over,
})

{
  const A = video('v1')
  const B = video('v2')
  const C = video('v3')
  const merged = слитьМедиа({ videos: [A] }, { videos: [A, B] }, { videos: [A, C] })
  равно('ролики обеих сторон складываются по id', merged.videos.map((v) => v.id), ['v1', 'v2', 'v3'])
}
{
  const A = { ...video('v1'), public: false }
  const mineEdit = { ...A, title: 'Моё название' }
  const merged = слитьМедиа({ videos: [A] }, { videos: [mineEdit] }, { videos: [{ ...A, favorite: true }] })
  равно('правки разных полей одного ролика не теряют друг друга', [merged.videos[0].title, merged.videos[0].favorite], ['Моё название', true])
}
{
  const A = { ...video('v1'), public: false }
  const merged = слитьМедиа(
    { videos: [A] },
    { videos: [{ ...A, title: 'Моё название' }] },
    { videos: [{ ...A, public: true }] },
  )
  равно('отметка «публичный» сливается отдельно от названия', [merged.videos[0].title, merged.videos[0].public], ['Моё название', true])
}
{
  const A = { ...video('v1'), public: false }
  const merged = слитьМедиа(
    { videos: [A] },
    { videos: [{ ...A, title: 'Моё название' }] },
    { videos: [{ ...A, title: 'Чужое название' }] },
  )
  равно('если одно поле ролика поменяли по-разному — остаётся локальное', [merged.videos[0].title, merged.videos[0].public], ['Моё название', false])
}
{
  const A = video('v1')
  const merged = слитьМедиа({ videos: [A] }, { videos: [A] }, { videos: [A] })
  равно('слияние старого ролика без отметки проставляет «нет»', merged.videos[0].public, false)
}
{
  const A = video('v1')
  const edited = { ...A, title: 'Правка' }
  равно(
    'пропущенная медиатека с одной стороны не стирает ролики',
    [
      слитьМедиа({ videos: [A] }, undefined, { videos: [A] }).videos.map((v) => v.id),
      слитьМедиа({ videos: [A] }, { videos: [A] }, undefined).videos.map((v) => v.id),
    ],
    [['v1'], ['v1']],
  )
  равно(
    'явно пустая медиатека остаётся удалением',
    [
      слитьМедиа({ videos: [A] }, { videos: [] }, { videos: [A] }).videos.map((v) => v.id),
      слитьМедиа({ videos: [A] }, { videos: [A] }, { videos: [] }).videos.map((v) => v.id),
    ],
    [[], []],
  )
}
{
  const A = video('v1')
  const B = video('v2')
  const C = video('v3')
  const merged = слитьМедиа({ videos: [A, B] }, { videos: [B] }, { videos: [A, B, C] })
  равно('удаление одной стороной сохраняется, чужие добавления остаются', merged.videos.map((v) => v.id), ['v2', 'v3'])
}
{
  const A = video('v1')
  const edited = { ...A, title: 'Правка' }
  const merged = слитьМедиа({ videos: [A] }, { videos: [edited] }, { videos: [] })
  равно('правка важнее удаления с другой стороны', merged.videos.map((v) => v.id), ['v1'])
}
{
  const merged = слитьМедиа(undefined, { videos: [video('v2')] }, { videos: [video('v1')] })
  равно('без основы ролики объединяются', merged.videos.map((v) => v.id), ['v1', 'v2'])
}
{
  const A = video('v1')
  const base = mbase({ media: { videos: [A] } })
  const mine = mbase({ media: { videos: [A, video('v2')] } })
  const server = mbase({ media: { videos: [A, video('v3')] } })
  const res = слитьБазы(base, mine, server)
  равно('слияние баз не спорит из-за медиатеки', res.конфликты, [])
  равно('слияние баз сохраняет оба новых ролика', res.db.media.videos.map((v) => v.id), ['v1', 'v2', 'v3'])
}
{
  const baseOld = mbase()
  delete baseOld.media
  const mine = mbase({ media: { videos: [video('v2')] } })
  const server = mbase({ media: { videos: [video('v1')] } })
  const res = слитьБазы(baseOld, mine, server)
  равно('старая основа без медиатеки не мешает слиянию', res.конфликты, [])
  равно('ролики обеих сторон при старой основе', res.db.media.videos.map((v) => v.id), ['v1', 'v2'])
}
{
  const base = mbase({ media: { videos: [video('v1')] } })
  const mine = mbase({ chars: [{ id: 'c1', name: 'Первый', cls: 'Sword', level: 75, affil: 'roster', slots: {}, subUnlocked: false, subs: [], away: {} }], media: { videos: [video('v1'), video('v2')] } })
  const server = mbase({ chars: [{ id: 'c1', name: 'Первый', cls: 'Sword', level: 75, affil: 'roster', slots: {}, subUnlocked: false, subs: [], away: {} }], media: { videos: [video('v1'), video('v3')] } })
  const res = слитьСвое(mine, server, 'c1', 'Первый', false, base)
  равно('токен персонажа при слиянии не теряет чужие ролики', res.db.media.videos.map((v) => v.id), ['v1', 'v2', 'v3'])
  правда('чужая правка медиатеки отмечается в списке изменений', ктоЗатронут(mine, server, 'c1', base).includes('медиа'))
}

export default { пройдено, ошибки }
`

const папка = mkdtempSync(join(tmpdir(), 'медиа-'))
const вход = join(папка, 'тест.mts')
const выход = join(папка, 'тест.mjs')
writeFileSync(вход, ТЕСТ, 'utf8')

let mediaTests
try {
  await build({
    entryPoints: [вход],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    outfile: выход,
    logLevel: 'silent',
    alias: { '@': new URL('../src', import.meta.url).pathname.replace(/^[/\\]([A-Za-z]:)/, '$1') },
  })
  mediaTests = (await import(pathToFileURL(выход).href)).default
} finally {
  rmSync(папка, { recursive: true, force: true })
}

/* ---------------------------------------------------- статические проверки */

let staticPassed = 0
const staticErrors = []
const есть = (подпись, текст, кусок) => {
  staticPassed++
  if (!текст.includes(кусок)) staticErrors.push(`${подпись}\n      нет: ${кусок}`)
}
const нет = (подпись, текст, кусок) => {
  staticPassed++
  if (текст.includes(кусок)) staticErrors.push(`${подпись}\n      не должно быть: ${кусок}`)
}

const типы = читать('src/types.ts')
const модель = читать('src/lib/media.ts')
const стор = читать('src/lib/store.ts')
const компонент = читать('src/components/Media.tsx')
const стили = читать('src/media.css')
const приложение = читать('src/App.tsx')
const main = читать('src/main.tsx')
const worker = читать('worker/src/index.ts')

есть('теги-категории в типах', типы, "MEDIA_TAG_KEYS = ['daily', 'siege', 'epic', 'olymp', 'guides', 'fun'] as const")
есть('подпись Дейли', типы, "daily: 'Дейли'")
есть('подпись Осады', типы, "siege: 'Осады'")
есть('подпись Эпики', типы, "epic: 'Эпики'")
есть('подпись Олимп', типы, "olymp: 'Олимп'")
есть('подпись Гайды', типы, "guides: 'Гайды'")
есть('подпись Хихи-хаха', типы, "fun: 'Хихи-хаха'")
есть('не больше трёх тегов', типы, 'export const MEDIA_MAX_TAGS = 3')
есть('медиатека есть в базе', типы, 'media: MediaState')
есть('версия базы поднята', стор, 'export const DB_VERSION = 21')
есть('у ролика есть отметка «публичный»', типы, 'public: boolean')
есть('старые ролики получают «нет»', модель, 'public: r.public === true')
есть('публичность принимается при добавлении', стор, 'public?: boolean')
есть('публичность меняется при правке', стор, "'public'")
есть('форма хранит отметку «публичный»', компонент, 'const [formPublic, setFormPublic] = useState(video?.public === true)')
есть('в форме есть выбор «Да» / «Нет»', компонент, 'role="radiogroup"')
есть('в форме подпись «Публичный»', компонент, 'Публичный')
есть('выбор «публичный» уходит в добавление', компонент, 'public: formPublic')
есть('worker сохраняет отметку старого клиента', worker, 'function медиаДляЗаписи(')
есть('пустая медиатека в emptyDb', стор, 'media: { videos: [] }')
есть('нормализация медиатеки при чтении', стор, 'media: normalizeMedia(')
есть('добавление ролика в store', стор, 'export function addMediaVideo(')
есть('изменение ролика в store', стор, 'export function updateMediaVideo(')
есть('удаление ролика в store', стор, 'export function removeMediaVideo(')
есть('отметки ролика в store', стор, 'export function toggleMediaVideoFlag(')
есть('автор берётся из сессии', стор, "session?.role === 'char' && session.charId")
есть('разбор ссылок YouTube', модель, 'export function parseYouTube(')
есть('нормализация роликов', модель, 'export function normalizeMedia(')
есть('поиск по медиатеке', модель, 'export function mediaSearch(')
есть('подсветка запроса', модель, 'export function highlightMediaText(')
есть('запасные SVG-обложки', модель, 'export function mediaArtUri(')
есть('обложка для daily рисуется', модель, "key === 'daily'")
есть('обложка для fun рисуется', модель, "} else {\n    defs =")
есть('плеер встраивает YouTube', компонент, 'youtube-nocookie.com/embed/')
есть('ссылка на YouTube с кнопкой', компонент, 'Смотреть на YouTube')
есть('вкладка ленты', компонент, "['all', 'Лента'")
есть('вкладка избранного', компонент, "['fav', 'Избранное'")
есть('вкладка непросмотренного', компонент, "['unwatched', 'Не смотрел'")
есть('кнопка добавить ссылку', компонент, 'Добавить ссылку')
есть('выбор тегов ограничен в форме', компонент, 'if (formTags.length >= MEDIA_MAX_TAGS)')
есть('выбор тегов ограничен в фильтре', компонент, 'if (tags.length >= MEDIA_MAX_TAGS)')
есть('подсказка про лимит тегов', компонент, 'Можно выбрать не больше')
есть('права: мастер или автор ролика', компонент, 'video.authorCharId === access.ownCharId')
есть('подсказка о чужих роликах', компонент, 'Редактировать и удалять этот ролик может его автор или мастер пати.')
есть('стили плеера', стили, '.media-player {')
есть('стили ленты', стили, '.media-queue {')
есть('стили шторки', стили, '.media-drawer {')
есть('мобильный слой медиа', стили, '@media (max-width: 760px)')
есть('раздел медиа в App', приложение, "import { MediaView } from './components/Media'")
есть('вкладка медиа последняя', приложение, "  { key: 'media', label: 'Медиа', short: 'Медиа', badge: 'new' },\n]")
есть('у медиа пометка new', приложение, "key: 'media', label: 'Медиа', short: 'Медиа', badge: 'new'")
есть('значок вкладки медиа', приложение, "{name === 'media' && (")
есть('заметка вкладки медиа', приложение, "case 'media': {")
есть('раздел медиа отрисован', приложение, "{tab === 'media' && <MediaView />}")
есть('стили медиа подключены к трекеру', приложение, "import './media.css'")
нет('стили медиа не грузятся на лендинге', main, "import './media.css'")
есть('worker разрешает персонажу менять медиатеку', worker, 'delete d.media')
есть('worker сохраняет медиатеку от старого клиента', worker, 'incomingDb.media = current.media')
есть('слияние медиатеки в dbMerge', читать('src/lib/dbMerge.ts'), 'export function слитьМедиа(')
есть('токен персонажа сливает медиатеку', читать('src/lib/merge.ts'), 'media: слитьМедиа(база?.media, mine.media, server.media)')
есть('раскладка плеера и ленты', стили, '.media-layout {')
нет('плеер не вставляет посторонний сервис', компонент, 'noembed')

const всего = mediaTests.пройдено + staticPassed
const ошибки = [...mediaTests.ошибки, ...staticErrors]
if (ошибки.length) {
  console.error(`ПРОВАЛЕНО ${ошибки.length} из ${всего}:`)
  for (const о of ошибки) console.error('  ✗ ' + о)
  process.exit(1)
}
console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${всего})`)
