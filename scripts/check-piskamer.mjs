/**
 * Проверка правил «Писькамера» без браузера и без сети.
 *
 * Проверяется то, что нельзя заметить на скриншоте, но что ломает батл:
 * в ленту попадают только публичные ролики, расписание живёт по Москве,
 * форматы 2 на 2 / 1 на 1 / до четырёх пати собираются по правилам, а при
 * нехватке пати раунд пропускается; реакции складываются и снимаются,
 * а чужой id зрителя не попадает в файл голосов в открытом виде.
 */
import { build } from 'esbuild'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const папка = mkdtempSync(join(tmpdir(), 'pp-piskamer-check-'))
const выход = join(папка, 'piskamer.mjs')

let пройдено = 0
const ошибки = []

const равно = (подпись, получили, ждём) => {
  пройдено++
  if (JSON.stringify(получили) !== JSON.stringify(ждём)) {
    ошибки.push(подпись + ': получили ' + JSON.stringify(получили) + ', ждём ' + JSON.stringify(ждём))
  }
}
const правда = (подпись, значение) => равно(подпись, Boolean(значение), true)

try {
  /* ----------------------------------------------------- сама страница */

  const страница = readFileSync(resolve('schlongoscope/index.html'), 'utf8')
  const SITE_PAGE = 'https://pickmebait.github.io/lu4-party-pilot/schlongoscope/'
  правда('Писькамер собирается отдельным входом Vite', страница.includes('src="/src/piskamer/main.tsx"'))
  правда('старого адреса piskamer.html больше нет', !existsSync(resolve('piskamer.html')))
  правда('страница Писькамера открыта для индексации', страница.includes('name="robots" content="index, follow'))
  правда('канонический адрес /schlongoscope/', страница.includes(`rel="canonical" href="${SITE_PAGE}"`))
  правда('og:url совпадает с каноническим', страница.includes(`property="og:url" content="${SITE_PAGE}"`))
  правда('у страницы есть описание', /<meta\s+name="description"\s+content="[^"]{80,}/.test(страница))
  правда(
    'у Писькамера своя OG-картинка с логотипом',
    страница.includes(
      'property="og:image" content="https://pickmebait.github.io/lu4-party-pilot/schlongoscope-og.png"',
    ) && existsSync(resolve('public/schlongoscope-og.png')),
  )

  const vite = readFileSync(resolve('vite.config.ts'), 'utf8')
  правда('Vite собирает schlongoscope/index.html', vite.includes("'./schlongoscope/index.html'"))
  правда('dev-сервер отдаёт страницу по /schlongoscope', vite.includes("'/schlongoscope'"))

  const лендингИсходник = readFileSync(resolve('src/components/LandingSections.tsx'), 'utf8')
  правда(
    'лендинг ведёт на ./schlongoscope',
    (лендингИсходник.match(/\.\/schlongoscope/g) ?? []).length >= 2 && !лендингИсходник.includes('piskamer.html'),
  )

  /* ------------------------------------------- дизайн: ночной клуб */

  const вход = readFileSync(resolve('src/piskamer/main.tsx'), 'utf8')
  const клуб = readFileSync(resolve('src/piskamer/NightClub.tsx'), 'utf8')
  const детали = readFileSync(resolve('src/piskamer/parts.tsx'), 'utf8')
  const иконки = readFileSync(resolve('src/piskamer/ReactionIcons.tsx'), 'utf8')
  const стили = readFileSync(resolve('src/piskamer/piskamer.css'), 'utf8')

  const лого = readFileSync(resolve('src/piskamer/BrandLogo.tsx'), 'utf8')
  правда('логотип Писькамера — губы с кляпом и пирсингом', лого.includes('export function PiskamerLogo') && лого.includes('pk-logo-gagball'))
  правда('логотип стоит в шапке и подвале клуба', клуб.includes('<PiskamerLogo') && !клуб.includes('<PkLogo'))
  правда(
    'в шапке Писькамера есть пончик донатов',
    клуб.includes("from '../components/DonateButton'") &&
      клуб.includes('<DonateButton />') &&
      клуб.indexOf('<DonateButton />') < клуб.indexOf('className="cl-back"'),
  )
  правда('общие стили пончика подключены к Писькамеру', вход.includes("import '../donate-button.css'"))
  правда('логотип есть на загрузке', вход.includes('<PiskamerLogo'))
  правда('у страницы свой фавикон с логотипом', страница.includes('href="/schlongoscope.svg"') && existsSync(resolve('public/schlongoscope.svg')))
  правда('страница рисует ночной клуб', вход.includes("from './NightClub'") && вход.includes('<NightClub'))
  правда('в приложении нет переключателя мокапов', !вход.includes('pk-mockbar') && !стили.includes('pk-mockbar'))
  правда(
    'в стилях остался только клубный дизайн',
    стили.includes('.pk-club') && !стили.includes('.pk-arena') && !стили.includes('.pk-press'),
  )
  правда('шест вместо столика: заголовок', клуб.includes('СЕГОДНЯ НА ШЕСТЕ') && !клуб.includes('СЕГОДНЯ НА СЦЕНЕ'))
  правда('шест вместо столика: карточки', клуб.includes('шест №') && клуб.includes('лучший шест'))
  правда('в текстах не осталось столиков', !/столик/i.test(клуб) && !/столик/i.test(детали))
  правда('face control со спущенными штанами', клуб.includes('face control: со спущенными штанами'))
  правда(
    'фаза результатов называется «Танец победителя!»',
    клуб.includes('Танец победителя!') &&
      !клуб.includes('Камшоты и блевота') &&
      !клуб.includes('КАМШОТЫ И БЛЕВОТА'),
  )
  правда('в клубе есть расписание дня', клуб.includes('cl-timetable') && стили.includes('.cl-timetable'))
  правда('в клубе есть заявки и результаты', клуб.includes('ЗАЯВКИ ОТ ПАТИ') && клуб.includes('cl-result'))
  правда('в клубе есть стили победителя и проигравших', стили.includes('.cl-card.is-winner') && стили.includes('.cl-card.is-loser'))

  /* ------------------------------------------------- свои иконки реакций */

  const ключиРеакций = ['camshot', 'dick', 'burp', 'cringe', 'clown', 'snooze']
  for (const ключ of ключиРеакций) {
    правда('иконка реакции нарисована: ' + ключ, иконки.includes(`id="pk-ri-${ключ}"`))
  }
  правда('иконки реакций подключаются спрайтом', вход.includes('<ReactionIconSprite') && иконки.includes('ReactionIconSprite'))
  правда('в кнопках реакций не эмодзи', детали.includes('<ReactionIcon') && !детали.includes('.emoji'))
  const старыеЭмодзи = ['💦', '🍆', '🤮', '🥴', '🤡', '🥱']
  const текстыСтраницы = [вход, клуб, детали, иконки].join('\n')
  правда(
    'старых эмодзи реакций не осталось на странице',
    старыеЭмодзи.every((эмодзи) => !текстыСтраницы.includes(эмодзи)),
  )

  /* ----------------------------------- сервер следит за фазами */

  const медиа = readFileSync(resolve('src/components/Media.tsx'), 'utf8')
  правда(
    'в разделе медиа есть кнопка Писькамера в новом окне',
    медиа.includes("href={siteAsset('schlongoscope')}") &&
      медиа.includes('media-piskamer') &&
      медиа.includes('target="_blank"'),
  )
  правда(
    'медиа помечает ролики из батла и не даёт их удалить',
    медиа.includes('media-battle-pill') &&
      медиа.includes('media-battle-lock') &&
      медиа.includes('удалить его нельзя') &&
      медиа.includes('battleOf(deleteVideo)'),
  )

  const воркер = readFileSync(resolve('worker/src/index.ts'), 'utf8')
  правда('воркер проверяет фазу голосования', воркер.includes('piskamerPhase(now)') && воркер.includes('piskamerVoteBlockedMessage'))
  const демо = readFileSync(resolve('scripts/demo-api.mjs'), 'utf8')
  правда('демо-API тоже проверяет фазу', демо.includes('pk.piskamerPhase(now)') && демо.includes('pk.piskamerVoteBlockedMessage'))
  правда('демо-API умеет показывать фазу через ?at=', демо.includes('demoNow('))

  const клиентApi = readFileSync(resolve('src/piskamer/api.ts'), 'utf8')
  правда(
    'воркер выдаёт и проверяет подписанный токен зрителя',
    воркер.includes('issuePiskamerVoterToken') &&
      воркер.includes('verifyPiskamerVoterToken') &&
      воркер.includes('voterToken') &&
      !воркер.includes('isValidPiskamerVoter'),
  )
  правда(
    'воркер ограничивает частоту, число зрителей с адреса и чужие Origin',
    воркер.includes('hitPiskamerRateLimit') &&
      воркер.includes('piskamerIpKey') &&
      воркер.includes('PISKAMER_RATE_LIMIT_MESSAGE') &&
      воркер.includes('originDenied') &&
      воркер.includes('ALLOWED_ORIGIN'),
  )
  правда(
    'демо-API тоже проверяет токен, адрес и частоту',
    демо.includes('verifyPiskamerVoterToken') &&
      демо.includes('issuePiskamerVoterToken') &&
      демо.includes('hitPiskamerRateLimit') &&
      демо.includes('piskamerIpKey') &&
      !демо.includes('isValidPiskamerVoter'),
  )
  правда(
    'клиент хранит токен зрителя с сервера, а не придумывает id',
    клиентApi.includes('pp:piskamer:token') &&
      клиентApi.includes('voterToken') &&
      !клиентApi.includes('newVoterId') &&
      !клиентApi.includes('pp:piskamer:voter') &&
      !клиентApi.includes('function getPiskamerVoter('),
  )
  правда(
    'в клубе виден лимит реакций и заблокированы лишние кнопки',
    клуб.includes('PISKAMER_MAX_REACTIONS_PER_VOTER') &&
      клуб.includes('cl-vote-limit') &&
      клуб.includes('limitReached={myLimitReached}') &&
      детали.includes('limitReached') &&
      детали.includes('blockedByLimit') &&
      стили.includes('.cl-vote-limit') &&
      стили.includes('.pk-react.is-limit'),
  )
  правда(
    'ALLOWED_ORIGIN в wrangler.toml указывает на сайт',
    readFileSync(resolve('wrangler.toml'), 'utf8').includes(
      'ALLOWED_ORIGIN = "https://pickmebait.github.io"',
    ),
  )

  await build({
    entryPoints: [resolve('shared/piskamer.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    outfile: выход,
    logLevel: 'silent',
  })
  const пк = await import(pathToFileURL(выход).href)

  /* ------------------------------------------------------------ реакции */

  const веса = Object.fromEntries(пк.PISKAMER_REACTIONS.map((r) => [r.key, r.weight]))
  равно('вес реакций', веса, {
    camshot: 3,
    dick: 2,
    burp: -1,
    cringe: -2,
    clown: -2,
    snooze: -3,
  })
  правда('в словаре реакций нет эмодзи', пк.PISKAMER_REACTIONS.every((r) => !('emoji' in r)))
  равно(
    'хайп считается по весам',
    пк.reactionScore({ camshot: 2, dick: 1, burp: 3, cringe: 1, clown: 0, snooze: 2 }),
    6 + 2 - 3 - 2 - 6,
  )
  равно('всего реакций', пк.reactionTotal({ camshot: 2, dick: 1, burp: 3, cringe: 0, clown: 4, snooze: 0 }), 10)
  равно('мусор в счётчиках чистится', пк.normalizeReactionCounts({ camshot: '4', dick: -2, snooze: 2.9, junk: 10 }), {
    camshot: 4,
    dick: 0,
    burp: 0,
    cringe: 0,
    clown: 0,
    snooze: 2,
  })
  правда('камшот — известная реакция', пк.isPiskamerReaction('camshot'))
  правда('неизвестная реакция отклоняется', !пк.isPiskamerReaction('смерть'))

  /* --------------------------------------------------------- публичность */

  const ролик = (id, yt, extra = {}) => ({
    id,
    youtubeId: yt,
    title: 'Ролик ' + id,
    addedAt: '2026-12-20T10:00:00.000Z',
    public: true,
    ...extra,
  })

  const база = {
    media: {
      videos: [
        ролик('v1', 'AAAAAAAA111', {
          title: '  Первый   ролик  ',
          description: 'Описание',
          tags: ['daily', 'fun', 'epic', 'siege', 'guides'],
          duration: 600,
          authorName: 'Автор',
        }),
        ролик('v1', 'AAAAAAAA111', { title: 'Дубликат того же id' }),
        ролик('v2', 'BBBBBBBB222', { public: false }),
        ролик('v3', 'плохой-id'),
        ролик('v4', 'CCCCCCCC333', { public: 'true' }),
        ролик('v5', 'DDDDDDDD444', { title: '   ' }),
        ролик('v6', 'EEEEEEEE555', { duration: 999_999 }),
      ],
    },
  }
  const публичные = пк.extractPublicVideos('p1', 'Поросята', база)
  равно('в ленту попали только публичные валидные ролики', публичные.map((v) => v.id), ['p1:v1', 'p1:v6'])
  равно('у ролика глобальный id и имя пати', { id: публичные[0].id, partyId: публичные[0].partyId, partyName: публичные[0].partyName }, {
    id: 'p1:v1',
    partyId: 'p1',
    partyName: 'Поросята',
  })
  равно('название причёсано, теги обрезаны до трёх', {
    title: публичные[0].title,
    tags: публичные[0].tags,
    duration: публичные[0].duration,
  }, { title: 'Первый ролик', tags: ['daily', 'fun', 'epic'], duration: 600 })
  правда('слишком длинная длительность отброшена', публичные[1].duration === undefined)
  равно('чужой id пати не проходит', пк.extractPublicVideos('../хакер', 'Злые', база), [])
  равно('пустая база не ломает ленту', пк.extractPublicVideos('p1', 'Пати', null), [])
  равно('чужой public не считается публичным', пк.extractPublicVideos('p1', 'Пати', {
    media: { videos: [{ ...ролик('x', 'AAAAAAAA111'), public: 1 }] },
  }), [])
  равно('уникальные ролики не дублируются', пк.uniquePiskamerVideos([...публичные, ...публичные]).length, 2)

  /* ------------------------------------------------- расписание по Москве */

  const в = (iso) => new Date(iso)
  равно('14:59 МСК — клуб закрыт', пк.piskamerPhase(в('2026-12-28T11:59:00Z')), 'closed')
  равно('15:00 МСК — подготовка и заявки', пк.piskamerPhase(в('2026-12-28T12:00:00Z')), 'prep')
  равно('17:59 МСК — ещё подготовка', пк.piskamerPhase(в('2026-12-28T14:59:00Z')), 'prep')
  равно('18:00 МСК — старт батла', пк.piskamerPhase(в('2026-12-28T15:00:00Z')), 'battle')
  равно('22:59 МСК — ещё батл', пк.piskamerPhase(в('2026-12-28T19:59:00Z')), 'battle')
  равно('23:00 МСК — результаты', пк.piskamerPhase(в('2026-12-28T20:00:00Z')), 'results')
  равно('02:30 МСК — ещё результаты', пк.piskamerPhase(в('2026-12-28T23:30:00Z')), 'results')
  равно('03:59 МСК — ещё результаты', пк.piskamerPhase(в('2026-12-29T00:59:00Z')), 'results')
  равно('04:00 МСК — клуб закрыт', пк.piskamerPhase(в('2026-12-29T01:00:00Z')), 'closed')

  равно('вечером игровой день — сегодняшняя дата МСК', пк.piskamerBattleId(в('2026-12-28T19:00:00Z')), '2026-12-28')
  равно('после полуночи МСК ещё вчерашний батл', пк.piskamerBattleId(в('2026-12-28T21:30:00Z')), '2026-12-28')
  равно('в 04:00 МСК начинается новый игровой день', пк.piskamerBattleId(в('2026-12-29T01:00:00Z')), '2026-12-29')

  равно(
    'расписание закрытой фазы',
    (({ phase, battleId, phaseStartsAt, phaseEndsAt, prepStartsAt, battleStartsAt, resultsStartsAt, dayEndsAt }) => ({
      phase, battleId, phaseStartsAt, phaseEndsAt, prepStartsAt, battleStartsAt, resultsStartsAt, dayEndsAt,
    }))(пк.piskamerSchedule(в('2026-12-28T10:20:30Z'))),
    {
      phase: 'closed',
      battleId: '2026-12-28',
      phaseStartsAt: '2026-12-28T01:00:00.000Z',
      phaseEndsAt: '2026-12-28T12:00:00.000Z',
      prepStartsAt: '2026-12-28T12:00:00.000Z',
      battleStartsAt: '2026-12-28T15:00:00.000Z',
      resultsStartsAt: '2026-12-28T20:00:00.000Z',
      dayEndsAt: '2026-12-29T01:00:00.000Z',
    },
  )
  равно(
    'расписание подготовки: 15:00–18:00 МСК',
    (({ phase, phaseStartsAt, phaseEndsAt }) => ({ phase, phaseStartsAt, phaseEndsAt }))(
      пк.piskamerSchedule(в('2026-12-28T13:00:00Z')),
    ),
    { phase: 'prep', phaseStartsAt: '2026-12-28T12:00:00.000Z', phaseEndsAt: '2026-12-28T15:00:00.000Z' },
  )
  равно(
    'расписание батла: 18:00–23:00 МСК',
    (({ phase, phaseStartsAt, phaseEndsAt, resultsStartsAt }) => ({ phase, phaseStartsAt, phaseEndsAt, resultsStartsAt }))(
      пк.piskamerSchedule(в('2026-12-28T16:00:00Z')),
    ),
    {
      phase: 'battle',
      phaseStartsAt: '2026-12-28T15:00:00.000Z',
      phaseEndsAt: '2026-12-28T20:00:00.000Z',
      resultsStartsAt: '2026-12-28T20:00:00.000Z',
    },
  )
  равно(
    'в 02:00 МСК ещё идут результаты вчерашнего вечера до 04:00',
    (({ phase, battleId, phaseStartsAt, phaseEndsAt }) => ({ phase, battleId, phaseStartsAt, phaseEndsAt }))(
      пк.piskamerSchedule(в('2026-12-28T23:00:00Z')),
    ),
    {
      phase: 'results',
      battleId: '2026-12-28',
      phaseStartsAt: '2026-12-28T20:00:00.000Z',
      phaseEndsAt: '2026-12-29T01:00:00.000Z',
    },
  )
  равно('в фазу батла голос не заблокирован', пк.piskamerVoteBlockedMessage('battle'), '')
  правда('в подготовке голос заблокирован с объяснением', пк.piskamerVoteBlockedMessage('prep').includes('18:00'))
  правда('в результатах голос заблокирован с объяснением', пк.piskamerVoteBlockedMessage('results').includes('23:00'))
  правда('в закрытом клубе голос заблокирован с объяснением', пк.piskamerVoteBlockedMessage('closed').includes('15:00'))

  /* --------------------------------------------------------- форматы шеста */

  const клип = (partyId, localId, n, extra = {}) => ({
    id: `${partyId}:${localId}`,
    youtubeId: `YT${String(n).padStart(9, '0')}`,
    title: `${partyId}-${localId}`,
    tags: [],
    authorName: partyId,
    addedAt: '2026-12-27T00:00:00.000Z',
    partyId,
    partyName: 'Пати ' + partyId,
    ...extra,
  })
  const батл = '2026-12-28'
  const отбор = { now: new Date('2026-12-28T10:00:00Z') }
  const патиПоДва = [клип('p1', 'a', 1), клип('p1', 'b', 2), клип('p2', 'a', 3), клип('p2', 'b', 4)]

  const дваНаДва = пк.pickPiskamerLineup(патиПоДва, батл, отбор)
  равно('две пати по два ролика — формат 2 на 2', [дваНаДва.format, дваНаДва.videos.length, дваНаДва.partyIds.length], ['two-on-two', 4, 2])
  равно(
    'в 2 на 2 каждого ролика по два от каждой пати',
    [дваНаДва.videos.filter((v) => v.partyId === 'p1').length, дваНаДва.videos.filter((v) => v.partyId === 'p2').length],
    [2, 2],
  )
  правда(
    'в 2 на 2 пати чередуются на шесте',
    дваНаДва.videos[0].partyId === дваНаДва.videos[2].partyId &&
      дваНаДва.videos[1].partyId === дваНаДва.videos[3].partyId &&
      дваНаДва.videos[0].partyId !== дваНаДва.videos[1].partyId,
  )
  равно('метка формата 2 на 2', пк.piskamerBattleFormatLabel('two-on-two'), '2 на 2')

  const одинНаОдин = пк.pickPiskamerLineup([клип('p1', 'a', 1), клип('p2', 'a', 2)], батл, отбор)
  равно('две пати по одному ролику — 1 на 1', [одинНаОдин.format, одинНаОдин.videos.length], ['one-on-one', 2])
  равно('в 1 на 1 ролики от разных пати', new Set(одинНаОдин.videos.map((v) => v.partyId)).size, 2)
  равно('метка формата 1 на 1', пк.piskamerBattleFormatLabel('one-on-one'), '1 на 1')

  const одномуМало = пк.pickPiskamerLineup([клип('p1', 'a', 1), клип('p1', 'b', 2), клип('p2', 'a', 3)], батл, отбор)
  равно('для 2 на 2 второму ролику пати нужно два ролика — иначе 1 на 1', [одномуМало.format, одномуМало.videos.length], ['one-on-one', 2])

  const триПати = пк.pickPiskamerLineup([клип('p1', 'a', 1), клип('p1', 'b', 2), клип('p2', 'a', 3), клип('p3', 'a', 4)], батл, отбор)
  равно('три пати — по одному ролику от каждой', [триПати.format, триПати.videos.length, new Set(триПати.videos.map((v) => v.partyId)).size], ['three-way', 3, 3])
  равно('метка формата 3 пати', пк.piskamerBattleFormatLabel('three-way'), '3 пати')

  const четыриПати = пк.pickPiskamerLineup([клип('p1', 'a', 1), клип('p2', 'a', 2), клип('p3', 'a', 3), клип('p4', 'a', 4)], батл, отбор)
  равно('четыре пати — максимум четыре ролика', [четыриПати.format, четыриПати.videos.length, new Set(четыриПати.videos.map((v) => v.partyId)).size], ['four-way', 4, 4])
  равно('метка формата 4 пати', пк.piskamerBattleFormatLabel('four-way'), '4 пати')

  const пятьПати = [...четыриПати.videos, клип('p5', 'a', 5)]
  const отборЧетырёх = пк.pickPiskamerLineup(пятьПати, батл, отбор)
  равно('из пяти пати на шест выходят четыре', [отборЧетырёх.format, отборЧетырёх.videos.length], ['four-way', 4])
  равно(
    'отбор детерминирован и не зависит от порядка входа',
    пк.pickPiskamerLineup([...пятьПати].reverse(), батл, отбор).videos.map((v) => v.id),
    отборЧетырёх.videos.map((v) => v.id),
  )
  const разные = new Set()
  for (let день = 1; день <= 20; день++) {
    const id = '2027-01-' + String(день).padStart(2, '0')
    разные.add(пк.pickPiskamerLineup(патиПоДва, id, отбор).videos.map((v) => v.id).join(','))
  }
  правда('состав шеста меняется от даты', разные.size > 1)

  равно('одной пати для раунда мало — пропуск', пк.pickPiskamerLineup([клип('p1', 'a', 1), клип('p1', 'b', 2)], батл, отбор), null)
  равно('пустой список роликов — пропуск', пк.pickPiskamerLineup([], батл, отбор), null)
  равно('pickPiskamerContenders согласен с форматом', пк.pickPiskamerContenders(патиПоДва, батл, отбор).map((v) => v.id), дваНаДва.videos.map((v) => v.id))

  /* -------------------------------------------- заявки: 3 дня и без повторов */

  const возраст = (addedAt, nowIso) => ({
    id: 'p1:x',
    addedAt,
  })
  правда('ролик двух дней от роду — заявка', пк.isPiskamerVideoEligible(возраст('2026-12-26T10:00:00Z', ''), батл, { now: в('2026-12-28T10:00:00Z') }))
  правда('ролик ровно трёх дней — ещё заявка', пк.isPiskamerVideoEligible(возраст('2026-12-25T10:00:00Z', ''), батл, { now: в('2026-12-28T10:00:00Z') }))
  правда('ролик старше трёх дней — не заявка', !пк.isPiskamerVideoEligible(возраст('2026-12-25T09:59:59Z', ''), батл, { now: в('2026-12-28T10:00:00Z') }))
  правда('ролик из прошлого батла — не заявка', !пк.isPiskamerVideoEligible(возраст('2026-12-27T10:00:00Z', ''), батл, { now: в('2026-12-28T10:00:00Z'), participated: { 'p1:x': '2026-12-27' } }))
  правда('ролик из сегодняшнего состава остаётся в игре', пк.isPiskamerVideoEligible(возраст('2026-12-20T10:00:00Z', ''), батл, { now: в('2026-12-28T10:00:00Z'), participated: { 'p1:x': '2026-12-28' } }))

  равно(
    'старые ролики не попадают в состав',
    пк.pickPiskamerLineup([клип('p1', 'old', 1, { addedAt: '2026-12-20T00:00:00Z' }), клип('p2', 'old', 2, { addedAt: '2026-12-20T00:00:00Z' })], батл, отбор),
    null,
  )
  равно(
    'участвовавшие вчера ролики не попадают в состав',
    пк.pickPiskamerLineup(патиПоДва, батл, { ...отбор, participated: { 'p1:a': '2026-12-27', 'p1:b': '2026-12-27', 'p2:a': '2026-12-27', 'p2:b': '2026-12-27' } }),
    null,
  )
  const послеПрошлогоБатла = [
    клип('p1', 'a', 1, { addedAt: '2026-12-20T00:00:00Z' }),
    клип('p1', 'fresh', 2),
    клип('p2', 'a', 3, { addedAt: '2026-12-20T00:00:00Z' }),
    клип('p2', 'fresh', 4),
  ]
  const свежийСостав = пк.pickPiskamerLineup(послеПрошлогоБатла, батл, {
    ...отбор,
    participated: { 'p1:a': '2026-12-27', 'p2:a': '2026-12-27' },
  })
  равно(
    'после прошлого батла в заявках только свежие ролики',
    свежийСостав?.videos.map((v) => v.id).sort(),
    ['p1:fresh', 'p2:fresh'],
  )

  const состояниеУчастия = пк.emptyPiskamerVoteState()
  равно('первая отметка состава меняет состояние', пк.markPiskamerLineup(состояниеУчастия, батл, [{ id: 'p1:a' }, { id: 'p2:a' }]), true)
  равно('состав запомнен', состояниеУчастия.participated, { 'p1:a': батл, 'p2:a': батл })
  равно('повторная отметка ничего не меняет', пк.markPiskamerLineup(состояниеУчастия, батл, [{ id: 'p1:a' }]), false)
  пк.markPiskamerLineup(состояниеУчастия, '2026-12-29', [{ id: 'p1:a' }, { id: 'p3:a' }])
  равно('чужой день не перезаписывает отметку ролика', состояниеУчастия.participated, { 'p1:a': батл, 'p2:a': батл, 'p3:a': '2026-12-29' })

  /* ---------------------------------------------------------- голоса */

  const состояние = пк.emptyPiskamerVoteState()
  const голос1 = пк.applyPiskamerVote(состояние, {
    battleId: батл,
    videoId: 'p1:a',
    reaction: 'camshot',
    voterKey: 'voterA',
  })
  равно('первый голос засчитан', голос1.voted, true)
  равно('свой голос виден', голос1.myVotes, { 'p1:a': ['camshot'] })
  равно('счётчик батла и общий совпадают', [состояние.battles[батл].votes['p1:a'].camshot, состояние.totals['p1:a'].camshot], [1, 1])

  пк.applyPiskamerVote(состояние, { battleId: батл, videoId: 'p1:a', reaction: 'dick', voterKey: 'voterA' })
  пк.applyPiskamerVote(состояние, { battleId: батл, videoId: 'p1:a', reaction: 'camshot', voterKey: 'voterB' })
  равно('реакции разных зрителей складываются', состояние.totals['p1:a'], {
    camshot: 2,
    dick: 1,
    burp: 0,
    cringe: 0,
    clown: 0,
    snooze: 0,
  })

  const снял = пк.applyPiskamerVote(состояние, {
    battleId: батл,
    videoId: 'p1:a',
    reaction: 'camshot',
    voterKey: 'voterA',
  })
  равно('повторное нажатие снимает реакцию', [снял.voted, снял.myVotes], [false, { 'p1:a': ['dick'] }])
  равно('снятая реакция ушла из обоих счётчиков', [
    состояние.battles[батл].votes['p1:a'].camshot,
    состояние.totals['p1:a'].camshot,
  ], [1, 1])

  let упало = false
  try {
    пк.applyPiskamerVote(состояние, { battleId: батл, videoId: 'p1:a', reaction: 'смерть', voterKey: 'voterA' })
  } catch {
    упало = true
  }
  правда('неизвестная реакция не принимается', упало)
  упало = false
  try {
    пк.applyPiskamerVote(состояние, { battleId: батл, videoId: 'p1:a', reaction: 'camshot', voterKey: '' })
  } catch {
    упало = true
  }
  правда('пустой ключ зрителя не принимается', упало)

  /* ------------------------------------------ лимит реакций и адреса */

  const лимит = пк.emptyPiskamerVoteState()
  for (const reaction of ['camshot', 'dick', 'burp']) {
    пк.applyPiskamerVote(лимит, { battleId: батл, videoId: 'p1:a', reaction, voterKey: 'voterA' })
  }
  равно(
    'три реакции в один ролик — можно',
    Object.values(лимит.battles[батл].ballots.voterA).flat().length,
    3,
  )
  let лимитОшибка = null
  try {
    пк.applyPiskamerVote(лимит, { battleId: батл, videoId: 'p1:a', reaction: 'cringe', voterKey: 'voterA' })
  } catch (error) {
    лимитОшибка = error
  }
  равно(
    'четвёртая реакция упирается в лимит',
    [Boolean(лимитОшибка), лимитОшибка?.message],
    [true, пк.PISKAMER_REACTION_LIMIT_MESSAGE],
  )
  равно(
    'отклонённая реакция не портит счётчики',
    [
      Boolean(лимит.battles[батл].votes['p1:a'].cringe),
      Object.values(лимит.battles[батл].ballots.voterA).flat().length,
    ],
    [false, 3],
  )
  пк.applyPiskamerVote(лимит, { battleId: батл, videoId: 'p1:a', reaction: 'burp', voterKey: 'voterA' })
  пк.applyPiskamerVote(лимит, { battleId: батл, videoId: 'p2:a', reaction: 'camshot', voterKey: 'voterA' })
  равно('после снятия реакции лимит освобождается', лимит.battles[батл].ballots.voterA, {
    'p1:a': ['camshot', 'dick'],
    'p2:a': ['camshot'],
  })
  равно('подсчёт реакций зрителя', пк.countPiskamerReactions(лимит.battles[батл].ballots.voterA), 3)
  пк.applyPiskamerVote(лимит, { battleId: батл, videoId: 'p2:a', reaction: 'snooze', voterKey: 'voterB' })
  равно('лимит считается по каждому зрителю отдельно', лимит.battles[батл].ballots.voterB, {
    'p2:a': ['snooze'],
  })

  const поАдресу = пк.emptyPiskamerVoteState()
  const хешАдреса = пк.piskamerIpKey
  const ipA = await хешАдреса('secret-1', батл, '203.0.113.7')
  const ipA2 = await хешАдреса('secret-1', батл, '203.0.113.7')
  const ipB = await хешАдреса('secret-1', батл, '203.0.113.8')
  const ipДругойБатл = await хешАдреса('secret-1', '2026-12-29', '203.0.113.7')
  правда(
    'хеш адреса стабилен и не содержит IP',
    ipA === ipA2 && !ipA.includes('203.0.113.7') && /^[0-9a-f]{24}$/.test(ipA),
  )
  правда('разные адреса и батлы дают разные хеши', new Set([ipA, ipB, ipДругойБатл]).size === 3)
  for (const voterKey of ['voterA', 'voterB', 'voterC']) {
    пк.applyPiskamerVote(
      поАдресу,
      { battleId: батл, videoId: 'p1:a', reaction: 'camshot', voterKey },
      { ipKey: ipA },
    )
  }
  let адресОшибка = null
  try {
    пк.applyPiskamerVote(
      поАдресу,
      { battleId: батл, videoId: 'p1:a', reaction: 'camshot', voterKey: 'voterD' },
      { ipKey: ipA },
    )
  } catch (error) {
    адресОшибка = error
  }
  равно(
    'четвёртый зритель с того же адреса получает 429',
    [Boolean(адресОшибка), пк.piskamerErrorStatus(адресОшибка), адресОшибка?.message],
    [true, 429, пк.PISKAMER_IP_LIMIT_MESSAGE],
  )
  равно(
    'лишний зритель не попал в счётчики',
    [поАдресу.battles[батл].votes['p1:a'].camshot, Object.keys(поАдресу.battles[батл].ballots).sort()],
    [3, ['voterA', 'voterB', 'voterC']],
  )
  пк.applyPiskamerVote(
    поАдресу,
    { battleId: батл, videoId: 'p1:a', reaction: 'camshot', voterKey: 'voterA' },
    { ipKey: ipA },
  )
  равно('свой голос можно снять при заполненном адресе', поАдресу.battles[батл].votes['p1:a'].camshot, 2)
  пк.applyPiskamerVote(
    поАдресу,
    { battleId: батл, videoId: 'p1:a', reaction: 'camshot', voterKey: 'voterD' },
    { ipKey: ipB },
  )
  равно('с другого адреса голос проходит', поАдресу.battles[батл].votes['p1:a'].camshot, 3)

  /* ----------------------------------------------------------- лента */

  // По одному ролику от пати: четыре пати выходят на шест в формате 4 пати.
  const видео = [
    { id: 'p1:a', youtubeId: 'AAAAAAAA111', title: 'A1', tags: [], authorName: 'A', addedAt: '2026-12-26T10:00:00.000Z', partyId: 'p1', partyName: 'Пати 1' },
    { id: 'p2:a', youtubeId: 'BBBBBBBB222', title: 'B1', tags: [], authorName: 'B', addedAt: '2026-12-27T09:00:00.000Z', partyId: 'p2', partyName: 'Пати 2' },
    { id: 'p3:a', youtubeId: 'CCCCCCCC333', title: 'C1', tags: [], authorName: 'C', addedAt: '2026-12-27T18:00:00.000Z', partyId: 'p3', partyName: 'Пати 3' },
    { id: 'p4:a', youtubeId: 'DDDDDDDD444', title: 'D1', tags: [], authorName: 'D', addedAt: '2026-12-28T08:00:00.000Z', partyId: 'p4', partyName: 'Пати 4' },
  ]
  const времяБатла = в('2026-12-28T16:00:00Z') // 19:00 МСК
  const времяПодготовки = в('2026-12-28T13:00:00Z') // 16:00 МСК
  const времяРезультатов = в('2026-12-28T20:30:00Z') // 23:30 МСК

  const лента = пк.buildPiskamerFeed({ videos: видео, state: состояние, now: времяБатла, voterKey: 'voterA' })
  равно('фаза ленты — батл', лента.phase, 'battle')
  равно('расписание в ленте указывает на батл дня', [лента.schedule.battleId, лента.schedule.phase], [батл, 'battle'])
  равно('в ленте все публичные ролики', лента.hall.length, видео.length)
  равно('число пати в ленте', лента.partyCount, 4)
  равно('число публичных роликов', лента.publicCount, видео.length)
  равно('батл собрался в формате 4 пати', [лента.battle.skipped, лента.battle.format, лента.battle.contenders.length], [false, 'four-way', 4])
  равно('батл ссылается на дату', лента.battle.id, батл)
  равно('батл стартует в 18:00 МСК', лента.battle.startsAt, '2026-12-28T15:00:00.000Z')
  равно('батл заканчивается в 23:00 МСК', лента.battle.endsAt, '2026-12-28T20:00:00.000Z')
  равно('показ результатов идёт до 04:00 МСК', лента.battle.resultsUntil, '2026-12-29T01:00:00.000Z')
  равно('лидер — ролик с хайпом', лента.battle.leaderId, 'p1:a')
  равно('в батле победитель ещё не объявлен', [лента.battle.winnerPartyId, лента.battle.loserPartyIds], [null, []])
  равно('мой голос в ленте', лента.myVotes, { 'p1:a': ['dick'] })
  равно('доска почёта начинается с лидера', лента.hall[0].id, 'p1:a')
  равно('у лидера доски хайп 5 (камшот + член)', лента.hall[0].allTimeScore, 5)
  равно(
    'претенденты отсортированы по очкам',
    лента.battle.contenders.map((c) => c.score),
    [...лента.battle.contenders].map((c) => c.score).sort((a, b) => b - a),
  )

  const подготовка = пк.buildPiskamerFeed({ videos: видео, state: состояние, now: времяПодготовки, voterKey: 'voterA' })
  равно('в подготовке фаза prep', [подготовка.phase, подготовка.schedule.phase], ['prep', 'prep'])
  равно('в подготовке голоса батла ещё не видны', [подготовка.battle.totalVotes, подготовка.battle.leaderId, подготовка.myVotes], [0, null, {}])
  равно('в подготовке состав уже известен', [подготовка.battle.skipped, подготовка.battle.contenders.length], [false, 4])
  равно('в подготовке нет победителей и проигравших', [подготовка.battle.winnerPartyId, подготовка.battle.loserPartyIds], [null, []])

  const результаты = пк.buildPiskamerFeed({ videos: видео, state: состояние, now: времяРезультатов, voterKey: 'voterA' })
  равно('в результатах фаза results', результаты.phase, 'results')
  равно('победившая пати — пати лидера', результаты.battle.winnerPartyId, 'p1')
  равно('проигравшие пати — все остальные', [...результаты.battle.loserPartyIds].sort(), ['p2', 'p3', 'p4'])
  равно('итоги голосования сохраняются в результатах', результаты.battle.leaderId, 'p1:a')

  const безГолосов = пк.buildPiskamerFeed({
    videos: видео,
    state: пк.emptyPiskamerVoteState(),
    now: времяБатла,
  })
  равно('без голосов лидера нет', безГолосов.battle.leaderId, null)
  const результатыБезГолосов = пк.buildPiskamerFeed({
    videos: видео,
    state: пк.emptyPiskamerVoteState(),
    now: времяРезультатов,
  })
  равно('без голосов победителя нет — все в блевоте', [результатыБезГолосов.battle.winnerPartyId, результатыБезГолосов.battle.loserPartyIds.length], [null, 4])

  const однойПати = пк.buildPiskamerFeed({
    videos: видео.slice(0, 1),
    state: пк.emptyPiskamerVoteState(),
    now: времяБатла,
  })
  равно('с роликами одной пати раунд пропускается', [однойПати.battle.skipped, однойПати.battle.format, однойПати.battle.contenders.length], [true, null, 0])
  правда('у пропущенного раунда есть причина', typeof однойПати.battle.skipReason === 'string' && однойПати.battle.skipReason.length > 10)
  равно('стыдная доска при пропуске всё равно показывает ролик', однойПати.hall.length, 1)

  const пустая = пк.buildPiskamerFeed({ videos: [], state: пк.emptyPiskamerVoteState(), now: времяБатла })
  равно('пустая лента не падает', [пустая.hall.length, пустая.battle.skipped, пустая.battle.skipReason], [0, true, 'Нет ни одного публичного ролика.'])

  /* ------------------------------- отрицательный хайп у всех */

  const минусСостояние = пк.emptyPiskamerVoteState()
  пк.applyPiskamerVote(минусСостояние, { battleId: батл, videoId: 'p1:a', reaction: 'burp', voterKey: 'voterA' })
  пк.applyPiskamerVote(минусСостояние, { battleId: батл, videoId: 'p2:a', reaction: 'snooze', voterKey: 'voterB' })
  пк.applyPiskamerVote(минусСостояние, { battleId: батл, videoId: 'p3:a', reaction: 'snooze', voterKey: 'voterC' })
  пк.applyPiskamerVote(минусСостояние, { battleId: батл, videoId: 'p4:a', reaction: 'burp', voterKey: 'voterD' })
  const минусРезультаты = пк.buildPiskamerFeed({ videos: видео, state: минусСостояние, now: времяРезультатов })
  правда('у всех участников минус', минусРезультаты.battle.contenders.every((c) => c.score < 0))
  равно(
    'если у всех отрицательный хайп — победителя нет, все в блевоте',
    [минусРезультаты.battle.totalVotes > 0, Boolean(минусРезультаты.battle.leaderId), минусРезультаты.battle.winnerPartyId, минусРезультаты.battle.loserPartyIds.length],
    [true, true, null, 4],
  )
  const нольСостояние = пк.emptyPiskamerVoteState()
  пк.applyPiskamerVote(нольСостояние, { battleId: батл, videoId: 'p1:a', reaction: 'camshot', voterKey: 'voterA' })
  пк.applyPiskamerVote(нольСостояние, { battleId: батл, videoId: 'p1:a', reaction: 'snooze', voterKey: 'voterA' })
  const нольРезультаты = пк.buildPiskamerFeed({ videos: видео, state: нольСостояние, now: времяРезультатов })
  равно(
    'нулевой хайп — тоже без победителя',
    [нольРезультаты.battle.totalVotes, нольРезультаты.battle.leaderId, нольРезультаты.battle.winnerPartyId],
    [2, 'p1:a', null],
  )

  /* ------------------------- старые и уже участвовавшие ролики */

  const всеСтарые = видео.map((v) => ({ ...v, addedAt: '2026-12-20T00:00:00.000Z' }))
  const старыеРолики = пк.buildPiskamerFeed({ videos: всеСтарые, state: пк.emptyPiskamerVoteState(), now: времяБатла })
  равно(
    'ролики старше трёх дней пропускают раунд',
    [старыеРолики.battle.skipped, старыеРолики.battle.contenders.length, старыеРолики.battle.skipReason],
    [true, 0, 'Заявок нет: все публичные ролики уже участвовали в батлах или старше трёх дней.'],
  )
  равно(
    'старые ролики не попадают в заявки, но остаются на стене',
    [старыеРолики.hall.length, старыеРолики.hall.every((v) => !v.eligible && v.battleStatus === null)],
    [4, true],
  )

  const участвовавшие = пк.emptyPiskamerVoteState()
  пк.markPiskamerLineup(участвовавшие, '2026-12-27', [{ id: 'p1:a' }, { id: 'p2:a' }, { id: 'p3:a' }, { id: 'p4:a' }])
  const послеВчера = пк.buildPiskamerFeed({ videos: видео, state: участвовавшие, now: времяБатла })
  равно('после прошлого батла раунд пропускается', [послеВчера.battle.skipped, послеВчера.battle.contenders.length], [true, 0])
  равно(
    'прошедшие батл ролики помечены и не идут в заявки',
    послеВчера.hall.map((v) => [v.battleStatus, v.battleId, v.eligible]),
    [
      ['passed', '2026-12-27', false],
      ['passed', '2026-12-27', false],
      ['passed', '2026-12-27', false],
      ['passed', '2026-12-27', false],
    ],
  )
  равно('карта участия есть в ленте', послеВчера.participated, { 'p1:a': '2026-12-27', 'p2:a': '2026-12-27', 'p3:a': '2026-12-27', 'p4:a': '2026-12-27' })

  // День 28-го: в батл вышли три пати (3-way), их отметили. На следующий день
  // в заявках остаются только свежие ролики, а вчерашние — «прошли батл».
  const сменаДняВидео = [
    клип('p1', 'a', 1, { addedAt: '2026-12-27T06:00:00Z' }),
    клип('p1', 'b', 2, { addedAt: '2026-12-27T07:00:00Z' }),
    клип('p2', 'a', 3, { addedAt: '2026-12-27T08:00:00Z' }),
    клип('p2', 'b', 4, { addedAt: '2026-12-27T09:00:00Z' }),
    клип('p3', 'a', 5, { addedAt: '2026-12-27T10:00:00Z' }),
  ]
  const день28 = пк.buildPiskamerFeed({ videos: сменаДняВидео, state: пк.emptyPiskamerVoteState(), now: в('2026-12-28T16:00:00Z') })
  равно('28-го на шесте три пати', [день28.battle.format, день28.battle.contenders.length], ['three-way', 3])
  равно('ролики 28-го помечены как текущие в батле', день28.hall.filter((v) => v.battleStatus === 'current').length, 3)
  const состояние28 = пк.emptyPiskamerVoteState()
  равно('состав 28-го запоминается', пк.markPiskamerLineup(состояние28, '2026-12-28', день28.battle.contenders), true)
  const день29 = пк.buildPiskamerFeed({ videos: сменаДняВидео, state: состояние28, now: в('2026-12-29T13:00:00Z') })
  const вчерашние = день28.battle.contenders.map((v) => v.id)
  равно('29-го вчерашние ролики не выходят снова', день29.battle.contenders.some((v) => вчерашние.includes(v.id)), false)
  равно('29-го формат 1 на 1 из оставшихся пати', [день29.battle.format, день29.battle.contenders.length], ['one-on-one', 2])
  равно(
    'вчерашние ролики помечены как прошедшие батл',
    день29.hall.filter((v) => вчерашние.includes(v.id)).every((v) => v.battleStatus === 'passed' && v.eligible === false),
    true,
  )
  равно(
    'новые участники 29-го помечены как текущие',
    день29.hall.filter((v) => день29.battle.contenders.some((c) => c.id === v.id)).every((v) => v.battleStatus === 'current'),
    true,
  )

  const дваНаДваСостояние = пк.emptyPiskamerVoteState()
  пк.applyPiskamerVote(дваНаДваСостояние, {
    battleId: батл,
    videoId: дваНаДва.videos.find((v) => v.partyId === 'p1').id,
    reaction: 'camshot',
    voterKey: 'voterA',
  })
  const лентаДваНаДва = пк.buildPiskamerFeed({
    videos: патиПоДва,
    state: дваНаДваСостояние,
    now: времяРезультатов,
  })
  равно('2 на 2 попадает в ленту', [лентаДваНаДва.battle.format, лентаДваНаДва.battle.contenders.length], ['two-on-two', 4])
  равно(
    'в 2 на 2 победившая пати забирает оба своих ролика',
    [
      лентаДваНаДва.battle.winnerPartyId,
      лентаДваНаДва.battle.contenders.filter((c) => c.partyId === лентаДваНаДва.battle.winnerPartyId).length,
      лентаДваНаДва.battle.loserPartyIds,
    ],
    ['p1', 2, ['p2']],
  )

  /* --------------------------------------------------- чистка и защита */

  const грязный = пк.normalizePiskamerVoteState({
    totals: { ' p1:a ': { camshot: '3', dick: -5, junk: 99 }, empty: { camshot: 0 } },
    participated: { ' p1:a ': '2026-12-28', 'p2:a': '', bad: 5, 'p3:a': '2026-12-27' },
    battles: {
      b1: {
        votes: { 'p1:a': { camshot: 2 } },
        ballots: { voterA: { 'p1:a': ['camshot', 'camshot', 'nope'] } },
      },
      bad: 5,
    },
  })
  равно('файл голосов чистится от мусора', грязный, {
    version: 1,
    totals: { 'p1:a': { camshot: 3, dick: 0, burp: 0, cringe: 0, clown: 0, snooze: 0 } },
    battles: {
      b1: {
        votes: { 'p1:a': { camshot: 2, dick: 0, burp: 0, cringe: 0, clown: 0, snooze: 0 } },
        ballots: { voterA: { 'p1:a': ['camshot'] } },
      },
    },
    participated: { 'p1:a': '2026-12-28', 'p3:a': '2026-12-27' },
  })
  равно('битый файл голосов заменяется пустым', пк.normalizePiskamerVoteState('нет'), пк.emptyPiskamerVoteState())

  const старые = пк.emptyPiskamerVoteState()
  for (const день of ['2026-12-26', '2026-12-27', '2026-12-28']) {
    пк.applyPiskamerVote(старые, {
      battleId: день,
      videoId: 'p1:a',
      reaction: 'burp',
      voterKey: 'voterA',
    })
  }
  равно('старые батлы чистятся, текущий остаётся', Object.keys(старые.battles).sort(), ['2026-12-27', '2026-12-28'])

  правда('нормальный id зрителя принимается', пк.isValidPiskamerVoter('v12345678'))
  правда('короткий id отклоняется', !пк.isValidPiskamerVoter('v1'))
  правда('id с пробелом отклоняется', !пк.isValidPiskamerVoter('v 12345678'))
  const ключA = await пк.piskamerVoterKey('v12345678')
  const ключB = await пк.piskamerVoterKey('v87654321')
  правда('ключ зрителя — 24 hex-символа', /^[0-9a-f]{24}$/.test(ключA))
  правда('ключ зрителя стабилен', (await пк.piskamerVoterKey('v12345678')) === ключA)
  правда('разные зрители — разные ключи', ключA !== ключB)
  правда('в ключе нет исходного id', !ключA.includes('v12345678'))

  /* ------------------------------------- подписанный токен и частота */

  const секрет = 'test-secret-1'
  const сейчас = new Date('2026-12-28T16:00:00Z')
  const токен = await пк.issuePiskamerVoterToken(секрет, сейчас)
  правда(
    'токен зрителя в ожидаемом формате',
    /^v1\.[0-9a-f]{24}\.\d{9,12}\.[0-9a-f]{32}$/.test(токен.token) &&
      /^[0-9a-f]{24}$/.test(токен.id) &&
      Date.parse(токен.expiresAt) === сейчас.getTime() + пк.PISKAMER_VOTER_TOKEN_TTL_SEC * 1000,
  )
  const проверен = await пк.verifyPiskamerVoterToken(токен.token, секрет, сейчас)
  равно('выданный токен проходит проверку', [проверен?.id, проверен?.expiresAt], [токен.id, токен.expiresAt])
  const битый = токен.token.slice(0, -1) + (токен.token.endsWith('0') ? '1' : '0')
  правда('подделанная подпись не проходит', (await пк.verifyPiskamerVoterToken(битый, секрет, сейчас)) === null)
  правда('чужой секрет не принимает токен', (await пк.verifyPiskamerVoterToken(токен.token, 'другой-секрет', сейчас)) === null)
  правда(
    'истёкший токен не проходит',
    (await пк.verifyPiskamerVoterToken(
      токен.token,
      секрет,
      new Date(сейчас.getTime() + (пк.PISKAMER_VOTER_TOKEN_TTL_SEC + 60) * 1000),
    )) === null,
  )
  const токен2 = await пк.issuePiskamerVoterToken(секрет, сейчас)
  правда('новый токен — новый id', токен2.id !== токен.id)
  правда(
    'старый id и мусор вместо токена не проходят',
    (await пк.verifyPiskamerVoterToken('v12345678', секрет, сейчас)) === null &&
      (await пк.verifyPiskamerVoterToken(undefined, секрет, сейчас)) === null,
  )

  const окна = new Map()
  const t0 = 1_700_000_000_000
  правда(
    'частота: первые два запроса проходят',
    пк.hitPiskamerRateLimit(окна, 'ip1', t0, 2, 60_000) &&
      пк.hitPiskamerRateLimit(окна, 'ip1', t0 + 1000, 2, 60_000),
  )
  правда('частота: третий в окне отклоняется', !пк.hitPiskamerRateLimit(окна, 'ip1', t0 + 2000, 2, 60_000))
  правда('частота: другой адрес не задет', пк.hitPiskamerRateLimit(окна, 'ip2', t0 + 2000, 2, 60_000))
  правда('частота: окно прошло — снова можно', пк.hitPiskamerRateLimit(окна, 'ip1', t0 + 61_000, 2, 60_000))
  равно(
    'лимиты по умолчанию: 3 реакции, 3 зрителя с адреса, 20 запросов в минуту',
    [
      пк.PISKAMER_MAX_REACTIONS_PER_VOTER,
      пк.PISKAMER_MAX_VOTERS_PER_IP,
      пк.PISKAMER_RATE_LIMIT,
      пк.PISKAMER_RATE_WINDOW_MS,
    ],
    [3, 3, 20, 60_000],
  )

  const сКартой = пк.normalizePiskamerVoteState({
    battles: {
      [батл]: {
        votes: {},
        ballots: {},
        voters: { voterA: ' addr1 ', voterB: '', 'плохой ключ': 5 },
      },
    },
  })
  равно('карта адресов голосующих чистится', сКартой.battles[батл]?.voters, { voterA: 'addr1' })
  равно('карта адресов при нормализации не падает', пк.normalizePiskamerVoteState({ battles: { b: { voters: 'нет' } } }), {
    version: 1,
    totals: {},
    battles: {},
    participated: {},
  })

  const лентаСТокеном = пк.buildPiskamerFeed({
    videos: видео,
    state: пк.emptyPiskamerVoteState(),
    now: времяБатла,
    voterKey: 'voterA',
    voterToken: токен.token,
  })
  равно('лента подтверждает токен зрителя', лентаСТокеном.voterToken, токен.token)
  равно('без токена поле не появляется', 'voterToken' in безГолосов, false)
} finally {
  rmSync(папка, { recursive: true, force: true })
}

if (ошибки.length) {
  console.error(`ПРОВАЛЕНО ${ошибки.length} из ${пройдено}:`)
  for (const ошибка of ошибки) console.error('  ✗ ' + ошибка)
  process.exit(1)
}
console.log(`ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (${пройдено})`)
