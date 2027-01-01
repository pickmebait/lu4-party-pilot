import { useState } from 'react'
import { exitDemoParty } from '@/lib/demo'
import { useBackdropDismiss, useEscapeClose } from '@/lib/modal'
import { useDb, useSession } from '@/lib/store'
import { IconGear } from './Icons'
import { PartySettings } from './PartySettings'
import { Portal } from './Portal'

/**
 * Кнопка пати в шапке и вход в настройки пати.
 *
 * Кнопка всегда показывает название пати и вид токена, которым в него
 * вошли. По нажатию открывается окно настроек (три вкладки: Основное,
 * Состав пати, Доступ и токены) — перенесённое из мок-апа full.html.
 * У токена персонажа настройки открываются в режиме только для просмотра,
 * а действия с токенами и названием доступны мастер-токену.
 *
 * В демо-пати настроек нет: вместо них открывается памятка о песочнице.
 */
export function PartyMenu() {
  const session = useSession()
  const db = useDb()
  const [open, setOpen] = useState(false)

  if (!session) return null

  const демо = session.demo === true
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
  const видТокена = демо ? 'песочница' : мастер ? 'мастер-токен' : имяСвоего || 'персонаж'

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
          <span className={`party-role ${демо ? 'demo' : мастер ? 'master' : 'char'}`}>
            {видТокена}
          </span>
        </span>
        <span className="party-gear">
          <IconGear size={14} />
        </span>
      </button>

      {open &&
        (демо ? (
          <DemoInfoModal onClose={() => setOpen(false)} />
        ) : (
          <PartySettings onClose={() => setOpen(false)} />
        ))}
    </div>
  )
}

function DemoInfoModal({ onClose }: { onClose: () => void }) {
  useEscapeClose(onClose)
  const backdrop = useBackdropDismiss(onClose)

  return (
    <Portal>
      <div className="modal-backdrop" {...backdrop}>
        <div
          className="modal small demo-info-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-info-title"
        >
          <h3 id="demo-info-title">Демо-пати — песочница</h3>
          <p className="hint">
            Это снимок пати «Полночные Грифоны» для знакомства с приложением. Здесь можно всё
            нажимать и править без риска для настоящих данных.
          </p>
          <ul className="demo-info-list">
            <li>Изменения сохраняются только в вашем браузере.</li>
            <li>На сервер ничего не отправляется, токены и доступы не нужны.</li>
            <li>
              Вернуть исходные данные можно кнопкой «Сбросить» в полосе демо под шапкой.
            </li>
            <li>Настоящая пати заводится отдельно — кнопкой «Создать свою пати».</li>
          </ul>
          <div className="form-actions">
            <button
              className="btn primary"
              onClick={() => {
                onClose()
                exitDemoParty('create')
              }}
            >
              Создать свою пати
            </button>
            <button className="btn" onClick={onClose} autoFocus>
              Понятно
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
