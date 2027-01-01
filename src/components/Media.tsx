/**
 * Медиатека пати — «Кинозал».
 *
 * Слева плеер выбранного ролика и его карточка, справа — лента с вкладками
 * «Лента / Избранное / Не смотрел». Ссылку на YouTube может добавить любой
 * участник; свои ролики он же правит, чужие — только мастер. Теги-категории
 * выбираются по одному–три и у ролика, и в фильтре.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react'
import {
  MEDIA_MAX_TAGS,
  MEDIA_TAG_LABELS,
  type MediaTag,
  type MediaVideo,
} from '@/types'
import {
  MEDIA_TAGS,
  MEDIA_SORT_LABELS,
  formatMediaDuration,
  highlightMediaText,
  mediaArtUri,
  mediaDateLabel,
  mediaSearch,
  mediaSort,
  mediaThumbUrl,
  mediaWatchUrl,
  parseYouTube,
  type MediaSortKey,
} from '@/lib/media'
import {
  addMediaVideo,
  removeMediaVideo,
  toggleMediaVideoFlag,
  updateMediaVideo,
  useDb,
  useSession,
} from '@/lib/store'
import { useAccess } from '@/lib/access'
import { siteAsset } from '@/lib/assets'
import { useBackdropDismiss, useEscapeClose } from '@/lib/modal'
import { plural } from '@/lib/util'
import type { PiskamerFeed } from '@shared/piskamer'
import { fetchPiskamerFeed, resolvePiskamerApi } from '@/piskamer/api'

/* ------------------------------------------------------------------ значки */

type MediaIconName =
  | 'search'
  | 'plus'
  | 'play'
  | 'star'
  | 'eye'
  | 'copy'
  | 'edit'
  | 'trash'
  | 'x'
  | 'external'
  | 'youtube'
  | 'dice'
  | 'user'
  | 'calendar'
  | 'clock'
  | 'info'
  | 'check'
  | 'grid'
  | 'sun'
  | 'castle'
  | 'skull'
  | 'sword'
  | 'book'
  | 'spark'

