/**
 * Общие детали страницы «Писькамер».
 *
 * Одна и та же кнопка реакции, одна и та же обложка с запасной картинкой,
 * один и тот же проигрыватель: данные и поведение живут здесь, а не в
 * разметке конкретного блока.
 */
import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { formatMediaDuration, mediaArtUri, mediaThumbUrl } from '@/lib/media'
import type { MediaTag } from '@/types'
import {
  PISKAMER_REACTIONS,
  piskamerHash,
  type PiskamerFeed,
  type PiskamerReactionKey,
  type PiskamerVideo,
  type ReactionCounts,
} from '@shared/piskamer'
import { ReactionIcon } from './ReactionIcons'

/** Что получает страница: ленту, занятость кнопок и действия зрителя. */
export interface PkPageProps {
  feed: PiskamerFeed
  busy: { videoId: string; reaction: PiskamerReactionKey } | null
  onReact: (videoId: string, reaction: PiskamerReactionKey) => void
  onOpen: (video: PiskamerVideo) => void
  now: number
}

const TAG_LABELS: Record<string, string> = {
  daily: 'Дейли',
  siege: 'Осады',
  epic: 'Эпики',
  olymp: 'Олимп',
  guides: 'Гайды',
  fun: 'Хихи-хаха',
}

export function tagLabel(tag: string): string {
  return TAG_LABELS[tag] ?? tag
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

export function dateLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n))
  const mod100 = abs % 100
  const mod10 = abs % 10
  if (mod100 > 10 && mod100 < 20) return many
  if (mod10 === 1) return one
  if (mod10 >= 2 && mod10 <= 4) return few
  return many
}

export function votesWord(n: number): string {
  return pluralRu(n, 'реакция', 'реакции', 'реакций')
}

export function scoreText(score: number): string {
  const n = Math.trunc(score)
  if (n > 0) return `+${n}`
  if (n < 0) return `−${Math.abs(n)}`
  return '0'
}

export function partyVars(partyId: string): CSSProperties {
  const hue = piskamerHash(`party:${partyId}`) % 360
  return { '--pk-party-hue': String(hue) } as CSSProperties
}

export function countdown(endsAt: string, now: number): string {
  const left = Math.max(0, Math.floor((new Date(endsAt).getTime() - now) / 1000))
  const h = Math.floor(left / 3600)
  const m = Math.floor((left % 3600) / 60)
  const s = left % 60
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':')
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}

