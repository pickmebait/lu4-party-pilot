import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  reactionDef,
  type PiskamerFeed,
  type PiskamerReactionKey,
  type PiskamerVideo,
} from '@shared/piskamer'
import { PiskamerLogo } from './BrandLogo'
import { NightClub } from './NightClub'
import { PkVideoModal, useNow } from './parts'
import { ReactionIcon, ReactionIconSprite } from './ReactionIcons'
import {
  PiskamerApiError,
  fetchPiskamerFeed,
  resolvePiskamerApi,
  sendPiskamerReaction,
} from './api'
import './piskamer.css'
import '../donate-button.css'

const POLL_MS = 25_000

interface ToastState {
  text: string
  reaction?: PiskamerReactionKey
}

function readApiError(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Что-то пошло не так'
}

function PiskamerApp() {
  const api = useMemo(() => resolvePiskamerApi(), [])
  const [feed, setFeed] = useState<PiskamerFeed | null>(null)
  const [loading, setLoading] = useState(true)
  const [bootError, setBootError] = useState<string | null>(null)
  const [busy, setBusy] = useState<{ videoId: string; reaction: PiskamerReactionKey } | null>(null)
  const [selected, setSelected] = useState<PiskamerVideo | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  /*
   * Часы страницы идут от серверного времени: в ответе есть generatedAt.
   * Так обратный отсчёт не врёт при сбитом времени на телефоне, а в демо
   * с параметром ?at= показывает выбранную фазу дня.
   */
  const [clockSkew, setClockSkew] = useState(0)
  const feedRef = useRef<PiskamerFeed | null>(null)
  feedRef.current = feed
  const reloadedBoundaryRef = useRef('')
  const tick = useNow()
  const serverNow = tick + clockSkew

  const applyFeed = useCallback((next: PiskamerFeed) => {
    const generated = Date.parse(next.generatedAt)
    if (Number.isFinite(generated)) setClockSkew(generated - Date.now())
    setFeed(next)
  }, [])

  const load = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      try {
        const next = await fetchPiskamerFeed(api, signal)
        applyFeed(next)
        setBootError(null)
        setLoading(false)
      } catch (error) {
        if (signal?.aborted) return
        if (!silent || !feedRef.current) {
          setBootError(readApiError(error))
          setLoading(false)
        }
      }
    },
    [api, applyFeed],
  )

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(undefined, true)
    }, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load(undefined, true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  /*
   * Границы фаз (15:00, 18:00, 23:00, 04:00 по Москве): как только серверные
   * часы дотянули до конца текущей фазы, сразу перечитываем ленту, не
   * дожидаясь очередного опроса раз в 25 секунд.
   */
  useEffect(() => {
    if (!feed) return
    const endsAt = Date.parse(feed.schedule.phaseEndsAt)
    if (!Number.isFinite(endsAt) || serverNow < endsAt) return
    if (reloadedBoundaryRef.current === feed.schedule.phaseEndsAt) return
    reloadedBoundaryRef.current = feed.schedule.phaseEndsAt
    void load(undefined, true)
  }, [serverNow, feed, load])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const onReact = useCallback(
    async (videoId: string, reaction: PiskamerReactionKey) => {
      const current = feedRef.current
      if (!current || current.phase !== 'battle' || current.battle.skipped || busy) return
      setBusy({ videoId, reaction })
      try {
        const result = await sendPiskamerReaction(api, {
          battleId: current.battle.id,
          videoId,
          reaction,
        })
        applyFeed(result.feed)
        const def = reactionDef(reaction)
        setToast(
          result.voted
            ? { reaction, text: `${def.label}: засчитано. Хайп поехал.` }
            : { reaction, text: `${def.label}: отменил, будто передумал.` },
        )
      } catch (error) {
        const message = readApiError(error)
        setToast({ text: message })
        // Батл сменился, фаза закрылась или токен устарел — подтягиваем ленту.
        const status = error instanceof PiskamerApiError ? error.status : 0
        if (status === 401 || status === 409 || /сменился|закрыт|открыт|Клуб|устарел/i.test(message)) {
          void load(undefined, true)
        }
      } finally {
        setBusy(null)
      }
    },
    [api, busy, load, applyFeed],
  )

  const onOpen = useCallback((video: PiskamerVideo) => setSelected(video), [])

  const retry = () => {
    setLoading(true)
    setBootError(null)
    void load()
  }

  if (loading && !feed) {
    return (
      <div className="pk-boot">
        <PiskamerLogo className="pk-boot-logo" />
        <b>Поднимаем Писькамер…</b>
        <span>Считаем реакции и делаем вид, что так задумано.</span>
      </div>
    )
  }

  if (!feed) {
    return (
      <div className="pk-boot pk-boot-error">
        <PiskamerLogo className="pk-boot-logo" />
        <b>Писькамер не отвечает</b>
        <span>{bootError ?? 'Сервер промолчал. Бывает.'}</span>
        <button type="button" className="pk-boot-retry" onClick={retry}>
          Попробовать ещё раз
        </button>
      </div>
    )
  }

  return (
    <div className="pk-app">
      <ReactionIconSprite />
      <NightClub feed={feed} busy={busy} onReact={onReact} onOpen={onOpen} now={serverNow} />

      <PkVideoModal video={selected} onClose={() => setSelected(null)} />

      {toast ? (
        <div className="pk-toast" role="status">
          {toast.reaction ? <ReactionIcon name={toast.reaction} className="pk-toast-ico" /> : null}
          <span>{toast.text}</span>
        </div>
      ) : null}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PiskamerApp />
  </StrictMode>,
)
