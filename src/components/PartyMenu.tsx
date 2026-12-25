import { useState } from 'react'
import { useDb, useSession } from '@/lib/store'
import { IconGear } from './Icons'
import { PartySettings } from './PartySettings'

/**
 * Кнопка пати в шапке и вход в настройки пати.
 *
 * Кнопка всегда показывает название пати и вид токена, которым в него
 * вошли. По нажатию открывается окно настроек (три вкладки: Основное,
 * Состав пати, Доступ и токены) — перенесённое из мок-апа full.html.
 * У токена персонажа настройки открываются в режиме только для просмотра,
 * а действия с токенами и названием доступны мастер-токену.
 */
export function PartyMenu() {
  const session = useSession()
  const db = useDb()
  const [open, setOpen] = useState(false)

  if (!session) return null

  const мастер = session.role === 'master'
  const свой = session.role === 'char' ? session.charId : null
  const имяСвоего = свой ? (db.chars.find((c) => c.id === свой)?.name?.trim() ?? '') : ''
  /*
   * У токена персонажа на виду только ник.
   *
   * «Токен персонажа: PickMeBait» — это объяснение того, каким правом вошли,
   * и оно занимало в шапке вдвое больше места, чем сам ник. Кто вошёл, видно
   * по имени, а зелёная плашка отличает вход от мастерского так же, как
   * раньше.
   */
  const видТокена = мастер ? 'мастер-токен' : имяСвоего || 'персонаж'

  return (
    <div className="party">
      <button
        className={`party-btn${open ? ' on' : ''}`}
        onClick={() => setOpen(true)}
        title={`${session.name} — ${видТокена}`}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className="party-btn-main">
          <span className="party-name">{session.name}</span>
          <span className={`party-role ${мастер ? 'master' : 'char'}`}>{видТокена}</span>
        </span>
        <span className="party-gear">
          <IconGear size={14} />
        </span>
      </button>

      {open && <PartySettings onClose={() => setOpen(false)} />}
    </div>
  )
}
