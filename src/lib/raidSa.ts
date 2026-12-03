/**
 * SA (Soul Crystal): шансы поднять уровень кристалла на рейдовых боссах.
 *
 * Данные отдельные от `public/raids.json`: справочник собирается с вики и
 * перезаписывается скриптом, а таблица SA ведётся вручную. Ключ — точное имя
 * босса; если босса нет в справочнике, метка просто не появится.
 */
export type RaidSaCondition = 'last-hit' | 'personal' | 'party'

export interface RaidSaStep {
  /** Текущий уровень Soul Crystal. */
  from: number
  /** Уровень после успешной прокачки. */
  to: number
  /** Шанс успеха в процентах. */
  chance: number
  /** Кому достаётся шанс. */
  condition: RaidSaCondition
}

/** Подписи условий: те же формулировки, что в таблице SA. */
export const RAID_SA_CONDITION_LABEL: Record<RaidSaCondition, string> = {
  'last-hit': 'Для нанесшего последний удар',
  personal: 'Индивидуальный шанс для каждого члена группы',
  party: 'Для всех членов группы',
}

const one = (chance: number, condition: RaidSaCondition = 'personal'): RaidSaStep[] => [
  { from: 10, to: 11, chance, condition },
]

const two = (chance: number, condition: RaidSaCondition = 'personal'): RaidSaStep[] => [
  { from: 10, to: 11, chance, condition },
  { from: 11, to: 12, chance, condition },
]

/*
 * Сначала идут боссы, у которых SA качается только с 10 до 11, затем те,
 * у кого доступны оба перехода. Эпики отдают 100% всей группе.
 */
const SA_BY_BOSS: Readonly<Record<string, readonly RaidSaStep[]>> = {
  "Eva's Guardian Millenu": one(1),
  Rahha: one(1),
  'Ghost of the Well Lidia': one(1),
  'Fierce Tiger King Angel': one(3),
  'Hekaton Prime': one(1),
  'Giant Marpanak': one(3),
  'Guardian of the Statue of Giant Karum': one(1),
  'Demon Kuri': one(1),
  'Roaring Lord Kastor': one(1),
  'Ancient Drake': one(3),
  'Abyss Brukunt': one(1),
  'Gargoyle Lord Tiphon': one(3),
  'Taik High Prefect Arak': one(1),
  "Kernon's Faithful Servant Kelone": one(1),
  "Demon's Agent Falston": one(1),
  'Enmity Ghost Ramdal': one(1),
  Gorgolos: one(1),
  'Last Titan Utenus': one(1),
  "Shilen's Priest Hisilrome": one(1),
  'Dame Rowena Hawkwood': one(0.1),
  'Lord Aldric Ravenscar': one(0.3),
  'Sir Gaspard Morvan': one(0.1),
  'Archmage Ilyssara Faen': one(0.5),
  'Thane Wayland Goldhand': one(0.1),
  'Kaldrak, Fire Spirit': one(1),
  'Naerith, Water Spirit': one(1),
  'Erdrath, Earth Spirit': one(1),
  'Zephrath, Wind Spirit': one(1),

  "Shilen's Messenger Cabrio": two(1),
  'Bloody Priest Rudelto': two(1),
  Korim: two(1),
  'Antharas Priest Cloe': two(1),
  'Roaring Skylancer': two(3),
  "Fafurion's Herald Lokness": two(3),
  'Water Dragon Seer Sheshark': two(1),
  'Krokian Padisha Sobekk': two(1),
  'Death Lord Hallate': two(1),
  'Spirit of Andras, the Betrayer': two(3),
  'Vanor Chief Kandra': two(1),
  'Doom Blade Tanatos': two(3),
  'Palibati Queen Themis': two(1),
  'Beast Lord Behemoth': two(1),
  "Anakim's Nemesis Zakaron": two(3),
  'Immortal Savior Mardil': two(1),
  'Meanas Anor': two(1),
  'Flamestone Giant': two(1),
  'Queen Ant': two(100, 'party'),
  Core: two(100, 'party'),
  Orfen: two(100, 'party'),
  Zaken: two(100, 'party'),

  // В таблице Tyrannosaurus повторён трижды на каждый переход, но шанс
  // и условие у всех строк одинаковые — показываем по одной строке.
  Tyrannosaurus: two(10, 'last-hit'),
}

/** Шанс в человеческом виде: «0,1%», «100%». */
export function raidSaChanceLabel(chance: number): string {
  if (!Number.isFinite(chance)) return '—'
  return `${String(chance).replace('.', ',')}%`
}

/** Подсказка метки: уровни, шансы и условия одной строкой. */
export function raidSaTitle(steps: readonly RaidSaStep[]): string {
  return [
    'SA · прокачка Soul Crystal',
    ...steps.map(
      (step) =>
        `${step.from} → ${step.to}: ${raidSaChanceLabel(step.chance)} · ${RAID_SA_CONDITION_LABEL[step.condition]}`,
    ),
  ].join('\n')
}

/** Данные SA по имени босса; `null`, если босс не качает кристалл. */
export function raidSaSteps(name: string): readonly RaidSaStep[] | null {
  const steps = SA_BY_BOSS[name]
  return steps?.length ? steps : null
}
