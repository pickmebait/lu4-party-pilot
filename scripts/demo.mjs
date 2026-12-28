/**
 * Запуск локального демо: API на 8787 и Vite на 5173.
 *
 * Ничего не коммитит, не пушит и не деплоит. База демо-пати лежит в
 * data/parties/demo-local.json; эта папка в .gitignore.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDemoApi, DEMO_NAME, DEMO_TOKEN } from './demo-api.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const APP_PORT = Number(process.env.DEMO_APP_PORT || 5173)
const API_PORT = Number(process.env.DEMO_API_PORT || 8787)
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
const STATE_FILE = join(ROOT, 'data', 'parties', 'demo-local.json')

if (!existsSync(VITE_BIN)) {
  console.error('Не найден Vite. Сначала выполни: npm install')
  process.exit(1)
}

let api
try {
  api = await startDemoApi({
    port: API_PORT,
    reset: process.argv.includes('--reset'),
  })
} catch (error) {
  console.error(`Не удалось поднять демо-API: ${error.message}`)
  process.exit(1)
}

const appUrl = `http://localhost:${APP_PORT}`
const seedUrl = `${appUrl}/demo.html?api=${encodeURIComponent(api.url)}`

console.log('')
console.log(`Демо-пати: ${DEMO_NAME}`)
console.log(`API:        ${api.url}`)
console.log(`Открыть:    ${seedUrl}`)
console.log(`Писькамер:  ${appUrl}/schlongoscope`)
console.log(`Токен:      ${DEMO_TOKEN}`)
console.log(`База:       ${STATE_FILE}`)
console.log('')
console.log('Это локальный демо-режим: правки не уходят в git и на GitHub Pages.')
console.log('Остановить: Ctrl+C')
console.log('')

const child = spawn(
  process.execPath,
  [VITE_BIN, '--host', '0.0.0.0', '--port', String(APP_PORT), '--strictPort'],
  {
    cwd: ROOT,
    env: { ...process.env, VITE_API_URL: api.url, BROWSER: 'none' },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)

let opened = false
let viteOutput = ''
let shuttingDown = false

function openBrowser(url) {
  if (process.env.DEMO_NO_OPEN === '1') return
  try {
    if (process.platform === 'win32') {
      // Пустой заголовок нужен, чтобы cmd не принял URL за заголовок окна.
      spawn('cmd.exe', ['/c', 'start', '', url], {
        stdio: 'ignore',
        windowsHide: true,
      }).unref()
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore' }).unref()
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore' }).unref()
    }
  } catch {
    /* браузер можно открыть вручную по напечатанному адресу */
  }
}

function openOnce() {
  if (opened) return
  opened = true
  openBrowser(seedUrl)
}

child.stdout.on('data', (chunk) => {
  const text = chunk.toString()
  process.stdout.write(text)
  viteOutput += text
  if (/Local:\s+http:\/\//i.test(viteOutput)) openOnce()
})

child.stderr.on('data', (chunk) => {
  process.stderr.write(chunk)
})

// Если Vite уже успел подняться, но не напечатал ожидаемую строку.
setTimeout(openOnce, 5000).unref()

function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true

  if (child.pid) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      child.kill('SIGTERM')
    }
  }

  api.server.close(() => process.exit(code))
  setTimeout(() => process.exit(code), 1500).unref()
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

child.on('exit', (code) => {
  if (shuttingDown) return
  console.error(`Vite завершился с кодом ${code ?? '?'}.`)
  shutdown(code ?? 1)
})