const ICONS: Record<MediaIconName, ReactNode> = {
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  play: <path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none" />,
  star: <path d="m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.8l5.9-.9z" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4.2L19.4 8.8a2.1 2.1 0 0 0 0-3l-1.2-1.2a2.1 2.1 0 0 0-3 0L4 15.8Z" />
      <path d="m14 6 4 4" />
    </>
  ),
  trash: <path d="M4 7h16M9 7V4.5h6V7M6.5 7l.9 12.5h9.2L17.5 7M10 11v5M14 11v5" />,
  x: <path d="m6 6 12 12M18 6 6 18" />,
  external: (
    <>
      <path d="M13 5h6v6M19 5l-8 8" />
      <path d="M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5" />
    </>
  ),
  youtube: (
    <>
      <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
      <path d="M10 9.2v5.6l5-2.8z" fill="currentColor" stroke="none" />
    </>
  ),
  dice: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.3" />
      <path d="M5.5 19.5c.7-3.6 3-5.4 6.5-5.4s5.8 1.8 6.5 5.4" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 9.5h17M8 3.5V6M16 3.5V6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.2v5.3l3.2 2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.2M12 7.8v.2" />
    </>
  ),
  check: <path d="m5 12.5 4.2 4.2L19 6.8" />,
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7" />
    </>
  ),
  castle: (
    <>
      <path d="M4 20V9h3V6h2v3h2V6h2v3h2V6h2v3h3v11H4Z" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  skull: (
    <>
      <path d="M12 3.5c-4.4 0-7.5 3-7.5 7.2 0 2.4 1 4 2.7 5.2V19a1.5 1.5 0 0 0 1.5 1.5h6.6A1.5 1.5 0 0 0 16.8 19v-3.1c1.7-1.2 2.7-2.8 2.7-5.2 0-4.2-3.1-7.2-7.5-7.2Z" />
      <circle cx="9.2" cy="11" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="14.8" cy="11" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  sword: (
    <>
      <path d="M14.5 4 20 4.5 19.5 10 9 20.5 4 20l.5-5L14.5 4Z" />
      <path d="m6.5 17.5 2-2M11 7l4 4" />
    </>
  ),
  book: (
    <>
      <path d="M4 5.5c2.8-.6 5.4-.2 8 1.3 2.6-1.5 5.2-1.9 8-1.3v13c-2.8-.6-5.4-.2-8 1.3-2.6-1.5-5.2-1.9-8-1.3Z" />
      <path d="M12 6.8v13" />
    </>
  ),
  spark: (
    <>
      <path d="m12 3 1.9 5.4L19.5 10l-5.6 1.6L12 17l-1.9-5.4L4.5 10l5.6-1.6Z" />
      <path d="M18.5 16.5v3M17 18h3" />
    </>
  ),
}

function MediaIcon({
  name,
  size = 16,
  filled = false,
}: {
  name: MediaIconName
  size?: number
  filled?: boolean
}) {
  return (
    <svg
      className="media-ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  )
}

/* ------------------------------------------------------------- помощники */

const TAG_COLOR: Record<MediaTag, string> = Object.fromEntries(
  MEDIA_TAGS.map((t) => [t.key, t.color]),
) as Record<MediaTag, string>

function hideBrokenImage(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.style.display = 'none'
}

function highlighted(text: string, query: string): ReactNode {
  const parts = highlightMediaText(text, query)
  return parts.map((part, i) =>
    part.match ? (
      <mark className="media-hl" key={i}>
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  )
}

function copyText(text: string): void {
  const fallback = () => {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    try {
      document.execCommand('copy')
    } catch {
      /* буфер обмена недоступен — не роняем интерфейс */
    }
    ta.remove()
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(fallback)
  } else {
    fallback()
  }
}

/* --------------------------------------------------------------- раздел */

type QueueTab = 'all' | 'fav' | 'unwatched'

export function MediaView() {
  const db = useDb()
  const access = useAccess()
  const session = useSession()
  const videos = db.media?.videos ?? []

  const [query, setQuery] = useState('')
  const [tags, setTags] = useState<MediaTag[]>([])
  const [queueTab, setQueueTab] = useState<QueueTab>('all')
  const [sort, setSort] = useState<MediaSortKey>('new')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerVideo, setDrawerVideo] = useState<MediaVideo | null>(null)
  const [deleteVideo, setDeleteVideo] = useState<MediaVideo | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  /* Писькамер: нужен только чтобы помечать ролики в батлах и запрещать их удаление. */
  const [pkFeed, setPkFeed] = useState<PiskamerFeed | null>(null)

  const searchRef = useRef<HTMLInputElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)

  const showToast = (text: string) => setToast(text)

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const next = await fetchPiskamerFeed(resolvePiskamerApi())
        if (alive) setPkFeed(next)
      } catch {
        // Писькамер недоступен — просто не показываем метки батла.
      }
    }
    void load()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 60_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const partyId = session?.partyId ?? ''
  const pkStatus = useMemo(() => {
    const map = new Map<string, { status: 'current' | 'passed'; battleId: string }>()
    if (!pkFeed) return map
    const active = pkFeed.phase !== 'closed'
    const currentIds = new Set(active ? pkFeed.battle.contenders.map((v) => v.id) : [])
    for (const [id, day] of Object.entries(pkFeed.participated ?? {})) {
      map.set(id, { status: currentIds.has(id) ? 'current' : 'passed', battleId: day })
    }
    for (const id of currentIds) {
      if (!map.has(id)) map.set(id, { status: 'current', battleId: pkFeed.battle.id })
    }
    return map
  }, [pkFeed])

  const battleOf = (video: MediaVideo) =>
    partyId ? pkStatus.get(`${partyId}:${video.id}`) : undefined

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const searched = useMemo(() => mediaSearch(videos, query, tags), [videos, query, tags])
  const sorted = useMemo(() => mediaSort(searched, sort), [searched, sort])
  const visible = useMemo(() => {
    if (queueTab === 'fav') return sorted.filter((v) => v.favorite)
    if (queueTab === 'unwatched') return sorted.filter((v) => !v.watched)
    return sorted
  }, [sorted, queueTab])

  const favCount = searched.filter((v) => v.favorite).length
  const unwatchedCount = searched.filter((v) => !v.watched).length
  const tagCounts = useMemo(() => {
    const counts: Record<MediaTag, number> = { daily: 0, siege: 0, epic: 0, olymp: 0, guides: 0, fun: 0 }
    for (const v of videos) for (const t of v.tags) counts[t] += 1
    return counts
  }, [videos])

  const current = visible.find((v) => v.id === selectedId) ?? visible[0] ?? null
  const currentId = current?.id ?? null
  const currentBattle = current ? battleOf(current) : undefined

  useEffect(() => {
    if (!visible.length) {
      if (selectedId !== null) setSelectedId(null)
      return
    }
    if (!visible.some((v) => v.id === selectedId)) setSelectedId(visible[0].id)
  }, [visible, selectedId])

  useEffect(() => {
    setPlayingId((prev) => (prev && prev !== currentId ? null : prev))
  }, [currentId])

  const authorLabel =
    session?.role === 'char' && session.charId
      ? db.chars.find((c) => c.id === session.charId)?.name?.trim() || 'Персонаж'
      : 'Мастер'
  const authorsCount = new Set(videos.map((v) => v.authorName)).size
  const hasFilters = Boolean(query.trim()) || tags.length > 0 || queueTab !== 'all'

  const canManage = (video: MediaVideo) =>
    access.master || (Boolean(access.ownCharId) && video.authorCharId === access.ownCharId)

  const resetFilters = () => {
    setQuery('')
    setTags([])
    setQueueTab('all')
  }

  const toggleTag = (tag: MediaTag) => {
    if (tags.includes(tag)) {
      setTags(tags.filter((t) => t !== tag))
      return
    }
    if (tags.length >= MEDIA_MAX_TAGS) {
      showToast(`Можно выбрать не больше ${MEDIA_MAX_TAGS} тегов`)
      return
    }
    setTags([...tags, tag])
  }

  const selectVideo = (id: string) => {
    if (id === currentId) return
    setPlayingId(null)
    setSelectedId(id)
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1100px)').matches) {
      window.setTimeout(() => {
        stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 0)
    }
  }

  const toggleFav = (video: MediaVideo) => {
    const next = toggleMediaVideoFlag(video.id, 'favorite')
    if (next == null) return
    showToast(next ? 'Добавлено в избранное' : 'Убрано из избранного')
  }

  const toggleWatched = (video: MediaVideo) => {
    const next = toggleMediaVideoFlag(video.id, 'watched')
    if (next == null) return
    showToast(next ? 'Отмечено как просмотренное' : 'Отметка «просмотрено» снята')
  }

  const copyLink = (video: MediaVideo) => {
    copyText(mediaWatchUrl(video))
    showToast('Ссылка на YouTube скопирована')
  }

  const pickRandom = () => {
    if (!visible.length) {
      showToast('В ленте нет роликов для случайного выбора')
      return
    }
    const pool = visible.length > 1 ? visible.filter((v) => v.id !== currentId) : visible
    const pick = pool[Math.floor(Math.random() * pool.length)]
    if (!pick) return
    selectVideo(pick.id)
    showToast('Случайный ролик: ' + pick.title)
  }

  const openAdd = () => {
    setDrawerVideo(null)
    setDrawerOpen(true)
  }

  const openEdit = (video: MediaVideo) => {
    setPlayingId(null)
    setDrawerVideo(video)
    setDrawerOpen(true)
  }

  const handleSaved = (id: string | null, isNew: boolean) => {
    setDrawerOpen(false)
    setDrawerVideo(null)
    if (isNew && id) {
      setQuery('')
      setTags([])
      setQueueTab('all')
      setSort('new')
      setPlayingId(null)
      setSelectedId(id)
      showToast('Ролик добавлен и открыт в кинозале')
      if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1100px)').matches) {
        window.setTimeout(() => {
          stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 0)
      }
    } else {
      showToast('Ролик обновлён')
    }
  }

  const closeDrawer = () => {
    setDrawerOpen(false)
    setDrawerVideo(null)
  }

  const confirmDelete = () => {
    if (!deleteVideo) return
    const battle = battleOf(deleteVideo)
    if (battle) {
      setDeleteVideo(null)
      showToast(
        battle.status === 'current'
          ? 'Ролик участвует в батле — удалить его нельзя'
          : 'Ролик уже прошёл батл — удалить его нельзя',
      )
      return
    }
    const id = deleteVideo.id
    removeMediaVideo(id)
    if (playingId === id) setPlayingId(null)
    if (selectedId === id) setSelectedId(null)
    setDeleteVideo(null)
    showToast('Ролик удалён')
  }

  const deleteBackdrop = useBackdropDismiss(() => setDeleteVideo(null))
  useEscapeClose(() => setDeleteVideo(null), Boolean(deleteVideo))

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (drawerOpen || deleteVideo) return
      if (document.querySelector('.modal-backdrop, .tabs-sheet')) return
      event.preventDefault()
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [drawerOpen, deleteVideo])

  const onQueueKey = (event: ReactKeyboardEvent<HTMLDivElement>, id: string) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if ((event.target as HTMLElement).closest('button')) return
    event.preventDefault()
    selectVideo(id)
  }

  return (
    <section className="view media-view" aria-label="Медиа">
      <div className="media-inner">
        <header className="media-head">
          <div className="media-head-copy">
            <h2>
              Медиа <span className="media-head-sub">кинозал пати</span>
            </h2>
            <p className="media-lead">
              Осады, эпики, дейли, Олимп, гайды и хихи-хаха — ссылки на YouTube от участников пати.
              Выберите ролик в ленте справа — он откроется в плеере.
            </p>
          </div>
          <div className="media-head-actions">
            <span className="media-stat">
              {videos.length} {plural(videos.length, 'ролик', 'ролика', 'роликов')}
              {' · '}
              {authorsCount} {plural(authorsCount, 'автор', 'автора', 'авторов')}
            </span>
            <a
              className="btn media-piskamer"
              href={siteAsset('schlongoscope')}
              target="_blank"
              rel="noopener noreferrer"
              title="Открыть Писькамер в новом окне"
            >
              <img
                className="media-piskamer-logo"
                src={siteAsset('schlongoscope.svg')}
                alt=""
                width="18"
                height="18"
              />
              Писькамер
              <MediaIcon name="external" size={12} />
            </a>
            <button type="button" className="btn primary media-add" onClick={openAdd}>
              <MediaIcon name="plus" size={15} />
              Добавить ссылку
            </button>
          </div>
        </header>

        <div className="media-bar">
          <div className="media-search">
            <MediaIcon name="search" size={17} />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по названию, описанию, автору…"
              aria-label="Поиск по медиатеке"
              autoComplete="off"
              spellCheck={false}
            />
            {query && (
              <button
                type="button"
                className="media-clear"
                onClick={() => {
                  setQuery('')
                  searchRef.current?.focus()
                }}
                title="Очистить поиск"
                aria-label="Очистить поиск"
              >
                ×
              </button>
            )}
            <kbd title="Нажмите /, чтобы перейти к поиску">/</kbd>
          </div>
          <select
            className="input media-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as MediaSortKey)}
            aria-label="Сортировка ленты"
          >
            <option value="new">Сначала новые</option>
            <option value="old">Сначала старые</option>
            <option value="title">По названию</option>
          </select>
          <button
            type="button"
            className="btn media-random"
            onClick={pickRandom}
            title="Открыть случайный ролик из ленты"
          >
            <MediaIcon name="dice" size={15} />
            Случайный
          </button>
        </div>

        <div className="media-tagbar" role="group" aria-label="Теги-категории">
          <button
            type="button"
            className={`media-pill media-pill-all${tags.length === 0 ? ' is-on' : ''}`}
            onClick={() => setTags([])}
            aria-pressed={tags.length === 0}
          >
            <MediaIcon name="grid" size={12} />
            Все
            <b>{videos.length}</b>
          </button>
          {MEDIA_TAGS.map((tag) => {
            const on = tags.includes(tag.key)
            const locked = !on && tags.length >= MEDIA_MAX_TAGS
            return (
              <button
                key={tag.key}
                type="button"
                className={`media-pill media-pill-tag${on ? ' is-on' : ''}`}
                style={{ '--c': tag.color } as CSSProperties}
                onClick={() => toggleTag(tag.key)}
                disabled={locked}
                aria-pressed={on}
                title={
                  locked
                    ? `Можно выбрать не больше ${MEDIA_MAX_TAGS} тегов`
                    : `Показать ролики с тегом «${tag.label}»`
                }
              >
                <MediaIcon name={tag.icon} size={12} />
                {tag.label}
                <b>{tagCounts[tag.key]}</b>
              </button>
            )
          })}
          <span className="media-tag-hint">
            {tags.length
              ? `Выбрано ${tags.length} из ${MEDIA_MAX_TAGS}`
              : `Можно выбрать до ${MEDIA_MAX_TAGS} тегов`}
          </span>
        </div>

        <div className="media-layout">
          <div className="media-stage" ref={stageRef}>
            {current ? (
              <>
                <div className="media-player">
                  {playingId === current.id ? (
                    <>
                      <iframe
                        key={current.id}
                        className="media-iframe"
                        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
                          current.youtubeId,
                        )}?autoplay=1&rel=0`}
                        title={current.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                      <button
                        type="button"
                        className="media-player-close"
                        onClick={() => setPlayingId(null)}
                        title="Закрыть плеер"
                      >
                        <MediaIcon name="x" size={13} />
                        Закрыть плеер
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="media-poster"
                      onClick={() => setPlayingId(current.id)}
                      aria-label={`Смотреть: ${current.title}`}
                      style={{
                        backgroundImage: `url("${mediaArtUri(current.tags[0], current.youtubeId)}")`,
                      }}
                    >
                      <img
                        className="media-poster-img"
                        src={mediaThumbUrl(current.youtubeId)}
                        alt=""
                        onError={hideBrokenImage}
                      />
                      <span className="media-poster-shade" />
                      <span className="media-poster-tags">
                        {current.tags.map((t) => (
                          <span
                            key={t}
                            className="media-chip"
                            style={{ '--c': TAG_COLOR[t] } as CSSProperties}
                          >
                            {MEDIA_TAG_LABELS[t]}
                          </span>
                        ))}
                      </span>
                      <span className="media-ytmark">
                        <MediaIcon name="youtube" size={14} />
                        YouTube
                      </span>
                      <span className="media-play">
                        <MediaIcon name="play" size={30} />
                      </span>
                      {current.duration ? (
                        <span className="media-dur">{formatMediaDuration(current.duration)}</span>
                      ) : null}
                    </button>
                  )}
                </div>

                <div className="media-info">
                  <h3 className="media-title">{highlighted(current.title, query)}</h3>
                  <div className="media-meta">
                    <span className="media-author">
                      <MediaIcon name="user" size={13} />
                      <b>{current.authorName}</b>
                    </span>
                    <span className="media-meta-item">
                      <MediaIcon name="calendar" size={12} />
                      {mediaDateLabel(current.addedAt)}
                    </span>
                    {current.duration ? (
                      <span className="media-meta-item">
                        <MediaIcon name="clock" size={12} />
                        {formatMediaDuration(current.duration)}
                      </span>
                    ) : null}
                    {currentBattle ? (
                      <span
                        className={`media-battle-pill is-${currentBattle.status}`}
                        title={
                          currentBattle.status === 'current'
                            ? 'Ролик в текущем составе батла'
                            : `Ролик прошёл батл${currentBattle.battleId ? ` ${currentBattle.battleId}` : ''}`
                        }
                      >
                        {currentBattle.status === 'current' ? 'в батле' : 'прошёл батл'}
                      </span>
                    ) : null}
                  </div>
                  <div className="media-actions">
                    <a
                      className="btn media-yt"
                      href={mediaWatchUrl(current)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MediaIcon name="youtube" size={15} />
                      Смотреть на YouTube
                      <MediaIcon name="external" size={12} />
                    </a>
                    <button
                      type="button"
                      className={`btn media-fav-btn${current.favorite ? ' is-on' : ''}`}
                      onClick={() => toggleFav(current)}
                    >
                      <MediaIcon name="star" size={14} filled={Boolean(current.favorite)} />
                      {current.favorite ? 'В избранном' : 'В избранное'}
                    </button>
                    <button
                      type="button"
                      className={`btn${current.watched ? ' is-on' : ''}`}
                      onClick={() => toggleWatched(current)}
                    >
                      <MediaIcon name="eye" size={14} />
                      {current.watched ? 'Просмотрено' : 'Отметить просмотр'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => copyLink(current)}
                      title="Скопировать ссылку"
                      aria-label="Скопировать ссылку"
                    >
                      <MediaIcon name="copy" size={15} />
                    </button>
                    <span className="media-actions-sp" />
                    {canManage(current) && (
                      <>
                        <button type="button" className="btn" onClick={() => openEdit(current)}>
                          <MediaIcon name="edit" size={14} />
                          Редактировать
                        </button>
                        {currentBattle ? (
                          <span
                            className={`media-battle-lock is-${currentBattle.status}`}
                            title={
                              currentBattle.status === 'current'
                                ? 'Ролик участвует в батле — удалить его нельзя'
                                : 'Ролик прошёл батл — удалить его нельзя'
                            }
                          >
                            <MediaIcon name="info" size={13} />
                            {currentBattle.status === 'current' ? 'В батле' : 'Прошёл батл'} · удалить нельзя
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn danger"
                            onClick={() => setDeleteVideo(current)}
                          >
                            <MediaIcon name="trash" size={14} />
                            Удалить
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {current.description ? (
                    <p className="media-desc">{highlighted(current.description, query)}</p>
                  ) : null}
                  <div className="media-extra">
                    <div className="media-info-tags">
                      {current.tags.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`media-tagbtn${tags.includes(t) ? ' is-on' : ''}`}
                          style={{ '--c': TAG_COLOR[t] } as CSSProperties}
                          onClick={() => toggleTag(t)}
                          title="Показать ролики с этим тегом"
                        >
                          #{MEDIA_TAG_LABELS[t]}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!canManage(current) && (
                    <div className="media-perm">
                      <MediaIcon name="info" size={12} />
                      Редактировать и удалять этот ролик может его автор или мастер пати.
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="media-empty">
                <div className="media-empty-ic">
                  <MediaIcon name="youtube" size={26} />
                </div>
                <b>{videos.length === 0 ? 'В медиатеке пока пусто' : 'Ничего не нашлось'}</b>
                <p>
                  {videos.length === 0
                    ? 'Добавьте первую ссылку на YouTube — ролик появится в ленте и откроется в плеере.'
                    : 'Под текущие фильтры и поиск не подошёл ни один ролик. Сбросьте их или измените запрос.'}
                </p>
                <div className="media-empty-actions">
                  {videos.length > 0 && (
                    <button type="button" className="btn" onClick={resetFilters}>
                      Сбросить фильтры
                    </button>
                  )}
                  {videos.length === 0 && (
                    <button type="button" className="btn primary" onClick={openAdd}>
                      <MediaIcon name="plus" size={15} />
                      Добавить ссылку
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <aside className="media-queue" aria-label="Лента роликов">
            <div className="media-queue-head">
              <div className="media-qtabs" role="tablist" aria-label="Подборка">
                {(
                  [
                    ['all', 'Лента', searched.length],
                    ['fav', 'Избранное', favCount],
                    ['unwatched', 'Не смотрел', unwatchedCount],
                  ] as [QueueTab, string, number][]
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={queueTab === key}
                    className={`media-qtab${queueTab === key ? ' is-on' : ''}`}
                    onClick={() => setQueueTab(key)}
                  >
                    {label}
                    <b>{count}</b>
                  </button>
                ))}
              </div>
              <div className="media-queue-sub">
                <span>
                  {visible.length} {plural(visible.length, 'ролик', 'ролика', 'роликов')}
                </span>
                <span>{MEDIA_SORT_LABELS[sort]}</span>
              </div>
            </div>
            <div className="media-queue-list">
              {visible.map((video) => {
                const active = video.id === currentId
                const battle = battleOf(video)
                return (
                  <div
                    key={video.id}
                    className={`media-qrow${active ? ' is-active' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => selectVideo(video.id)}
                    onKeyDown={(e) => onQueueKey(e, video.id)}
                  >
                    <div
                      className="media-qthumb"
                      style={{
                        backgroundImage: `url("${mediaArtUri(video.tags[0], video.youtubeId)}")`,
                      }}
                    >
                      <img
                        src={mediaThumbUrl(video.youtubeId)}
                        alt=""
                        loading="lazy"
                        onError={hideBrokenImage}
                      />
                      {video.duration ? (
                        <span className="media-qdur">{formatMediaDuration(video.duration)}</span>
                      ) : null}
                      {video.watched ? (
                        <span className="media-qseen" title="Просмотрено">
                          <MediaIcon name="check" size={9} />
                        </span>
                      ) : null}
                    </div>
                    <div className="media-qinfo">
                      <span className="media-qtitle">{highlighted(video.title, query)}</span>
                      <span className="media-qmeta">
                        <span className="media-qauthor">{video.authorName}</span>
                        {video.tags.map((t) => (
                          <span
                            key={t}
                            className="media-qtag"
                            style={{ '--c': TAG_COLOR[t] } as CSSProperties}
                          >
                            {MEDIA_TAG_LABELS[t]}
                          </span>
                        ))}
                        {battle ? (
                          <span className={`media-qbattle is-${battle.status}`}>
                            {battle.status === 'current' ? 'в батле' : 'прошёл батл'}
                          </span>
                        ) : null}
                        <span>{mediaDateLabel(video.addedAt)}</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      className={`media-qfav${video.favorite ? ' is-on' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleFav(video)
                      }}
                      title={video.favorite ? 'Убрать из избранного' : 'В избранное'}
                      aria-label={video.favorite ? 'Убрать из избранного' : 'В избранное'}
                    >
                      <MediaIcon name="star" size={14} filled={Boolean(video.favorite)} />
                    </button>
                  </div>
                )
              })}
              {!visible.length && (
                <div className="media-queue-empty">
                  <b>Ничего не нашлось</b>
                  <span>Под текущие фильтры не подошёл ни один ролик.</span>
                  {hasFilters && (
                    <button type="button" className="btn tiny" onClick={resetFilters}>
                      Сбросить фильтры
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="media-queue-foot">
              <span>Клик по ролику открывает его в кинозале</span>
            </div>
          </aside>
        </div>
      </div>

      {drawerOpen && (
        <MediaDrawer
          key={drawerVideo?.id ?? 'new'}
          video={drawerVideo}
          authorLabel={authorLabel}
          onClose={closeDrawer}
          onSaved={handleSaved}
        />
      )}

      {deleteVideo && (
        <div className="modal-backdrop" {...deleteBackdrop}>
          <div className="modal small media-confirm" role="alertdialog" aria-modal="true" aria-labelledby="media-del-title">
            <h3 id="media-del-title">Удалить ролик?</h3>
            <p>
              Ролик <b>«{deleteVideo.title}»</b> исчезнет из медиатеки и ленты. Это действие нельзя
              отменить.
            </p>
            <div className="media-confirm-actions">
              <button type="button" className="btn" onClick={() => setDeleteVideo(null)}>
                Отмена
              </button>
              <button type="button" className="btn danger" onClick={confirmDelete}>
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="media-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </section>
  )
}

/* ------------------------------------------------------------- форма */

function MediaDrawer({
  video,
  authorLabel,
  onClose,
  onSaved,
}: {
  video: MediaVideo | null
  authorLabel: string
  onClose: () => void
  onSaved: (id: string | null, isNew: boolean) => void
}) {
  const isEdit = Boolean(video)
  const [url, setUrl] = useState(video ? mediaWatchUrl(video) : '')
  const [title, setTitle] = useState(video?.title ?? '')
  const [description, setDescription] = useState(video?.description ?? '')
  const [formTags, setFormTags] = useState<MediaTag[]>(video?.tags ?? [])
  const [formPublic, setFormPublic] = useState(video?.public === true)
  const [error, setError] = useState('')
  const [oembedTitle, setOembedTitle] = useState<string | null>(null)
  const [oembedState, setOembedState] = useState<'idle' | 'loading' | 'ok' | 'fail'>('idle')

  const urlRef = useRef<HTMLInputElement | null>(null)
  const titleRef = useRef<HTMLInputElement | null>(null)
  const backdrop = useBackdropDismiss(onClose)
  useEscapeClose(onClose, true)

  const parsed = parseYouTube(url)
  const parsedId = parsed?.id ?? null

  useEffect(() => {
    const target = isEdit || parsedId ? titleRef.current : urlRef.current
    const timer = window.setTimeout(() => target?.focus(), 50)
    return () => window.clearTimeout(timer)
    // Фокус ставится один раз при открытии шторки, не на каждое изменение ссылки.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /*
   * Название с YouTube через oEmbed: это необязательное удобство. Если сеть
   * или CORS недоступны, поле просто остаётся пустым — вводим вручную.
   */
  useEffect(() => {
    if (!parsedId) {
      setOembedState('idle')
      setOembedTitle(null)
      return
    }
    const controller = new AbortController()
    let alive = true
    setOembedState('loading')
    setOembedTitle(null)
    fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        'https://www.youtube.com/watch?v=' + parsedId,
      )}&format=json`,
      { signal: controller.signal },
    )
      .then((response) => {
        if (!response.ok) throw new Error('oembed')
        return response.json() as Promise<{ title?: unknown }>
      })
      .then((data) => {
        if (!alive) return
        const fetched = typeof data.title === 'string' ? data.title.trim().slice(0, 120) : ''
        if (!fetched) {
          setOembedState('fail')
          return
        }
        setOembedTitle(fetched)
        setOembedState('ok')
        setTitle((prev) => (prev.trim() ? prev : fetched))
      })
      .catch(() => {
        if (alive) setOembedState('fail')
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [parsedId])

  const toggleFormTag = (tag: MediaTag) => {
    setError('')
    if (formTags.includes(tag)) {
      setFormTags(formTags.filter((t) => t !== tag))
      return
    }
    if (formTags.length >= MEDIA_MAX_TAGS) {
      setError(`Можно выбрать не больше ${MEDIA_MAX_TAGS} тегов`)
      return
    }
    setFormTags([...formTags, tag])
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!parsed) {
      setError('Нужна ссылка на YouTube: youtube.com/watch?v=…, youtu.be/… или Shorts.')
      urlRef.current?.focus()
      return
    }
    const cleanTitle = title.replace(/\s+/g, ' ').trim()
    if (cleanTitle.length < 2) {
      setError('Дайте ролику название — по нему его будут искать.')
      titleRef.current?.focus()
      return
    }
    if (!formTags.length) {
      setError('Выберите хотя бы один тег.')
      return
    }
    if (formTags.length > MEDIA_MAX_TAGS) {
      setError(`Можно выбрать не больше ${MEDIA_MAX_TAGS} тегов.`)
      return
    }
    if (video) {
      const ok = updateMediaVideo(video.id, {
        youtubeId: parsed.id,
        title: cleanTitle,
        description,
        tags: formTags,
        public: formPublic,
      })
      if (!ok) {
        setError('Не удалось сохранить ролик. Проверьте ссылку, название и теги.')
        return
      }
      onSaved(video.id, false)
    } else {
      const id = addMediaVideo({
        youtubeId: parsed.id,
        title: cleanTitle,
        description,
        tags: formTags,
        public: formPublic,
      })
      if (!id) {
        setError('Не удалось добавить ролик. Проверьте ссылку, название и теги.')
        return
      }
      onSaved(id, true)
    }
  }

  const previewTag: MediaTag = formTags[0] ?? video?.tags[0] ?? 'daily'
  const previewSeed = parsedId ?? video?.youtubeId ?? 'new'
  const titlePulled = Boolean(oembedTitle && title.trim() === oembedTitle)

  return (
    <div className="media-drawer-back" {...backdrop}>
      <aside
        className="media-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="media-drawer-title"
      >
        <div className="media-drawer-head">
          <div className="media-drawer-ic">
            <MediaIcon name="youtube" size={20} />
          </div>
          <div className="media-drawer-headtext">
            <h3 id="media-drawer-title">{isEdit ? 'Редактировать ролик' : 'Добавить ролик'}</h3>
            <p>
              {isEdit
                ? 'Поправьте ссылку, название, теги, описание или отметку «публичный» — изменения увидят все.'
                : 'Вставьте ссылку на YouTube — название, теги и отметку «публичный» добавите ниже.'}
            </p>
          </div>
          <button type="button" className="icon-btn media-drawer-close" onClick={onClose} aria-label="Закрыть">
            <MediaIcon name="x" size={16} />
          </button>
        </div>

        <form className="media-form" onSubmit={submit} noValidate>
          <div className="media-field">
            <label htmlFor="media-url">Ссылка на YouTube</label>
            <div className="media-url-wrap">
              <span>
                <MediaIcon name="youtube" size={16} />
              </span>
              <input
                ref={urlRef}
                id="media-url"
                className="input"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value)
                  setError('')
                }}
                placeholder="https://www.youtube.com/watch?v=… или https://youtu.be/…"
              />
            </div>
            <div
              className={`media-url-status${parsed ? ' ok' : url.trim() ? ' err' : ''}`}
              aria-live="polite"
            >
              {!url.trim() && 'Вставьте ссылку вида youtube.com/watch?v=… или youtu.be/…'}
              {url.trim() && parsed && (
                <>
                  <MediaIcon name="check" size={13} /> Ссылка распознана · YouTube · ID {parsed.id}
                  {oembedState === 'loading' && ' · загружаю название…'}
                  {oembedState === 'ok' && titlePulled && ' · название подтянуто с YouTube'}
                </>
              )}
              {url.trim() && !parsed && (
                <>
                  <MediaIcon name="x" size={13} /> Не похоже на ссылку YouTube — проверьте адрес
                </>
              )}
            </div>
          </div>

          <div className="media-preview-mini">
            <div
              className="media-pm-poster"
              style={{
                backgroundImage: `url("${mediaArtUri(previewTag, previewSeed)}")`,
              }}
            >
              {parsedId && (
                <img src={mediaThumbUrl(parsedId)} alt="" onError={hideBrokenImage} />
              )}
            </div>
            <div className="media-pm-info">
              <b>
                {title.trim() || oembedTitle || (parsedId ? 'Название подтянется с YouTube' : 'Название ролика')}
              </b>
              <span>
                YouTube ·{' '}
                {formTags.length
                  ? formTags.map((t) => MEDIA_TAG_LABELS[t]).join(', ')
                  : 'теги не выбраны'}
              </span>
              <code>{parsedId ? `youtube.com/watch?v=${parsedId}` : 'ссылка ещё не распознана'}</code>
            </div>
          </div>

          <div className="media-field">
            <label htmlFor="media-title">Название</label>
            <input
              ref={titleRef}
              id="media-title"
              className="input"
              type="text"
              maxLength={120}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setError('')
              }}
              placeholder="Например: Осада Гирана — бой за замок"
            />
          </div>

          <div className="media-field">
            <div className="media-field-row">
              <span className="media-label">Теги</span>
              <span className="media-tag-count">
                {formTags.length} из {MEDIA_MAX_TAGS}
              </span>
            </div>
            <div className="media-choice-row">
              {MEDIA_TAGS.map((tag) => {
                const on = formTags.includes(tag.key)
                const locked = !on && formTags.length >= MEDIA_MAX_TAGS
                return (
                  <button
                    key={tag.key}
                    type="button"
                    className={`media-choice${on ? ' is-on' : ''}`}
                    style={{ '--c': tag.color } as CSSProperties}
                    onClick={() => toggleFormTag(tag.key)}
                    disabled={locked}
                    aria-pressed={on}
                    title={
                      locked
                        ? `Можно выбрать не больше ${MEDIA_MAX_TAGS} тегов`
                        : `Тег «${tag.label}»`
                    }
                  >
                    <MediaIcon name={tag.icon} size={13} />
                    {tag.label}
                    {on && <MediaIcon name="check" size={12} />}
                  </button>
                )
              })}
            </div>
            <small>
              Можно выбрать от 1 до {MEDIA_MAX_TAGS} тегов — по ним работают фильтр и поиск.
            </small>
          </div>

          <div className="media-field">
            <span className="media-label" id="media-public-label">
              Публичный
            </span>
            <div
              className="media-choice-row"
              role="radiogroup"
              aria-labelledby="media-public-label"
            >
              <button
                type="button"
                role="radio"
                aria-checked={formPublic}
                className={`media-choice${formPublic ? ' is-on' : ''}`}
                style={{ '--c': '#3fbf7f' } as CSSProperties}
                onClick={() => {
                  setFormPublic(true)
                  setError('')
                }}
              >
                {formPublic && <MediaIcon name="check" size={12} />}
                Да
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!formPublic}
                className={`media-choice${formPublic ? '' : ' is-on'}`}
                style={{ '--c': '#8fa0b8' } as CSSProperties}
                onClick={() => {
                  setFormPublic(false)
                  setError('')
                }}
              >
                {!formPublic && <MediaIcon name="check" size={12} />}
                Нет
              </button>
            </div>
            <small>Отметка сохраняется в базе пати.</small>
          </div>

          <div className="media-field">
            <label htmlFor="media-desc">Описание</label>
            <textarea
              id="media-desc"
              className="input media-textarea"
              maxLength={600}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="О чём ролик? Пара предложений, чтобы его нашли позже."
            />
          </div>

          <div className="media-form-as">
            <MediaIcon name="user" size={14} />
            <span>
              {isEdit ? (
                <>
                  Автор ролика: <b>{video?.authorName}</b>
                </>
              ) : (
                <>
                  Добавит <b>{authorLabel}</b>
                </>
              )}
            </span>
            <em>{isEdit ? 'изменения увидят все участники пати' : 'ролик появится в кинозале и ленте'}</em>
          </div>

          {error && (
            <div className="media-form-error" role="alert">
              {error}
            </div>
          )}

          <div className="media-form-foot">
            <button type="button" className="btn" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className="btn primary">
              {isEdit ? 'Сохранить' : 'Добавить ролик'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )
}
