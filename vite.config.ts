import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { countPartyFiles } from './scripts/party-count.mjs'

/*
 * Номер сборки.
 *
 * По нему открытая вкладка узнаёт, что на сайте уже лежит новая версия.
 * В GitHub Actions есть SHA коммита — он и становится номером. Локально
 * хватает времени сборки: сравнивать его не с чем, кроме самого себя.
 */
const buildId = process.env.GITHUB_SHA?.slice(0, 12) || String(Date.now())

// base: './' — собранная статика должна работать и по пути https://<user>.github.io/<repo>/
export default defineConfig({
  base: './',
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
    /*
     * Стартовое число пати для лендинга: файлы data/parties/*.json без
     * локальной демо-копии. На сайте его уточняет публичный /api/stats, а эта
     * цифра нужна, чтобы счётчик был виден сразу и в статической разметке.
     */
    __PARTY_COUNT__: JSON.stringify(countPartyFiles()),
  },
  plugins: [
    react(),
    {
      /*
       * version.json рядом с index.html.
       *
       * Отдельный маленький файл, а не поле в index.html: index.html
       * кешируется агрессивнее, и старая вкладка могла бы не заметить
       * обновление. Этот файл запрашивается с no-store и меткой времени.
       */
      name: 'version-json',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: `${JSON.stringify({ build: buildId })}\n`,
        })
      },
    },
    {
      /*
       * Адрес /schlongoscope (без .html) — публичный Писькамер.
       *
       * В сборке это каталог schlongoscope/index.html, и GitHub Pages сам
       * отдаёт его по /schlongoscope/. В dev-режиме Vite не ищет index.html
       * по адресу без хвостового слэша, поэтому переписываем запрос сюда.
       */
      name: 'schlongoscope-route',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const url = req.url || ''
          const queryAt = url.indexOf('?')
          const pathname = queryAt === -1 ? url : url.slice(0, queryAt)
          if (pathname === '/schlongoscope' || pathname === '/schlongoscope/') {
            req.url = `/schlongoscope/index.html${queryAt === -1 ? '' : url.slice(queryAt)}`
          }
          next()
        })
      },
    },
    {
      /*
       * Адрес /demo/ — публичная демо-пати.
       *
       * В сборке это каталог demo/index.html, и GitHub Pages отдаёт его по
       * /demo/. В dev-режиме переписываем /demo/ на demo/index.html, а /demo
       * без хвостового слэша перенаправляем на /demo/, чтобы относительные
       * ссылки внутри страницы считались от папки демо.
       */
      name: 'demo-route',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = req.url || ''
          const queryAt = url.indexOf('?')
          const pathname = queryAt === -1 ? url : url.slice(0, queryAt)
          const query = queryAt === -1 ? '' : url.slice(queryAt)
          if (pathname === '/demo') {
            res.statusCode = 302
            res.setHeader('Location', `/demo/${query}`)
            res.end()
            return
          }
          if (pathname === '/demo/') {
            req.url = `/demo/index.html${query}`
          }
          next()
        })
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  server: {
    /*
     * Скрапер и сборщик датасета пишут сотни HTML/JSON в data и public.
     * Без этого списка dev-сервер перезагружал вкладку на каждом
     * скачанном файле — раз в несколько секунд, прямо во время работы.
     */
    watch: {
      ignored: [
        '**/data/masterwork/monsters/**',
        '**/public/monsters/**',
        '**/data/masterwork/items/raw/**',
        '**/data/masterwork/items/parsed/**',
        '**/data/masterwork/posts/raw/**',
      ],
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      /*
       * Три страницы: основное приложение (лендинг + трекер), публичный
       * «Писькамер» по адресу /schlongoscope/ и демо-пати по адресу /demo/.
       * Отдельные входы нужны, чтобы тяжёлый трекер не попадал в лёгкие
       * страницы, а демо открывалось прямой ссылкой без лендинга.
       */
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        schlongoscope: fileURLToPath(new URL('./schlongoscope/index.html', import.meta.url)),
        demo: fileURLToPath(new URL('./demo/index.html', import.meta.url)),
      },
    },
  },
})
