import tattoos from './tattoos.json'

/** Краска из справочника: одна прибавка и один штраф к стату. */
export interface TattooDye {
  id: number
  name: string
  icon: string
  label: string
  greater: boolean
  stat: string
  effects: { stat: string; value: number }[]
}

export const TATTOO_DYES = tattoos as TattooDye[]
export const TATTOO_BY_ID = new Map(TATTOO_DYES.map((dye) => [dye.id, dye]))

/** Порядок фильтров в окне выбора краски. */
export const TATTOO_STATS = ['STR', 'DEX', 'CON', 'INT', 'WIT', 'MEN'] as const
