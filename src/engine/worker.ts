import { optimize, type Request } from './optimizer.ts'

self.onmessage = (e: MessageEvent<Request>) => {
  try {
    self.postMessage({ type: 'done', ...optimize(e.data, value => self.postMessage({ type: 'progress', value })) })
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) })
  }
}
