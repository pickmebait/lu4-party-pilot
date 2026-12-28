/**
 * Демо-наполнение публичной страницы «Писькамер».
 *
 * В настоящем репозитории публичных роликов пока нет: все видео лежат в
 * медиатеках с отметкой «не публичный». Чтобы на локальном демо-сервере
 * было что показать, здесь лежат три вымышленные пати и шесть роликов с
 * настоящими YouTube-id из базы (ссылки откроются), но с демо-подписями.
 *
 * Файлы настоящих пати не трогаются: демо-API подмешивает эти ролики
 * только у себя, а голоса пишет в data/parties/demo-piskamer.json
 * (папка data/parties в .gitignore).
 */

const HOUR = 3_600_000

/** Стартовые счётчики: battle — голоса текущего батла, totals — за всё время. */
export const DEMO_PISKAMER_SEED = {
  'demo-pigs:demo-pigs-v1': {
    battle: { camshot: 41, dick: 23, burp: 5, cringe: 3, clown: 2, snooze: 1 },
    totals: { camshot: 58, dick: 31, burp: 8, cringe: 5, clown: 4, snooze: 2 },
  },
  'demo-pigs:demo-pigs-v2': {
    battle: { camshot: 22, dick: 14, burp: 9, cringe: 6, clown: 5, snooze: 4 },
    totals: { camshot: 34, dick: 19, burp: 13, cringe: 9, clown: 7, snooze: 6 },
  },
  'demo-kabany:demo-kabany-v1': {
    battle: { camshot: 27, dick: 19, burp: 4, cringe: 5, clown: 3, snooze: 2 },
    totals: { camshot: 45, dick: 28, burp: 7, cringe: 8, clown: 6, snooze: 4 },
  },
  'demo-kabany:demo-kabany-v2': {
    battle: { camshot: 35, dick: 16, burp: 8, cringe: 7, clown: 9, snooze: 5 },
    totals: { camshot: 61, dick: 29, burp: 12, cringe: 11, clown: 14, snooze: 8 },
  },
  'demo-piona:demo-piona-v1': {
    battle: { camshot: 18, dick: 11, burp: 12, cringe: 10, clown: 7, snooze: 6 },
    totals: { camshot: 24, dick: 15, burp: 17, cringe: 14, clown: 10, snooze: 9 },
  },
  'demo-piona:demo-piona-v2': {
    battle: { camshot: 14, dick: 9, burp: 13, cringe: 12, clown: 11, snooze: 8 },
    totals: { camshot: 17, dick: 11, burp: 19, cringe: 18, clown: 16, snooze: 13 },
  },
}

const MOCK = [
  {
    partyId: 'demo-pigs',
    partyName: 'Поросята',
    localId: 'demo-pigs-v1',
    youtubeId: 'XzrrjTZIjy8',
    title: 'Как мы забрали спот, а потом Изю',
    description:
      'Дейли в ЛОА: пришли, нагнули, объяснили в чате, что так и было задумано.',
    tags: ['daily', 'fun'],
    authorName: 'PickMeBait',
    duration: 742,
    hoursAgo: 3,
  },
  {
    partyId: 'demo-pigs',
    partyName: 'Поросята',
    localId: 'demo-pigs-v2',
    youtubeId: 'E8LiBp57eyM',
    title: 'Дейли по расписанию, но расписание — нет',
    description:
      'Собрались за сорок минут до прайма. Половина пати узнала, что сегодня не её день.',
    tags: ['daily'],
    authorName: 'Swine',
    duration: 1284,
    hoursAgo: 7,
  },
  {
    partyId: 'demo-kabany',
    partyName: 'Кабаны с прайма',
    localId: 'demo-kabany-v1',
    youtubeId: 'epRa4AvXsGU',
    title: 'Пак на девять тел, а полезли втроём',
    description: 'ПВП в АБГ: геройские крики в голосовом чате прилагаются.',
    tags: ['daily'],
    authorName: 'Хряк-Предводитель',
    duration: 966,
    hoursAgo: 12,
  },
  {
    partyId: 'demo-kabany',
    partyName: 'Кабаны с прайма',
    localId: 'demo-kabany-v2',
    youtubeId: 'm2Rov8biW7o',
    title: 'Танк умер первым. Классика',
    description:
      'Часть вторая: тот же состав, те же грабли, но теперь с валерьянкой.',
    tags: ['fun'],
    authorName: 'Кабанчик',
    duration: 1103,
    hoursAgo: 20,
  },
  {
    partyId: 'demo-piona',
    partyName: 'Пионеры Олимпа',
    localId: 'demo-piona-v1',
    youtubeId: '0lWvOuCpOrA',
    title: 'Олимп: три минуты славы и двадцать минут позора',
    description: 'Дейли против серьёзного пака. Спойлер: пак оказался против.',
    tags: ['olymp'],
    authorName: 'Юный Пионер',
    duration: 801,
    hoursAgo: 27,
  },
  {
    partyId: 'demo-piona',
    partyName: 'Пионеры Олимпа',
    localId: 'demo-piona-v2',
    youtubeId: 'bRKwCjnvDug',
    title: 'Убийца в чате, ноль на арене',
    description: 'Обещал всех положить. Положил только свой авторитет.',
    tags: ['daily', 'fun'],
    authorName: 'Пионерка',
    duration: 654,
    hoursAgo: 36,
  },
]

/** Шесть демо-роликов трёх вымышленных пати. */
export function buildDemoPiskamerVideos(now = new Date()) {
  return MOCK.map((row) => ({
    id: `${row.partyId}:${row.localId}`,
    youtubeId: row.youtubeId,
    title: row.title,
    description: row.description,
    tags: row.tags,
    authorName: row.authorName,
    addedAt: new Date(now.getTime() - row.hoursAgo * HOUR).toISOString(),
    duration: row.duration,
    partyId: row.partyId,
    partyName: row.partyName,
  }))
}

/** Сырое состояние голосов для текущего батла: нормализует его demo-API. */
export function seedDemoPiskamerRaw(battleId) {
  const votes = {}
  const totals = {}
  for (const [id, row] of Object.entries(DEMO_PISKAMER_SEED)) {
    votes[id] = { ...row.battle }
    totals[id] = { ...row.totals }
  }
  return {
    version: 1,
    totals,
    battles: {
      [battleId]: { votes, ballots: {} },
    },
  }
}
