import type { Plugin } from 'vite'
import { downloadNinja, downloadUsage, readCollection, readDetails, readImage, readIndex, readSummons, readUsage, writeCollection } from './nexus.ts'

/** Rotas locais que leem e gravam a pasta /data. */
export function localData(): Plugin {
  return {
    name: 'dados-locais',
    configureServer(server) {
      server.middlewares.use('/local', async (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }
        try {
          const route = `${req.method} ${req.url}`
          if (route === 'GET /index') return send(200, await readIndex())
          if (route === 'GET /uso') return send(200, await readUsage())
          if (route === 'GET /invocacoes') return send(200, await readSummons())
          const image = route.match(/^GET \/imagem\/(ninja|invocacao|habilidade)\/([a-z0-9-]+)$/)
          if (image) {
            const bytes = await readImage(image[1], image[2])
            if (!bytes) return send(404, { error: 'Imagem indisponível.' })
            res.setHeader('content-type', 'image/png')
            res.setHeader('cache-control', 'max-age=604800')
            return res.end(bytes)
          }
          if (route === 'GET /ninjas') return send(200, await readDetails())
          if (route === 'GET /colecao') return send(200, await readCollection())
          if (req.method === 'POST' && req.headers['content-type'] === 'application/json') {
            let text = ''
            for await (const part of req.setEncoding('utf8')) text += part
            const body = JSON.parse(text)
            if (req.url === '/colecao') { await writeCollection(body); return send(200, { ok: true }) }
            if (req.url === '/baixar-uso') return send(200, await downloadUsage(String(body.slug), body.teams === true))
            if (req.url === '/baixar') return send(200, await downloadNinja(String(body.slug)))
          }
          send(404, { error: 'Rota inexistente.' })
        } catch (err) {
          send(500, { error: err instanceof Error ? err.message : String(err) })
        }
      })
    },
  }
}
