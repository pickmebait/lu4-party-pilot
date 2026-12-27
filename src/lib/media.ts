/**
 * Медиатека пати: разбор ссылок YouTube, нормализация, поиск и обложки.
 *
 * Здесь только чистые функции без React и без store: их удобно проверять
 * отдельно, а компонент раздела и слияние базы пользуются одним и тем же
 * разбором ссылок и правилами тегов.
 */
import {
  MEDIA_MAX_TAGS,
  MEDIA_TAG_KEYS,
  MEDIA_TAG_LABELS,
  type MediaState,
  type MediaTag,
  type MediaVideo,
} from '@/types'

export interface MediaTagDef {
  key: MediaTag
  label: string
  color: string
  icon: 'sun' | 'castle' | 'skull' | 'sword' | 'book' | 'spark'
}

export const MEDIA_TAGS: readonly MediaTagDef[] = [
  { key: 'daily', label: MEDIA_TAG_LABELS.daily, color: '#3fbf7f', icon: 'sun' },
  { key: 'siege', label: MEDIA_TAG_LABELS.siege, color: '#ff9f5a', icon: 'castle' },
  { key: 'epic', label: MEDIA_TAG_LABELS.epic, color: '#7db8ff', icon: 'skull' },
  { key: 'olymp', label: MEDIA_TAG_LABELS.olymp, color: '#f0d264', icon: 'sword' },
  { key: 'guides', label: MEDIA_TAG_LABELS.guides, color: '#5ad1e6', icon: 'book' },
  { key: 'fun', label: MEDIA_TAG_LABELS.fun, color: '#ff9fb0', icon: 'spark' },
]

export const MEDIA_TAG_BY_KEY: Record<MediaTag, MediaTagDef> = Object.fromEntries(
  MEDIA_TAGS.map((t) => [t.key, t]),
) as Record<MediaTag, MediaTagDef>

export const MEDIA_MAX_VIDEOS = 500

/** Проверка, что строка — тег из фиксированного списка. */
export function isMediaTag(value: unknown): value is MediaTag {
  return typeof value === 'string' && (MEDIA_TAG_KEYS as readonly string[]).includes(value)
}

