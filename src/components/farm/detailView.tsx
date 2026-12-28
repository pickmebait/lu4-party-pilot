/*
 * Содержимое правой панели «Фарма»: выбирает карточку (монстр, предмет или
 * локация) под текущий режим и собранный список. Перенесено из
 * design-mockups/farm-c-explorer.js (renderDetail).
 */
import type { ReactNode } from 'react'
import {
  fmt,
  plural,
  type FarmItemModel,
  type FarmModel,
  type FarmMonsterModel,
  type FarmZone,
  type MetricKey,
  type SpotDamageMode,
} from '@/lib/farm'
import { ItemDetail, MonsterDetail, ZoneDetail } from './FarmDetail'
import type { Mode, Selection } from './logic'

export interface DetailContext {
  monsterId: number
  mode: Mode
  fromZone?: string
  fromItem?: number
}

export interface DetailActions {
  openItemFromMonster: (itemId: number, ctx: DetailContext) => void
  openMonsterFromItem: (monsterId: number, zoneId?: string) => void
  openMonsterFromZone: (monsterId: number, zoneId?: string) => void
  backToItem: (itemId: number) => void
  backToZone: (zoneId: string) => void
  backToMonster: () => void
  toggleZone: (zoneId: string) => void
  openZone: (zoneId: string) => void
  enterZoneSpots: (zoneId: string) => void
}

export interface DetailView {
  title: string
  sub: string
  key: string
  content: ReactNode
}

export function buildDetailView(
  model: FarmModel,
  mode: Mode,
  metricKey: MetricKey,
  playerLvl: number,
  expandedZones: ReadonlySet<string>,
  sel: Selection | null,
  spotList: FarmMonsterModel[],
  itemList: FarmItemModel[],
  zoneList: FarmZone[],
  actions: DetailActions,
  damage: SpotDamageMode = 'all',
): DetailView {
  let title = 'Карточка'
  let sub = ''
  let key = ''
  let content: ReactNode = null

  // У «Просчитать спот» своя разметка; панель деталей не используется.
  if (mode === 'calc') return { title, sub, key: 'calc', content }

  if (mode === 'spots') {
    title = 'Карточка спота'
    const m = sel?.type === 'monster' ? model.monsterById.get(sel.id) : undefined
    if (m) {
      const zoneId = sel?.type === 'monster' ? sel.fromZone : undefined
      sub = `#${m.id}`
      key = `m:${m.id}:${zoneId ?? ''}:${metricKey}`
      content = (
        <MonsterDetail
          model={model}
          monster={m}
          metricKey={metricKey}
          zoneId={zoneId}
          playerLvl={playerLvl}
          damage={damage}
          onOpenItem={(itemId) =>
            actions.openItemFromMonster(itemId, {
              mode: 'spots',
              monsterId: m.id,
              fromZone: zoneId,
              fromItem: sel?.type === 'monster' ? sel.fromItem : undefined,
            })
          }
        />
      )
    } else if (!spotList.length) {
      key = 'empty-spots'
      content = (
        <div className="empty">
          <b>Споты не найдены</b>
          Сбросьте фильтры в списке слева, чтобы вернуться к рейтингу.
        </div>
      )
    }
  } else if (mode === 'items') {
    title = 'Предмет и добыча'
    if (sel?.type === 'monster') {
      const m = model.monsterById.get(sel.id)
      if (m) {
        title = 'Карточка монстра'
        sub = `#${m.id}`
        key = `im:${m.id}:${sel.fromItem}:${sel.fromZone ?? ''}:${metricKey}`
        const backItemId = sel.fromItem
        content = (
          <MonsterDetail
            model={model}
            monster={m}
            metricKey={metricKey}
            zoneId={sel.fromZone}
            backItemId={backItemId}
            onBackItem={backItemId != null ? () => actions.backToItem(backItemId) : undefined}
            onOpenItem={(itemId) =>
              actions.openItemFromMonster(itemId, {
                mode: 'items',
                monsterId: m.id,
                fromZone: sel.fromZone,
                fromItem: sel.fromItem,
              })
            }
          />
        )
      }
    } else if (sel?.type === 'item') {
      const it = model.itemById.get(sel.id)
      const info = it ? model.itemInfo.get(it.id) : undefined
      if (it && info) {
        title = 'Предмет и добыча'
        sub = `#${it.id} · ${info.rows.length} ${plural(info.rows.length, 'монстр', 'монстра', 'монстров')}`
        key = `i:${it.id}:${sel.fromMonster ?? ''}`
        content = (
          <ItemDetail
            model={model}
            item={it}
            expandedZones={expandedZones}
            backMonsterId={sel.fromMonster}
            onBackMonster={actions.backToMonster}
            onToggleZone={actions.toggleZone}
            onGoZone={actions.openZone}
            onOpenMonster={actions.openMonsterFromItem}
          />
        )
      }
    } else if (!itemList.length) {
      title = 'Предмет и добыча'
      key = 'empty-items'
      content = (
        <div className="empty">
          <b>Предметы не найдены</b>
          Измените запрос или снимите фильтр источника в списке слева.
        </div>
      )
    }
  } else {
    title = 'Локация'
    if (sel?.type === 'monster') {
      const m = model.monsterById.get(sel.id)
      if (m) {
        title = 'Карточка монстра'
        sub = `#${m.id}`
        key = `zm:${m.id}:${sel.fromZone}:${metricKey}`
        const backZoneId = sel.fromZone
        content = (
          <MonsterDetail
            model={model}
            monster={m}
            metricKey={metricKey}
            zoneId={sel.fromZone}
            backZoneId={backZoneId}
            onBackZone={backZoneId != null ? () => actions.backToZone(backZoneId) : undefined}
            onOpenItem={(itemId) =>
              actions.openItemFromMonster(itemId, {
                mode: 'zones',
                monsterId: m.id,
                fromZone: sel.fromZone,
                fromItem: sel.fromItem,
              })
            }
          />
        )
      }
    } else if (sel?.type === 'zone') {
      const z = model.zoneById.get(sel.id)
      if (z) {
        sub = `${z.monsters} ${plural(z.monsters, 'монстр', 'монстра', 'монстров')} · ${fmt(z.pts)} ${plural(z.pts, 'точка', 'точки', 'точек')}`
        key = `z:${z.id}:${metricKey}`
        content = (
          <ZoneDetail
            model={model}
            zone={z}
            metricKey={metricKey}
            onOpenMonster={actions.openMonsterFromZone}
            onEnterZoneSpots={actions.enterZoneSpots}
          />
        )
      }
    } else if (!zoneList.length) {
      key = 'empty-zones'
      content = (
        <div className="empty">
          <b>Локации не найдены</b>
          Измените запрос или полосу уровней в списке слева.
        </div>
      )
    }
  }

  if (!content) {
    content = (
      <div className="empty">
        <b>Ничего не выбрано</b>
        Выберите строку в списке или точку на карте.
      </div>
    )
  }

  return { title, sub, key, content }
}
