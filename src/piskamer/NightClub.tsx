/**
 * Страница «Писькамер» в стиле ночного клуба: неоновая афиша, шест и стена славы.
 *
 * Тёплый тёмно-фиолетовый фон, розовый и бирюзовый неон, наклонённые
 * карточки-шесты и бегущая строка. День живёт по московскому расписанию:
 *   15:00–18:00 — подготовка и заявки от пати;
 *   18:00–23:00 — батл и голосование;
 *   23:00–04:00 — победившая пати в белых камшотах, остальные в зелёной блевоте;
 *   04:00–15:00 — клуб закрыт.
 */
import {
  PISKAMER_MAX_REACTIONS_PER_VOTER,
  countPiskamerReactions,
  piskamerBattleFormatLabel,
  type PiskamerFeedVideo,
  type PiskamerPhase,
  type PiskamerReactionKey,
} from '@shared/piskamer'
import { DonateButton } from '../components/DonateButton'
import { PiskamerLogo } from './BrandLogo'
import { ReactionIcon } from './ReactionIcons'
import {
  PISKAMER_RULES,
  PkReactions,
  PkThumb,
  countdown,
  dateLabel,
  partyVars,
  pluralRu,
  scoreText,
  tagLabel,
  topReactions,
  votesWord,
  type PkPageProps,
} from './parts'

type ClubContender = PkPageProps['feed']['battle']['contenders'][number]
type CardMode = 'prep' | 'battle' | 'results'
type CardOutcome = 'winner' | 'loser' | null

const PHASE_KICKER: Record<PiskamerPhase, string> = {
  closed: '● клуб закрыт до 15:00 по Москве · дверь всё равно открыта',
  prep: '● подготовка батла · заявки от пати до 18:00 по Москве',
  battle: '● голосование открыто до 23:00 по Москве',
  results: '● танец победителя · белые камшоты и зелёная блевота до 04:00',
}

const PHASE_LEAD: Record<PiskamerPhase, string> = {
  closed:
    'До 15:00 по Москве шест протирают после вчерашнего. В 15:00 пати начнут подавать заявки, в 18:00 откроется голосование, в 23:00 — раздача камшотов и блевоты.',
  prep: 'Идёт подготовка: в заявки идут публичные ролики не старше трёх дней, которые ещё не участвовали в батлах. В 18:00 по Москве голосование откроется, а пока алгоритм уже выбрал, кто выйдет на шест.',
  battle:
    'Голосование открыто до 23:00 по Москве. Хеш от даты выбрал состав — никаких любимчиков: алгоритм и так никого не любит.',
  results:
    'Голосование закрыто. Победившая пати купается в белых камшотах, остальные — в зелёной блевоте до 04:00 по Москве. Если хайп отрицательный у всех — в блевоте все.',
}

const PHASE_END_NOTE: Record<PiskamerPhase, string> = {
  closed: 'до открытия заявок · 15:00 МСК',
  prep: 'до старта голосования · 18:00 МСК',
  battle: 'до конца голосования · 23:00 МСК',
  results: 'до конца шоу · 04:00 МСК',
}

const TIMETABLE: { phase: PiskamerPhase; time: string; title: string; note: string }[] = [
  { phase: 'prep', time: '15:00–18:00', title: 'Подготовка', note: 'заявки от пати' },
  { phase: 'battle', time: '18:00–23:00', title: 'Батл', note: 'голосование на шесте' },
  {
    phase: 'results',
    time: '23:00–04:00',
    title: 'Танец победителя!',
    note: 'победитель в белом, остальные в зелёном',
  },
  { phase: 'closed', time: '04:00–15:00', title: 'Клуб закрыт', note: 'шест отдыхает' },
]

const MARQUEE = [
  'ПИСЬКАМЕР',
  'БАТЛ ДНЯ',
  '15:00 — ЗАЯВКИ',
  '18:00 — ГОЛОСОВАНИЕ',
  '23:00 — ТАНЕЦ ПОБЕДИТЕЛЯ!',
  'БЕЗ ТОКЕНОВ',
  'ТОЛЬКО ПУБЛИЧНЫЕ РОЛИКИ',
  'КАМШОТ +3',
  'РЫГАЧКА −1',
  'ШЕСТ — ЭТО РИНГ',
]