/** Оставляет только известные теги, без повторов, не больше трёх. */
export function cleanMediaTags(raw: unknown): MediaTag[] {
  const source = Array.isArray(raw) ? raw : []
  const out: MediaTag[] = []
  for (const value of source) {
    if (!isMediaTag(value)) continue
    if (out.includes(value)) continue
    out.push(value)
    if (out.length >= MEDIA_MAX_TAGS) break
  }
  return out
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/

export interface ParsedYouTube {
  id: string
  url: string
  thumbnail: string
}

/**
 * Разбирает ссылку на YouTube или сам id.
 *
 * Понимает youtube.com/watch?v=, youtu.be/, Shorts, embed, live и голый
 * 11-символьный id. Возвращает канонический адрес и обложку.
 */
export function parseYouTube(input: unknown): ParsedYouTube | null {
  const raw = typeof input === 'string' ? input.trim() : ''
  if (!raw) return null
  let candidate = raw
  if (YT_ID.test(candidate)) return youtubeInfo(candidate)
  if (!/^https?:\/\//i.test(candidate)) candidate = 'https://' + candidate
  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^www\.|^m\./i, '').toLowerCase()
  let id = ''
  if (host === 'youtu.be') {
    id = url.pathname.split('/').filter(Boolean)[0] ?? ''
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v') ?? ''
    else if (/^\/(shorts|embed|live|v)\//.test(url.pathname)) id = url.pathname.split('/')[2] ?? ''
  }
  if (!YT_ID.test(id)) return null
  return youtubeInfo(id)
}

function youtubeInfo(id: string): ParsedYouTube {
  return {
    id,
    url: 'https://www.youtube.com/watch?v=' + id,
    thumbnail: mediaThumbUrl(id),
  }
}

/** Обложка ролика с YouTube; при ошибке загрузки интерфейс покажет SVG-сцену. */
export function mediaThumbUrl(id: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`
}

/** Ссылка на ролик; при необходимости — с секундой старта. */
export function mediaWatchUrl(video: Pick<MediaVideo, 'youtubeId'>, startSec?: number): string {
  const base = 'https://www.youtube.com/watch?v=' + encodeURIComponent(video.youtubeId)
  return startSec != null ? base + '&t=' + Math.round(startSec) + 's' : base
}

/** Чистит один ролик; возвращает null, если запись непригодна. */
function normalizeVideo(raw: unknown): MediaVideo | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 120) : ''
  if (!id) return null
  const parsed = parseYouTube(r.youtubeId)
  if (!parsed) return null
  const title = typeof r.title === 'string' ? r.title.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
  if (!title) return null
  const added = typeof r.addedAt === 'string' || typeof r.addedAt === 'number' ? new Date(r.addedAt) : null
  if (!added || Number.isNaN(added.getTime())) return null
  const descRaw = typeof r.description === 'string' ? r.description.replace(/\r\n/g, '\n').trim() : ''
  const description = descRaw ? descRaw.slice(0, 600) : undefined
  const authorCharId =
    typeof r.authorCharId === 'string' && r.authorCharId.trim()
      ? r.authorCharId.trim().slice(0, 120)
      : undefined
  const authorName =
    typeof r.authorName === 'string' && r.authorName.trim()
      ? r.authorName.replace(/\s+/g, ' ').trim().slice(0, 60)
      : 'Мастер'
  const durRaw = Math.trunc(Number(r.duration))
  const duration = Number.isFinite(durRaw) && durRaw > 0 && durRaw <= 86_400 ? durRaw : undefined
  const video: MediaVideo = {
    id,
    youtubeId: parsed.id,
    title,
    tags: cleanMediaTags(r.tags),
    authorName,
    addedAt: added.toISOString(),
    public: r.public === true,
  }
  if (description) video.description = description
  if (authorCharId) video.authorCharId = authorCharId
  if (duration) video.duration = duration
  if (r.favorite === true) video.favorite = true
  if (r.watched === true) video.watched = true
  return video
}

/**
 * Приводит медиатеку из базы к каноническому виду.
 *
 * Битые записи отбрасываются, порядок фиксируется по времени добавления:
 * так две одинаковые базы сравниваются одинаково и слияние не спорит из-за
 * порядка элементов.
 */
export function normalizeMedia(raw: unknown): MediaState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { videos: [] }
  const source = (raw as { videos?: unknown }).videos
  if (!Array.isArray(source)) return { videos: [] }
  const byId = new Map<string, MediaVideo>()
  for (const item of source) {
    const video = normalizeVideo(item)
    if (!video) continue
    if (!byId.has(video.id)) byId.set(video.id, video)
  }
  const videos = [...byId.values()].sort(
    (a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id),
  )
  return { videos: videos.slice(-MEDIA_MAX_VIDEOS) }
}

function norm(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
}

/** Ищет по названию, описанию, автору и подписям тегов; выбранные теги — «или». */
export function mediaSearch(
  videos: readonly MediaVideo[],
  query: string,
  selectedTags: readonly MediaTag[],
): MediaVideo[] {
  const tokens = norm(query).split(' ').filter(Boolean)
  const tags = selectedTags.length ? new Set(selectedTags) : null
  return videos.filter((video) => {
    if (tags && !video.tags.some((t) => tags.has(t))) return false
    if (!tokens.length) return true
    const hay = norm(
      [
        video.title,
        video.description ?? '',
        video.authorName,
        ...video.tags.map((t) => MEDIA_TAG_LABELS[t]),
      ].join(' '),
    )
    return tokens.every((token) => hay.includes(token))
  })
}

export type MediaSortKey = 'new' | 'old' | 'title'

export const MEDIA_SORT_LABELS: Record<MediaSortKey, string> = {
  new: 'сначала новые',
  old: 'сначала старые',
  title: 'по названию',
}

export function mediaSort(videos: readonly MediaVideo[], sort: MediaSortKey): MediaVideo[] {
  const list = videos.slice()
  if (sort === 'old') list.sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id))
  else if (sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title, 'ru'))
  else list.sort((a, b) => b.addedAt.localeCompare(a.addedAt) || b.id.localeCompare(a.id))
  return list
}

function escRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export interface HighlightPart {
  text: string
  match: boolean
}

/** Разбивает текст на части для подсветки найденных слов запроса. */
export function highlightMediaText(text: string, query: string): HighlightPart[] {
  const tokens = query.trim().split(/\s+/).filter(Boolean)
  if (!tokens.length || !text) return [{ text, match: false }]
  const unique = [...new Set(tokens)].sort((a, b) => b.length - a.length)
  let re: RegExp
  try {
    re = new RegExp('(' + unique.map(escRe).join('|') + ')', 'gi')
  } catch {
    return [{ text, match: false }]
  }
  const pieces = text.split(re)
  const parts: HighlightPart[] = []
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]
    if (!piece) continue
    parts.push({ text: piece, match: i % 2 === 1 })
  }
  return parts.length ? parts : [{ text, match: false }]
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

/** Дата ролика по-человечески: сегодня, вчера или «21 дек». */
export function mediaDateLabel(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const diff = Math.round((today.getTime() - day.getTime()) / 86_400_000)
  if (diff === 0) return 'сегодня'
  if (diff === 1) return 'вчера'
  const sameYear = d.getFullYear() === now.getFullYear()
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + (sameYear ? '' : ' ' + d.getFullYear())
}

/** Длительность в секундах → «12:48» или «1:02:15». */
export function formatMediaDuration(sec: number): string {
  const total = Math.max(0, Math.round(Number(sec) || 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/* --------------------------------------------------------------- обложки */

const ART_HUE: Record<MediaTag, number> = {
  daily: 140,
  siege: 22,
  epic: 205,
  olymp: 46,
  guides: 190,
  fun: 315,
}

const artCache = new Map<string, string>()

function seedHash(seed: string): number {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return h
}

function hsl(h: number, s: number, l: number, a?: number): string {
  const hh = ((Math.round(h) % 360) + 360) % 360
  return a == null ? `hsl(${hh},${s}%,${l}%)` : `hsla(${hh},${s}%,${l}%,${a})`
}

/**
 * SVG-обложка по тегу — запасной вариант, пока не загрузилась картинка
 * YouTube или если ролик недоступен. Одна сцена на тег, с небольшим сдвигом
 * оттенка от seed, чтобы лента не выглядела однотонной.
 */
export function mediaArtUri(tag: MediaTag | undefined, seed = ''): string {
  const key = tag ?? 'daily'
  const base = ART_HUE[key] ?? 210
  const hue = base + ((seedHash(seed || key) % 17) - 8)
  const cacheKey = key + ':' + hue
  const cached = artCache.get(cacheKey)
  if (cached) return cached

  const h = hue
  const A = (deg: number, s: number, l: number, a?: number) => hsl(h + deg, s, l, a)
  let defs = ''
  let scene = ''

  if (key === 'siege') {
    defs =
      `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${A(0, 55, 8)}"/><stop offset=".55" stop-color="${A(12, 60, 21)}"/><stop offset="1" stop-color="${A(28, 88, 48)}"/></linearGradient>` +
      `<radialGradient id="sun"><stop offset="0" stop-color="${A(42, 98, 72)}" stop-opacity=".95"/><stop offset=".45" stop-color="${A(38, 96, 62)}" stop-opacity=".35"/><stop offset="1" stop-color="${A(38, 96, 62)}" stop-opacity="0"/></radialGradient>`
    scene =
      `<rect width="640" height="360" fill="url(#sky)"/>` +
      `<circle cx="456" cy="118" r="132" fill="url(#sun)"/><circle cx="456" cy="118" r="56" fill="${A(42, 98, 72)}" opacity=".92"/>` +
      `<path d="M0 246 C110 214 205 236 318 254 S548 226 640 246 L640 360 L0 360Z" fill="${A(10, 45, 9, 0.88)}"/>` +
      `<g opacity=".98"><rect x="354" y="214" width="232" height="62" fill="#060a11"/><rect x="348" y="168" width="50" height="108" fill="#0b111c"/><rect x="546" y="154" width="56" height="122" fill="#0b111c"/><rect x="428" y="138" width="92" height="138" fill="#060a11"/>` +
      `<path d="M348 168 h10 v-12 h8 v12 h8 v-12 h8 v12 h6 v-6 h10 v6Z" fill="#0b111c"/><path d="M546 154 h10 v-12 h8 v12 h8 v12 h8 v-12 h8 v12 h6Z" fill="#0b111c"/>` +
      `<path d="M428 138 h10 v-12 h8 v12 h10 v-12 h8 v12 h10 v-12 h8 v12 h10 v-12 h8 v12 h10 v-12 h10 v12Z" fill="#060a11"/>` +
      `<path d="M454 276 v-34 a18 18 0 0 1 36 0 v34Z" fill="${A(20, 70, 10)}"/><circle cx="472" cy="262" r="18" fill="${A(34, 96, 62)}" opacity=".22"/>` +
      `<rect x="360" y="190" width="7" height="12" fill="${A(38, 96, 62)}" opacity=".85"/><rect x="376" y="190" width="7" height="12" fill="${A(38, 96, 62)}" opacity=".45"/><rect x="440" y="170" width="8" height="14" fill="${A(38, 96, 62)}" opacity=".85"/><rect x="462" y="170" width="8" height="14" fill="${A(38, 96, 62)}" opacity=".55"/><rect x="488" y="170" width="8" height="14" fill="${A(38, 96, 62)}" opacity=".85"/><rect x="560" y="180" width="7" height="12" fill="${A(38, 96, 62)}" opacity=".8"/><rect x="578" y="180" width="7" height="12" fill="${A(38, 96, 62)}" opacity=".45"/>` +
      `<path d="M472 104 l3 24 -27 8 27 -3 27 3 -27 -8Z" fill="${A(38, 96, 62)}"/><path d="M472 104 v50" stroke="${A(38, 96, 62)}" stroke-width="3"/></g>` +
      `<g fill="${A(38, 96, 62)}"><circle cx="430" cy="120" r="2.4" opacity=".8"/><circle cx="505" cy="86" r="2" opacity=".6"/><circle cx="392" cy="96" r="1.8" opacity=".55"/><circle cx="540" cy="146" r="2.2" opacity=".7"/><circle cx="452" cy="70" r="1.6" opacity=".5"/><circle cx="414" cy="152" r="1.8" opacity=".65"/></g>` +
      `<path d="M0 304 C120 286 240 300 356 312 S548 298 640 316 L640 360 L0 360Z" fill="#03060b"/>` +
      `<g fill="#02050a"><rect x="552" y="290" width="12" height="30" rx="3"/><circle cx="558" cy="284" r="6"/><rect x="576" y="296" width="11" height="26" rx="3"/><circle cx="581" cy="290" r="5"/><rect x="598" y="292" width="11" height="28" rx="3"/><circle cx="603" cy="286" r="5"/><path d="M568 282 l-8 -19 M588 288 l6 -18" stroke="${A(38, 96, 62)}" stroke-width="2"/></g>`
  } else if (key === 'epic') {
    defs =
      `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${A(-12, 62, 7)}"/><stop offset=".55" stop-color="${A(8, 58, 15)}"/><stop offset="1" stop-color="${A(24, 62, 25)}"/></linearGradient>` +
      `<radialGradient id="aura"><stop offset="0" stop-color="${A(28, 88, 66, 0.85)}"/><stop offset=".5" stop-color="${A(20, 80, 50, 0.28)}"/><stop offset="1" stop-color="${A(20, 80, 50, 0)}"/></radialGradient>`
    scene =
      `<rect width="640" height="360" fill="url(#sky)"/><circle cx="454" cy="176" r="246" fill="url(#aura)"/>` +
      `<path d="M0 250 L86 196 L150 240 L214 206 L292 262 L372 232 L470 268 L560 224 L640 256 L640 360 L0 360Z" fill="${A(2, 48, 8, 0.8)}"/>` +
      `<g fill="#04070d" stroke="${A(25, 70, 60, 0.35)}" stroke-width="1.2"><path d="M432 196 C384 108 300 66 244 88 C294 100 326 130 340 168 C312 156 282 162 258 184 C310 194 356 220 380 256 L446 250 Z"/><path d="M452 196 C500 104 584 60 636 82 C588 96 556 126 542 164 C570 154 600 160 624 182 C572 194 528 220 508 256 L444 250 Z"/></g>` +
      `<path d="M404 252 C394 224 400 198 418 178 C426 166 438 162 448 170 C458 160 474 170 470 186 C466 204 472 224 494 240 C482 268 440 280 404 252 Z" fill="#04070d"/>` +
      `<path d="M426 176 C406 162 386 168 368 186 C386 186 398 194 402 204 C416 200 432 192 426 176 Z" fill="#04070d"/>` +
      `<path d="M392 170 l-16 -16 M408 166 l-6 -22 M480 240 C534 262 560 298 618 288 C572 316 516 306 464 260 Z" fill="#04070d"/><path d="M454 170 C470 150 488 148 500 158 C486 166 474 176 470 190 Z" fill="#04070d"/>` +
      `<circle cx="404" cy="184" r="10" fill="${A(30, 95, 65, 0.25)}"/><circle cx="404" cy="184" r="3.8" fill="${A(32, 100, 82)}"/>` +
      `<ellipse cx="250" cy="288" rx="280" ry="42" fill="${A(25, 60, 40, 0.16)}"/><ellipse cx="500" cy="304" rx="240" ry="46" fill="${A(15, 60, 30, 0.22)}"/>` +
      `<g fill="#03060a"><rect x="486" y="306" width="13" height="34" rx="3"/><circle cx="492" cy="298" r="7"/><rect x="514" y="312" width="12" height="28" rx="3"/><circle cx="520" cy="304" r="6"/><rect x="540" y="300" width="13" height="40" rx="3"/><circle cx="546" cy="292" r="7"/><rect x="566" y="312" width="11" height="28" rx="3"/><circle cx="571" cy="304" r="6"/><path d="M483 296 l-8 -26 M552 288 l7 -28 M577 302 l10 -20" stroke="${A(32, 95, 68)}" stroke-width="2.4"/></g>` +
      `<g fill="${A(34, 100, 74)}"><circle cx="330" cy="120" r="2.4" opacity=".8"/><circle cx="520" cy="90" r="2" opacity=".6"/><circle cx="380" cy="70" r="1.8" opacity=".55"/><circle cx="590" cy="140" r="2.2" opacity=".7"/><circle cx="282" cy="170" r="1.8" opacity=".55"/><circle cx="610" cy="214" r="1.6" opacity=".5"/></g>`
  } else if (key === 'daily') {
    defs =
      `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${A(-8, 50, 7)}"/><stop offset=".52" stop-color="${A(2, 55, 17)}"/><stop offset="1" stop-color="${A(16, 62, 28)}"/></linearGradient>` +
      `<linearGradient id="ray" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${A(28, 85, 70, 0.4)}"/><stop offset="1" stop-color="${A(28, 85, 70, 0)}"/></linearGradient>`
    scene =
      `<rect width="640" height="360" fill="url(#sky)"/>` +
      `<g opacity=".7"><path d="M472 0 L640 0 L560 360 L400 360 Z" fill="url(#ray)"/><path d="M552 0 L620 0 L640 200 L600 360 L572 360 Z" fill="url(#ray)" opacity=".5"/></g>` +
      `<path d="M0 236 L60 176 L104 214 L150 158 L206 222 L262 184 L318 232 L376 190 L436 236 L500 204 L560 236 L640 200 L640 360 L0 360Z" fill="${A(0, 42, 8, 0.82)}"/>` +
      `<g fill="#040b0a"><path d="M70 320 L102 190 L134 320 Z"/><path d="M82 280 L102 214 L122 280 Z"/><path d="M22 330 L48 226 L74 330 Z"/><path d="M574 322 L604 176 L634 322 Z"/><path d="M584 276 L604 200 L624 276 Z"/></g>` +
      `<path d="M0 318 C150 300 280 312 400 322 S560 310 640 322 L640 360 L0 360Z" fill="#030908"/>` +
      `<circle cx="486" cy="312" r="56" fill="${A(45, 95, 60, 0.22)}"/>` +
      `<g transform="translate(462 288)"><rect x="0" y="10" width="48" height="30" rx="4" fill="#0b1320" stroke="${A(42, 90, 62)}" stroke-width="1.4"/><path d="M0 14 C0 4 48 4 48 14" fill="#131c2c" stroke="${A(42, 90, 62)}" stroke-width="1.4"/><rect x="20" y="16" width="8" height="12" rx="2" fill="${A(45, 95, 68)}"/></g>` +
      `<g fill="${A(46, 100, 70)}"><circle cx="430" cy="266" r="2.4"/><circle cx="540" cy="278" r="2"/><circle cx="512" cy="252" r="1.6"/><circle cx="452" cy="240" r="1.8"/><circle cx="556" cy="246" r="1.5"/><circle cx="410" cy="290" r="1.7"/><circle cx="572" cy="300" r="1.8"/></g>` +
      `<g fill="${A(30, 80, 70, 0.5)}"><circle cx="180" cy="130" r="2"/><circle cx="250" cy="90" r="1.6"/><circle cx="320" cy="150" r="1.8"/><circle cx="140" cy="210" r="1.6"/></g>`
  } else if (key === 'olymp') {
    defs =
      `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${A(-18, 48, 7)}"/><stop offset=".55" stop-color="${A(2, 48, 17)}"/><stop offset="1" stop-color="${A(22, 62, 32)}"/></linearGradient>` +
      `<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${A(42, 95, 70, 0.5)}"/><stop offset="1" stop-color="${A(42, 95, 70, 0)}"/></linearGradient>`
    scene =
      `<rect width="640" height="360" fill="url(#sky)"/><path d="M360 0 L520 0 L640 360 L250 360 Z" fill="url(#beam)" opacity=".65"/>` +
      `<g fill="none" stroke="${A(35, 55, 62, 0.35)}"><ellipse cx="470" cy="250" rx="270" ry="96" stroke-width="16"/><ellipse cx="470" cy="250" rx="248" ry="82" stroke-width="2"/><ellipse cx="470" cy="236" rx="188" ry="58" stroke-width="3" opacity=".6"/></g>` +
      `<g fill="${A(10, 35, 9, 0.92)}"><rect x="300" y="150" width="16" height="110"/><rect x="292" y="144" width="32" height="12"/><rect x="590" y="138" width="18" height="120"/><rect x="582" y="130" width="34" height="13"/><rect x="354" y="120" width="12" height="80" opacity=".7"/></g>` +
      `<g fill="#05070d"><circle cx="436" cy="228" r="12"/><rect x="424" y="240" width="24" height="46" rx="4"/><rect x="420" y="284" width="9" height="38" rx="3"/><rect x="443" y="284" width="9" height="38" rx="3"/><path d="M448 250 L500 200" stroke="${A(42, 96, 68)}" stroke-width="4" stroke-linecap="round"/></g>` +
      `<g fill="#05070d"><circle cx="520" cy="232" r="11"/><rect x="509" y="243" width="22" height="43" rx="4"/><rect x="505" y="284" width="8" height="38" rx="3"/><rect x="527" y="284" width="8" height="38" rx="3"/><path d="M508 252 L470 204" stroke="${A(42, 96, 68)}" stroke-width="4" stroke-linecap="round"/><path d="M462 206 l10 -12 6 10Z" fill="${A(42, 96, 68)}"/></g>` +
      `<circle cx="436" cy="228" r="26" fill="${A(42, 95, 65, 0.18)}"/><circle cx="520" cy="232" r="26" fill="${A(42, 95, 65, 0.18)}"/>` +
      `<ellipse cx="480" cy="330" rx="250" ry="36" fill="#03050a"/>` +
      `<g fill="${A(44, 100, 74)}"><circle cx="390" cy="110" r="2.2" opacity=".8"/><circle cx="560" cy="96" r="1.8" opacity=".6"/><circle cx="612" cy="190" r="2" opacity=".65"/><circle cx="330" cy="190" r="1.6" opacity=".5"/></g>`
  } else if (key === 'guides') {
    defs =
      `<linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${A(-15, 55, 6)}"/><stop offset=".6" stop-color="${A(0, 55, 12)}"/><stop offset="1" stop-color="${A(15, 55, 18)}"/></linearGradient>` +
      `<radialGradient id="glow"><stop offset="0" stop-color="${A(18, 90, 62, 0.55)}"/><stop offset="1" stop-color="${A(18, 90, 62, 0)}"/></radialGradient>`
    let grid = ''
    for (let x = 40; x < 640; x += 40) grid += `<path d="M${x} 0 V360"/>`
    for (let y = 30; y < 360; y += 40) grid += `<path d="M0 ${y} H640"/>`
    scene =
      `<rect width="640" height="360" fill="url(#sky)"/><g stroke="${A(20, 70, 65, 0.09)}" stroke-width="1">${grid}</g>` +
      `<circle cx="480" cy="160" r="170" fill="url(#glow)"/>` +
      `<g fill="none" stroke="${A(20, 85, 65, 0.6)}" stroke-width="2"><path d="M320 48 h-22 v22 M616 48 h22 v22 M320 300 h-22 v-22 M616 300 h22 v-22"/></g>` +
      `<g transform="translate(480 156)"><circle r="98" fill="none" stroke="${A(20, 85, 65, 0.35)}" stroke-width="1.5"/><circle r="78" fill="none" stroke="${A(20, 85, 65, 0.5)}" stroke-width="2" stroke-dasharray="10 8"/><path d="M0 -54 L44 28 H-44 Z" fill="none" stroke="${A(22, 95, 70)}" stroke-width="4" stroke-linejoin="round"/><path d="M0 -22 L0 40 M-24 12 H24" stroke="${A(22, 95, 70)}" stroke-width="4" stroke-linecap="round"/><circle cy="-10" r="9" fill="${A(22, 100, 76)}"/></g>` +
      `<g fill="${A(20, 70, 70, 0.18)}"><rect x="340" y="272" width="96" height="7" rx="3.5"/><rect x="340" y="288" width="68" height="7" rx="3.5"/><rect x="340" y="304" width="80" height="7" rx="3.5"/></g>` +
      `<g fill="${A(22, 95, 72)}"><circle cx="424" cy="64" r="3" opacity=".8"/><circle cx="574" cy="82" r="2.4" opacity=".6"/><circle cx="548" cy="254" r="2.8" opacity=".7"/></g>`
  } else {
    defs =
      `<linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${A(-15, 62, 8)}"/><stop offset=".55" stop-color="${A(8, 62, 20)}"/><stop offset="1" stop-color="${A(28, 72, 38)}"/></linearGradient>` +
      `<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${A(40, 100, 75, 0.45)}"/><stop offset="1" stop-color="${A(40, 100, 75, 0)}"/></linearGradient>`
    const colors = [A(35, 95, 66), A(200, 90, 70), '#ffffff', A(80, 90, 65), A(0, 0, 92, 0.9)]
    const pts: [number, number, number, number][] = [
      [90, 70, 26, 10], [160, 120, -30, 12], [240, 56, 18, 9], [310, 120, 70, 13], [110, 190, -14, 9],
      [220, 210, 40, 11], [540, 60, -24, 12], [600, 140, 30, 10], [560, 250, 14, 12], [380, 60, -50, 9],
      [70, 270, 60, 11], [470, 36, 22, 10], [610, 300, -36, 10], [330, 250, -18, 9],
    ]
    let confetti = ''
    pts.forEach((p, i) => {
      const c = colors[i % colors.length]
      if (i % 3 === 0) confetti += `<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="${c}" opacity=".85"/>`
      else confetti += `<rect x="${p[0]}" y="${p[1]}" width="${p[3]}" height="${Math.round(p[3] * 0.42)}" rx="2" fill="${c}" opacity=".85" transform="rotate(${p[2]} ${p[0]} ${p[1]})"/>`
    })
    scene =
      `<rect width="640" height="360" fill="url(#sky)"/><path d="M250 0 L360 0 L560 360 L180 360 Z" fill="url(#beam)" opacity=".6"/><path d="M500 0 L560 0 L640 300 L520 320 Z" fill="url(#beam)" opacity=".45"/>` +
      `<g transform="translate(470 158)"><path d="M0 -112 L24 -44 L86 -72 L56 -16 L118 6 L52 32 L78 92 L18 62 L0 118 L-18 62 L-78 92 L-52 32 L-118 6 L-56 -16 L-86 -72 L-24 -44 Z" fill="${A(38, 95, 64)}" stroke="${A(48, 100, 80)}" stroke-width="4" stroke-linejoin="round" opacity=".96"/><circle r="48" fill="${A(45, 100, 78)}"/><g fill="#1a0b1e"><circle cx="-17" cy="-9" r="6"/><circle cx="17" cy="-9" r="6"/><path d="M-22 12 C-12 28 12 28 22 12" fill="none" stroke="#1a0b1e" stroke-width="6" stroke-linecap="round"/></g><path d="M-34 -30 l-3 -16 M34 -30 l3 -16" stroke="${A(38, 95, 64)}" stroke-width="4" stroke-linecap="round"/></g>` +
      confetti +
      `<circle cx="250" cy="240" r="80" fill="${A(20, 85, 60, 0.14)}"/>`
  }

  defs +=
    `<linearGradient id="vig" x1="0" y1="0" x2="0" y2="1"><stop offset=".35" stop-color="#000" stop-opacity="0"/><stop offset=".72" stop-color="#000" stop-opacity=".36"/><stop offset="1" stop-color="#000" stop-opacity=".68"/></linearGradient>` +
    `<linearGradient id="side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".38"/><stop offset=".55" stop-color="#000" stop-opacity="0"/></linearGradient>`
  scene += `<rect width="640" height="360" fill="url(#side)"/><rect width="640" height="360" fill="url(#vig)"/>`
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360"><defs>${defs}</defs>${scene}</svg>`
  const uri =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(svg).replace(/['()]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase())
  artCache.set(cacheKey, uri)
  return uri
}
