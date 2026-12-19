const { createServer } = require('node:http')
const { createReadStream } = require('node:fs')
const { stat } = require('node:fs/promises')
const { extname, resolve, sep } = require('node:path')
const { spawn } = require('node:child_process')

const root = resolve(__dirname, 'web')
const host = '127.0.0.1'
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname)
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(root + sep)) {
      res.writeHead(404).end()
      return
    }
    const info = await stat(file)
    if (!info.isFile()) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, {
      'Content-Type': mime[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    })
    if (req.method === 'HEAD') res.end()
    else createReadStream(file).on('error', () => res.destroy()).pipe(res)
  } catch {
    res.writeHead(404).end()
  }
})

let port = 5188
server.on('error', error => {
  if (error.code === 'EADDRINUSE' && port < 5198) {
    server.listen(++port, host)
    return
  }
  console.error('Unable to start the local web server:', error.message)
  process.exitCode = 1
})
server.once('listening', () => {
  const url = `http://${host}:${port}/`
  console.log(`Open ${url}`)
  console.log('Keep this window open while using the Christmas tree.')
  if (process.env.TREE_NO_BROWSER === '1') return
  const browser = spawn(resolve(process.env.SystemRoot || 'C:/Windows', 'System32', 'rundll32.exe'),
    ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' })
  browser.on('error', () => console.log('Open the address above in Chrome or Edge.'))
  browser.unref()
})
server.listen(port, host)