function SkipBanner({ reason }: { reason: string | null }) {
  return (
    <div className="cl-skip" role="status">
      <span className="cl-skip-mark" aria-hidden="true">
        ∅
      </span>
      <div>
        <b>Раунд пропущен</b>
        <p>{reason ?? 'Публичных роликов недостаточно.'}</p>
        <small>
          Для батла нужны ролики минимум от двух разных пати: 1 на 1, 2 на 2 или до четырёх пати по
          одному ролику. Один ролик от одной пати раунд не запускает.
        </small>
      </div>
    </div>
  )
}

function ClubCard({
  video,
  index,
  mode,
  leader,
  outcome,
  my,
  busy,
  limitReached = false,
  onReact,
  onOpen,
}: {
  video: ClubContender
  index: number
  mode: CardMode
  leader: boolean
  outcome: CardOutcome
  my: readonly PiskamerReactionKey[]
  busy: PkPageProps['busy']
  limitReached?: boolean
  onReact: PkPageProps['onReact']
  onOpen: PkPageProps['onOpen']
}) {
  const busyHere = busy?.videoId === video.id ? busy.reaction : null
  const className = [
    'cl-card',
    leader ? 'is-leader' : '',
    outcome ? `is-${outcome}` : '',
    mode === 'prep' ? 'is-prep' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const badge =
    mode === 'battle' && leader
      ? { text: 'лучший шест', cls: 'cl-card-crown' }
      : mode === 'results' && outcome === 'winner'
        ? { text: 'в камшотах', cls: 'cl-card-crown cl-card-crown-win' }
        : mode === 'results' && outcome === 'loser'
          ? { text: 'в блевоте', cls: 'cl-card-crown cl-card-crown-lose' }
          : mode === 'prep'
            ? { text: 'заявка', cls: 'cl-card-crown cl-card-crown-prep' }
            : null

  return (
    <article className={className} style={partyVars(video.partyId)}>
      {badge ? <span className={badge.cls}>{badge.text}</span> : null}

      {outcome ? (
        <span className={`cl-card-decor cl-card-decor-${outcome}`} aria-hidden="true">
          <ReactionIcon
            name={outcome === 'winner' ? 'camshot' : 'burp'}
            className="cl-decor-ico cl-decor-ico-1"
          />
          <ReactionIcon
            name={outcome === 'winner' ? 'camshot' : 'burp'}
            className="cl-decor-ico cl-decor-ico-2"
          />
          <i className="cl-decor-drop cl-decor-drop-1" />
          <i className="cl-decor-drop cl-decor-drop-2" />
          <i className="cl-decor-drop cl-decor-drop-3" />
          <i className="cl-decor-drop cl-decor-drop-4" />
        </span>
      ) : null}

      <div className="cl-card-head">
        <span className="cl-table">шест №{index + 1}</span>
        <span className="cl-party">
          <i aria-hidden="true" />
          {video.partyName}
        </span>
      </div>

      <button
        type="button"
        className="cl-card-thumb"
        onClick={() => onOpen(video)}
        aria-label={`Смотреть ролик «${video.title}»`}
      >
        <PkThumb video={video} />
        <span className="cl-card-play" aria-hidden="true">
          ▶
        </span>
        <span className="cl-card-score">
          <small>хайп</small>
          <b>{scoreText(video.score)}</b>
        </span>
      </button>

      <div className="cl-card-body">
        <h3>{video.title}</h3>
        <p>
          {video.authorName} · {dateLabel(video.addedAt)}
          {video.tags[0] ? ` · ${tagLabel(video.tags[0])}` : ''}
        </p>
      </div>

      {mode === 'battle' ? (
        <PkReactions
          votes={video.votes}
          active={my}
          busyReaction={busyHere}
          limitReached={limitReached}
          onReact={(reaction) => onReact(video.id, reaction)}
        />
      ) : mode === 'results' ? (
        <PkReactions votes={video.votes} active={my} busyReaction={null} locked />
      ) : (
        <div className="cl-card-wait">
          <ReactionIcon name="camshot" className="cl-card-wait-ico" />
          <span>голосование откроется в 18:00 по Москве</span>
        </div>
      )}

      <div className="cl-card-foot">
        <span>
          {video.voteCount} {votesWord(video.voteCount)} {mode === 'prep' ? 'на старте' : 'сегодня'}
        </span>
        <span>всего {scoreText(video.allTimeScore)}</span>
      </div>
    </article>
  )
}

function ClubHallCard({
  video,
  index,
  onOpen,
}: {
  video: PiskamerFeedVideo
  index: number
  onOpen: PkPageProps['onOpen']
}) {
  const top = topReactions(video.allTime, 3)
  return (
    <button
      type="button"
      className={`cl-hall-card${index < 3 ? ' is-top' : ''}`}
      style={partyVars(video.partyId)}
      onClick={() => onOpen(video)}
      aria-label={`Смотреть ролик «${video.title}»`}
    >
      <span className="cl-hall-rank">{String(index + 1).padStart(2, '0')}</span>
      <span className="cl-hall-thumb">
        <PkThumb video={video} showDuration={false} />
      </span>
      <span className="cl-hall-party">
        <i aria-hidden="true" />
        {video.partyName}
      </span>
      {video.battleStatus ? (
        <span className={`cl-hall-battle is-${video.battleStatus}`}>
          {video.battleStatus === 'current' ? 'в батле' : 'прошёл батл'}
        </span>
      ) : null}
      <b className="cl-hall-title">{video.title}</b>
      <small className="cl-hall-by">
        {video.authorName} · {dateLabel(video.addedAt)}
      </small>
      <span className="cl-hall-foot">
        <span className="cl-hall-reactions">
          {top.length ? (
            top.map((row) => (
              <span key={row.key}>
                <ReactionIcon name={row.key} /> {row.count}
              </span>
            ))
          ) : (
            <em>тихо</em>
          )}
        </span>
        <span className="cl-hall-score">{scoreText(video.allTimeScore)}</span>
      </span>
    </button>
  )
}

export function NightClub({ feed, busy, onReact, onOpen, now }: PkPageProps) {
  const { phase, schedule, battle } = feed
  const contenders = battle.contenders
  const formatLabel = battle.format ? piskamerBattleFormatLabel(battle.format) : ''
  const remaining = countdown(schedule.phaseEndsAt, now)
  const myReactionCount = countPiskamerReactions(feed.myVotes)
  const myLimitReached = myReactionCount >= PISKAMER_MAX_REACTIONS_PER_VOTER

  // Пати на шесте без повторов: в 2×2 одна пати занимает два шеста.
  const lineupParties: { partyId: string; partyName: string; count: number }[] = []
  for (const video of contenders) {
    const found = lineupParties.find((row) => row.partyId === video.partyId)
    if (found) found.count += 1
    else lineupParties.push({ partyId: video.partyId, partyName: video.partyName, count: 1 })
  }

  // Заявки — только подходящие публичные ролики (не старше трёх дней и ещё
  // не участвовавшие в батлах), сгруппированные по пати.
  const appMap = new Map<
    string,
    { partyId: string; partyName: string; videos: { id: string; title: string }[] }
  >()
  for (const video of feed.hall) {
    if (!video.eligible) continue
    const app = appMap.get(video.partyId)
    if (app) app.videos.push({ id: video.id, title: video.title })
    else {
      appMap.set(video.partyId, {
        partyId: video.partyId,
        partyName: video.partyName,
        videos: [{ id: video.id, title: video.title }],
      })
    }
  }
  const applications = [...appMap.values()].sort(
    (a, b) => b.videos.length - a.videos.length || a.partyName.localeCompare(b.partyName, 'ru'),
  )

  const stageLead =
    battle.skipped && phase !== 'closed'
      ? `Раунд пропущен: ${battle.skipReason ?? 'публичных роликов недостаточно.'} Для батла нужны ролики минимум от двух разных пати.`
      : PHASE_LEAD[phase]
  const winnerPartyName = battle.winnerPartyId
    ? contenders.find((video) => video.partyId === battle.winnerPartyId)?.partyName ?? 'Победитель'
    : null
  const loserNames = battle.loserPartyIds.map(
    (partyId) => contenders.find((video) => video.partyId === partyId)?.partyName ?? partyId,
  )

  return (
    <div className="pk-club">
      <header className="cl-top">
        <div className="cl-wrap cl-top-in">
          <a className="cl-brand" href="#cl-top" aria-label="Писькамер — наверх">
            <PiskamerLogo className="cl-brand-mark" />
            <span className="cl-brand-text">
              <b>ПИСЬКАМЕР</b>
              <small>night club &amp; public videos</small>
            </span>
          </a>
          <nav className="cl-nav" aria-label="Разделы Писькамера">
            <a href="#cl-stage">Шест</a>
            <a href="#cl-wall">Стена славы</a>
            <a href="#cl-rules">Правила</a>
          </nav>
          <div className="cl-top-right">
            {feed.demo ? <span className="cl-demo">демо-режим</span> : null}
            <DonateButton />
            <a className="cl-back" href="../" title="Открыть Const Party Pilot">
              Кинозал пати ↗
            </a>
          </div>
        </div>
      </header>

      <main id="cl-top">
        <section className="cl-hero">
          <div className="cl-wrap cl-hero-in">
            <div className="cl-hero-copy">
              <span className="cl-kicker">{PHASE_KICKER[phase]}</span>
              <h1>
                ПИСЬКА<span>МЕР</span>
              </h1>
              <p className="cl-lead">
                Ночной клуб, где на шесте — публичные ролики ваших пати, а публика вместо
                аплодисментов кидает камшоты. Без токенов, без регистрации, без права на достоинство.
              </p>
              <div className="cl-hero-actions">
                <a className="cl-btn cl-btn-hot" href="#cl-stage">
                  К шесту ↘
                </a>
                <a className="cl-btn cl-btn-cold" href="#cl-wall">
                  Стена славы
                </a>
              </div>
              <dl className="cl-stats">
                <div>
                  <dt>{feed.publicCount}</dt>
                  <dd>публичных роликов</dd>
                </div>
                <div>
                  <dt>{feed.partyCount}</dt>
                  <dd>пати в меню</dd>
                </div>
                <div>
                  <dt>{contenders.length}</dt>
                  <dd>на шесте сегодня</dd>
                </div>
              </dl>
            </div>

            <aside className="cl-sign" aria-label="Программа вечера">
              <span className="cl-sign-top">сегодня в программе</span>
              <b className="cl-sign-name">БАТЛ ДНЯ</b>
              {battle.skipped ? (
                <p className="cl-sign-empty">Раунд пропущен: {battle.skipReason}</p>
              ) : phase === 'closed' ? (
                <>
                  <span className="cl-sign-timer">{remaining}</span>
                  <span className="cl-sign-note">{PHASE_END_NOTE.closed}</span>
                  <p className="cl-sign-empty">
                    В 15:00 пати откроют заявки, в 18:00 начнётся голосование.
                  </p>
                </>
              ) : (
                <>
                  <span className="cl-sign-timer">{remaining}</span>
                  <span className="cl-sign-note">{PHASE_END_NOTE[phase]}</span>
                  <ul className="cl-sign-list">
                    {lineupParties.map((row, index) => {
                      const win = phase === 'results' && row.partyId === battle.winnerPartyId
                      const lose = phase === 'results' && !win
                      return (
                        <li key={row.partyId} className={win ? 'is-win' : lose ? 'is-lose' : undefined}>
                          <span>{String(index + 1).padStart(2, '0')}</span>
                          <b>
                            {row.partyName}
                            {row.count > 1 ? ` ×${row.count}` : ''}
                          </b>
                          {phase === 'results' ? <em>{win ? 'в камшотах' : 'в блевоте'}</em> : null}
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
              <span className="cl-sign-face">face control: со спущенными штанами</span>
            </aside>
          </div>

          <div className="cl-marquee" aria-hidden="true">
            <div className="cl-marquee-track">
              {[0, 1].map((dup) => (
                <span key={dup}>
                  {MARQUEE.map((word, index) => (
                    <b key={index}>
                      {word} <i>✦</i>
                    </b>
                  ))}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="cl-stage" id="cl-stage">
          <div className="cl-wrap">
            <div className="cl-sec-head">
              <span className="cl-sec-kicker">
                // шест · батл дня · {battle.id}
                {battle.format ? ` · формат ${formatLabel}` : ''}
              </span>
              <h2>СЕГОДНЯ НА ШЕСТЕ</h2>
              <p>{stageLead}</p>
            </div>

            <div className="cl-timetable-wrap">
              <div className="cl-timetable-head">
                <span>расписание · Москва (UTC+3)</span>
                <b>
                  {remaining} · {PHASE_END_NOTE[phase]}
                </b>
              </div>
              <ol className="cl-timetable">
                {TIMETABLE.map((item) => {
                  const current = item.phase === phase
                  return (
                    <li key={item.phase} className={`cl-tt${current ? ' is-now' : ''}`}>
                      <span className="cl-tt-time">{item.time}</span>
                      <b className="cl-tt-title">{item.title}</b>
                      <small className="cl-tt-note">{item.note}</small>
                      {current ? <em className="cl-tt-now">сейчас</em> : null}
                    </li>
                  )
                })}
              </ol>
            </div>

            {phase === 'closed' ? (
              <div className="cl-empty cl-empty-closed">
                <b>Шест протирают после вчерашнего.</b>
                <p>
                  Клуб спит до 15:00 по Москве. С 15:00 до 18:00 пати подают заявки, с 18:00 до
                  23:00 идёт голосование, а с 23:00 до 04:00 победитель купается в белых камшотах,
                  остальные — в зелёной блевоте.
                </p>
                <span className="cl-empty-timer">до открытия заявок: {remaining}</span>
              </div>
            ) : null}

            {phase === 'prep' ? (
              <>
                <div className="cl-apps">
                  <div className="cl-apps-head">
                    <b>ЗАЯВКИ ОТ ПАТИ</b>
                    <span>публичные ролики не старше 3 дней и ещё не участвовавшие в батле · приём до 18:00</span>
                  </div>
                  {applications.length === 0 ? (
                    <p className="cl-apps-empty">
                      Заявок пока нет. Отметьте ролик публичным в кинозале пати — заявкой станет
                      ролик не старше трёх дней, который ещё не участвовал в батле.
                    </p>
                  ) : (
                    <div className="cl-apps-grid">
                      {applications.map((app) => (
                        <article key={app.partyId} className="cl-app" style={partyVars(app.partyId)}>
                          <div className="cl-app-top">
                            <span className="cl-party">
                              <i aria-hidden="true" />
                              {app.partyName}
                            </span>
                            <b>
                              {app.videos.length} {pluralRu(app.videos.length, 'заявка', 'заявки', 'заявок')}
                            </b>
                          </div>
                          <ul>
                            {app.videos.map((video) => (
                              <li key={video.id}>{video.title}</li>
                            ))}
                          </ul>
                        </article>
                      ))}
                    </div>
                  )}
                </div>

                {battle.skipped ? (
                  <SkipBanner reason={battle.skipReason} />
                ) : (
                  <>
                    <p className="cl-stage-note">
                      <b>Состав на 18:00 уже выбран хешем от даты:</b> формат {formatLabel},{' '}
                      {battle.format === 'two-on-two'
                        ? 'по два ролика от каждой пати'
                        : 'по одному ролику от каждой пати'}
                      . Голосование откроется в 18:00 по Москве.
                    </p>
                    <div className={`cl-cards cl-cards-${contenders.length}`}>
                      {contenders.map((video, index) => (
                        <ClubCard
                          key={video.id}
                          video={video}
                          index={index}
                          mode="prep"
                          leader={false}
                          outcome={null}
                          my={[]}
                          busy={null}
                          onReact={onReact}
                          onOpen={onOpen}
                        />
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : null}

            {phase === 'battle' ? (
              battle.skipped ? (
                <SkipBanner reason={battle.skipReason} />
              ) : (
                <>
                  <p className="cl-stage-note">
                    <b>Формат: {formatLabel}</b> ·{' '}
                    {battle.format === 'two-on-two'
                      ? 'две пати по два ролика'
                      : 'по одному ролику от каждой пати'}{' '}
                    · голосование до 23:00 по Москве
                  </p>
                  <p className={`cl-vote-limit${myLimitReached ? ' is-full' : ''}`} role="status">
                    <b>
                      Твои реакции за батл: {myReactionCount} из {PISKAMER_MAX_REACTIONS_PER_VOTER}
                    </b>
                    <span>
                      {myLimitReached
                        ? 'лимит исчерпан — нажми на свою реакцию, чтобы снять её и освободить место'
                        : 'можно все три в один ролик или по одной в три разных'}
                    </span>
                  </p>
                  <div className={`cl-cards cl-cards-${contenders.length}`}>
                    {contenders.map((video, index) => (
                      <ClubCard
                        key={video.id}
                        video={video}
                        index={index}
                        mode="battle"
                        leader={battle.leaderId === video.id}
                        outcome={null}
                        my={feed.myVotes[video.id] ?? []}
                        busy={busy}
                        limitReached={myLimitReached}
                        onReact={onReact}
                        onOpen={onOpen}
                      />
                    ))}
                  </div>
                </>
              )
            ) : null}

            {phase === 'results' ? (
              battle.skipped ? (
                <SkipBanner reason={battle.skipReason} />
              ) : (
                <>
                  {battle.winnerPartyId ? (
                    <div className="cl-result">
                      <div className="cl-result-main">
                        <span className="cl-result-kicker">победившая пати</span>
                        <b className="cl-result-party">{winnerPartyName}</b>
                        <span className="cl-result-pill cl-result-pill-win">
                          <ReactionIcon name="camshot" /> в белых камшотах
                        </span>
                      </div>
                      <div className="cl-result-side">
                        <span className="cl-result-kicker">в зелёной блевоте</span>
                        <b className="cl-result-losers">{loserNames.join(' · ') || '—'}</b>
                        <span className="cl-result-timer">до 04:00 по Москве · {remaining}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="cl-result cl-result-empty">
                      <div className="cl-result-main">
                        <span className="cl-result-kicker">
                          {battle.totalVotes === 0
                            ? 'победителя нет · никто не голосовал'
                            : 'победителя нет · у всех отрицательный хайп'}
                        </span>
                        <b className="cl-result-party">
                          {battle.totalVotes === 0 ? 'Тишина в зале' : 'Все в минусе'}
                        </b>
                        <span className="cl-result-pill cl-result-pill-lose">
                          <ReactionIcon name="burp" /> все в зелёной блевоте
                        </span>
                      </div>
                      <div className="cl-result-side">
                        <span className="cl-result-timer">до 04:00 по Москве · {remaining}</span>
                      </div>
                    </div>
                  )}
                  <div className={`cl-cards cl-cards-${contenders.length}`}>
                    {contenders.map((video, index) => (
                      <ClubCard
                        key={video.id}
                        video={video}
                        index={index}
                        mode="results"
                        leader={false}
                        outcome={video.partyId === battle.winnerPartyId ? 'winner' : 'loser'}
                        my={feed.myVotes[video.id] ?? []}
                        busy={null}
                        onReact={onReact}
                        onOpen={onOpen}
                      />
                    ))}
                  </div>
                </>
              )
            ) : null}
          </div>
        </section>

        <section className="cl-wall" id="cl-wall">
          <div className="cl-wrap">
            <div className="cl-sec-head">
              <span className="cl-sec-kicker">// всё, что пати решили показать</span>
              <h2>СТЕНА СЛАВЫ</h2>
              <p>
                Общий хайп за всё время: голосование закрывается в 23:00 по Москве, а эта стена
                остаётся висеть, как объявление о пропаже совести.
              </p>
            </div>

            {feed.hall.length === 0 ? (
              <div className="cl-empty">
                <b>Стена пока голая, как аргументы в чате.</b>
                <p>Отметьте ролик публичным в кинозале пати — и он займёт здесь своё место.</p>
              </div>
            ) : (
              <div className="cl-wall-grid">
                {feed.hall.map((video, index) => (
                  <ClubHallCard key={video.id} video={video} index={index} onOpen={onOpen} />
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="cl-rules" id="cl-rules">
          <div className="cl-wrap">
            <div className="cl-sec-head">
              <span className="cl-sec-kicker">// правила заведения</span>
              <h2>ЧТО МОЖНО, А ЧТО НЕ ОЧЕНЬ</h2>
            </div>
            <div className="cl-rules-grid">
              {PISKAMER_RULES.map((rule) => (
                <article key={rule.num} className="cl-rule">
                  <span>{rule.num}</span>
                  <h3>{rule.title}</h3>
                  <p>{rule.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="cl-foot">
        <div className="cl-wrap cl-foot-in">
          <div className="cl-foot-brand">
            <PiskamerLogo className="cl-foot-logo" />
            <b>ПИСЬКАМЕР</b>
          </div>
          <p>
            Шуточная витрина публичных роликов пати. Реакции — дружеский подкол, а не приговор.
            Авторы роликов — их авторы, YouTube — не мы, а токсичность — наша.
          </p>
          <a href="../">← Const Party Pilot</a>
        </div>
      </footer>
    </div>
  )
}
