/**
 * Сколько пати лежит в data/parties.
 *
 * Один файл — одна пати. Локальная демо-копия demo-local.json настоящей пати
 * не считается: она создаётся только демо-сервером и в репозиторий не идёт.
 */
import { readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Имя локальной демо-копии, которая не попадает в счётчик. */
export const DEMO_PARTY_FILE = 'demo-local.json'

export function countPartyFiles(root = ROOT) {
  try {
    return readdirSync(join(root, 'data', 'parties'), { withFileTypes: true }).filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith('.json') &&
        entry.name !== DEMO_PARTY_FILE,
    ).length
  } catch {
    return 0
  }
}