/** Самые заметные реакции ролика — для краткой подписи в списках. */
export function topReactions(
  votes: ReactionCounts,
  limit = 3,
): { key: PiskamerReactionKey; count: number }[] {
  return PISKAMER_REACTIONS.map((reaction) => ({
    key: reaction.key,
    count: votes[reaction.key] ?? 0,
  }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
}

/** Обложка ролика: сначала YouTube, при ошибке — нарисованная сцена по тегу. */
export function PkThumb({
  video,
  className = '',
  showDuration = true,
}: {
  video: PiskamerVideo
  className?: string
  showDuration?: boolean
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [video.youtubeId])

  const firstTag = video.tags.find((tag): tag is MediaTag => tag in TAG_LABELS)
  const src = failed ? mediaArtUri(firstTag, video.id) : mediaThumbUrl(video.youtubeId)

  return (
    <div className={`pk-thumb${className ? ` ${className}` : ''}`}>
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => {
          if (!failed) setFailed(true)
        }}
      />
      {showDuration && video.duration ? (
        <span className="pk-thumb-dur">{formatMediaDuration(video.duration)}</span>
      ) : null}
    </div>
  )
}

function reactionTone(weight: number): 'up' | 'down' | 'flat' {
  if (weight > 0) return 'up'
  if (weight < 0) return 'down'
  return 'flat'
}

export function PkReactions({
  votes,
  active,
  busyReaction,
  locked = false,
  limitReached = false,
  onReact,
}: {
  votes: ReactionCounts
  active: readonly PiskamerReactionKey[]
  busyReaction: PiskamerReactionKey | null
  /** Голосование закрыто (фаза результатов): счётчики видны, нажимать нельзя. */
  locked?: boolean
  /** Лимит реакций за батл исчерпан: новые не поставить, свои можно снять. */
  limitReached?: boolean
  onReact?: (reaction: PiskamerReactionKey) => void
}) {
  return (
    <div
      className={`pk-reactions${locked ? ' is-locked' : ''}`}
      role="group"
      aria-label="Реакции на ролик"
    >
      {PISKAMER_REACTIONS.map((reaction) => {
        const on = active.includes(reaction.key)
        const busy = busyReaction === reaction.key
        const blockedByLimit = limitReached && !on
        const disabled = locked || busyReaction !== null || !onReact || blockedByLimit
        return (
          <button
            key={reaction.key}
            type="button"
            className={`pk-react pk-react-${reactionTone(reaction.weight)}${on ? ' is-on' : ''}${busy ? ' is-busy' : ''}${blockedByLimit ? ' is-limit' : ''}`}
            aria-pressed={on}
            disabled={disabled}
            title={
              locked
                ? `${reaction.hint} Голосование закрыто в 23:00 по Москве.`
                : blockedByLimit
                  ? `${reaction.hint} Лимит: 3 реакции за батл. Сними одну из своих, чтобы поставить другую.`
                  : `${reaction.hint} Нажми ещё раз, чтобы снять.`
            }
            onClick={() => onReact?.(reaction.key)}
          >
            <ReactionIcon name={reaction.key} className="pk-react-ico" />
            <span className="pk-react-label">{reaction.label}</span>
            <span className="pk-react-count">{votes[reaction.key] ?? 0}</span>
          </button>
        )
      })}
    </div>
  )
}

export function PkVideoModal({ video, onClose }: { video: PiskamerVideo | null; onClose: () => void }) {
  useEffect(() => {
    if (!video) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [video, onClose])

  if (!video) return null

  return createPortal(
    <div
      className="pk-modal"
      role="dialog"
      aria-modal="true"
      aria-label={video.title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="pk-modal-card">
        <button type="button" className="pk-modal-close" onClick={onClose} aria-label="Закрыть ролик">
          ×
        </button>
        <div className="pk-modal-top">
          <span className="pk-modal-party">{video.partyName}</span>
          <span className="pk-modal-author">
            {video.authorName} · {dateLabel(video.addedAt)}
          </span>
        </div>
        <h3 className="pk-modal-title">{video.title}</h3>
        <div className="pk-modal-frame">
          <iframe
            src={`https://www.youtube.com/embed/${encodeURIComponent(video.youtubeId)}?autoplay=1&rel=0`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
        <div className="pk-modal-bottom">
          {video.description ? <p>{video.description}</p> : <span />}
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.youtubeId)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Открыть на YouTube ↗
          </a>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Короткие правила заведения: что попадает в ленту, как выбирается батл и что делают реакции. */
export const PISKAMER_RULES = [
  {
    num: '01',
    title: 'Пати сама решает',
    text: 'В ленту попадают только ролики с отметкой «публичный» в кинозале пати. Остальная медиатека остаётся за закрытой дверью — мы туда не заглядываем.',
  },
  {
    num: '02',
    title: 'Алгоритм тасует',
    text: 'В заявки идут публичные ролики не старше трёх дней, которые ещё не участвовали в батле. Хеш от даты выбирает из них ролики на шест: 1 на 1, 2 на 2 или до четырёх пати по одному ролику. Подходящих заявок меньше чем от двух разных пати — раунд пропускается.',
  },
  {
    num: '03',
    title: 'Зритель добивает',
    text: 'С 15:00 до 18:00 по Москве — заявки, с 18:00 до 23:00 — голосование, с 23:00 до 04:00 победитель в белых камшотах, а остальные в зелёной блевоте. У зрителя три реакции за батл: можно все в один ролик или по одной в три разных. С одного адреса пускаем до трёх зрителей. Если хайп отрицательный у всех — в блевоте все. Доска почёта помнит всё.',
  },
] as const
