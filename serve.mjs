#!/usr/bin/env node
/**
 * 每日记账 · 零依赖本地静态服务器
 * 用途：开发时实时预览。修改 index.html / styles.css / js / icons 后，
 * 浏览器（包括 Tauri dev 窗口和局域网里的手机）会自动刷新。
 * 用法：node serve.mjs [--port 4173] [--no-reload] [--strict-port]
 */
import { createServer } from 'node:http';
import { watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function parseArgs(argv) {
  const out = { port: 4173, help: false, reload: true, strictPort: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--port' || arg === '-p') {
      const value = Number(argv[i + 1]);
      if (Number.isInteger(value) && value > 0 && value < 65536) out.port = value;
      i += 1;
    } else if (/^--port=\d+$/.test(arg)) {
      out.port = Number(arg.split('=')[1]);
    } else if (arg === '--no-reload' || arg === '--no-live') {
      out.reload = false;
    } else if (arg === '--strict-port') {
      out.strictPort = true;
    }
  }
  return out;
}

function printHelp() {
  console.log(`每日记账 · 本地服务器

用法:
  node serve.mjs                # 默认端口 4173，并开启实时刷新
  node serve.mjs --port 8080    # 指定端口
  node serve.mjs --no-reload    # 只提供静态文件，不注入自动刷新
  node serve.mjs --strict-port  # 端口被占用时直接退出（供 Tauri dev 使用）
`);
}

function lanAddresses() {
  const result = [];
  const interfaces = networkInterfaces();
  Object.keys(interfaces).forEach((name) => {
    (interfaces[name] || []).forEach((info) => {
      if (info && info.family === 'IPv4' && !info.internal) result.push(info.address);
    });
  });
  return result;
}

const sseClients = new Set();
let reloadTimer = null;
let lastReloadAt = 0;

function broadcastReload() {
  for (const res of sseClients) {
    try {
      res.write('data: reload\n\n');
    } catch (err) {
      sseClients.delete(res);
    }
  }
}

function scheduleReload(reason) {
  if (reloadTimer) clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    reloadTimer = null;
    const now = Date.now();
    // 一次保存可能触发多个 fs 事件；短时间内的重复事件只刷新一次
    if (now - lastReloadAt < 700) return;
    lastReloadAt = now;
    broadcastReload();
    console.log('  [dev] ' + reason + '，已通知页面刷新');
  }, 250);
}

function startWatching() {
  const targets = ['index.html', 'styles.css', 'manifest.webmanifest', 'js', 'icons'];
  const watchers = [];
  targets.forEach((name) => {
    try {
      const watcher = watch(resolve(ROOT, name), { recursive: true }, () => {
        scheduleReload('文件变化 ' + name);
      });
      watcher.on('error', () => {});
      watchers.push(watcher);
    } catch (err) {
      /* 文件不存在时忽略 */
    }
  });
  return () => watchers.forEach((watcher) => watcher.close());
}

const LIVE_RELOAD_SCRIPT = `<script data-dka-dev>
(function () {
  // 开发预览时不要使用 Service Worker，避免缓存住旧的 CSS/JS。
  // 如果之前访问过并注册过，先注销并自动刷新一次。
  if ('serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.register = function () {
        return Promise.reject(new Error('service worker disabled in dev'));
      };
      navigator.serviceWorker.getRegistrations().then(function (regs) {
        if (!regs.length) return;
        Promise.all(regs.map(function (reg) { return reg.unregister(); })).then(function () {
          if (navigator.serviceWorker.controller && !sessionStorage.getItem('dka-dev-sw')) {
            sessionStorage.setItem('dka-dev-sw', '1');
            location.reload();
          }
        });
      }).catch(function () {});
    } catch (err) {}
  }
  if (window.caches) {
    caches.keys().then(function (keys) {
      keys.forEach(function (key) { caches.delete(key); });
    }).catch(function () {});
  }

  if (!window.EventSource) return;
  var source = new EventSource('/__dev/events');
  source.onmessage = function (event) {
    if (event.data === 'reload') location.reload();
  };
  source.onerror = function () {};
})();
</script>
`;

function createHandler(options) {
  return async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      const url = new URL(req.url || '/', 'http://localhost');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      if (pathname === '/__dev/health') {
        const address = server.address();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, port: address && address.port }));
        return;
      }

      if (pathname === '/__dev/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
        });
        res.write('retry: 1000\n\n');
        sseClients.add(res);
        const ping = setInterval(() => {
          try {
            res.write(': ping\n\n');
          } catch (err) {
            clearInterval(ping);
          }
        }, 25000);
        req.on('close', () => {
          clearInterval(ping);
          sseClients.delete(res);
        });
        return;
      }

      if (pathname === '/' || pathname === '') pathname = '/index.html';

      const filePath = resolve(ROOT, '.' + pathname);
      if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const info = await stat(filePath).catch(() => null);
      if (!info || !info.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const data = await readFile(filePath);
      const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';

      const noDev = url.searchParams.get('no-dev') === '1';
      if (options.reload && !noDev && type.indexOf('text/html') === 0 && req.method === 'GET') {
        let html = data.toString('utf8');
        html = html.replace(/<\/body>/i, LIVE_RELOAD_SCRIPT + '</body>');
        const buffer = Buffer.from(html, 'utf8');
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Length': buffer.length,
          'Cache-Control': 'no-store',
        });
        res.end(buffer);
        return;
      }

      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': data.length,
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') res.end();
      else res.end(data);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    }
  };
}

function listenOn(server, port) {
  return new Promise((resolvePromise, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolvePromise(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '0.0.0.0');
  });
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printHelp();
  process.exit(0);
}

const server = createServer(createHandler(args));
let chosenPort = null;

for (let port = args.port; port < args.port + 20 && chosenPort === null; port += 1) {
  try {
    chosenPort = await listenOn(server, port);
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      if (args.strictPort) {
        console.error(`端口 ${port} 已被占用；请先关闭占用该端口的服务，或换一个 --port。`);
        process.exit(1);
      }
      continue;
    }
    console.error('启动失败：', err && err.message ? err.message : err);
    process.exit(1);
  }
}

if (chosenPort === null) {
  console.error(`端口 ${args.port}-${args.port + 19} 都被占用，请用 --port 指定其他端口。`);
  process.exit(1);
}

console.log('');
console.log('  每日记账已启动');
console.log('  本机:   http://localhost:' + chosenPort);
lanAddresses().forEach((ip) => {
  console.log('  局域网: http://' + ip + ':' + chosenPort + '   （手机与电脑连同一 Wi-Fi）');
});
if (args.reload) {
  startWatching();
  console.log('  实时预览：修改 index.html / styles.css / js / icons 会自动刷新页面');
}
console.log('  按 Ctrl+C 停止');
console.log('');

const shutdown = () => {
  for (const res of sseClients) {
    try {
      res.end();
    } catch (err) {
      /* ignore */
    }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
