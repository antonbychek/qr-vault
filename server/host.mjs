import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, rmSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import forge from 'node-forge';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = join(ROOT, 'dist');
const DATA = join(ROOT, '.host');
const HTTPS_PORT = Number(process.env.QRVAULT_HTTPS_PORT ?? 47813);
const HTTP_PORT = Number(process.env.QRVAULT_HTTP_PORT ?? 47814);
const DAY = 24 * 60 * 60 * 1000;

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/index.html не найден. Сначала выполните: npm run build');
  process.exit(1);
}

mkdirSync(DATA, { recursive: true });

// Used by stop.cmd and the desktop stop shortcut. The token is regenerated on
// every start and only allows shutdown from this machine. Files are written
// only after both listeners are bound, so a failed second instance cannot
// overwrite the control files of the running one.
const SHUTDOWN_TOKEN = randomBytes(24).toString('hex');
let controlFilesWritten = false;

function writeControlFiles() {
  if (controlFilesWritten) return;
  writeFileSync(join(DATA, 'shutdown.token'), SHUTDOWN_TOKEN);
  writeFileSync(join(DATA, 'host.pid'), String(process.pid));
  controlFilesWritten = true;
}

function ipPriority(ip) {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 3;
}

function lanIps() {
  const result = [];
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) result.push(address.address);
    }
  }
  return [...new Set(result)].sort(
    (left, right) => ipPriority(left) - ipPriority(right) || left.localeCompare(right),
  );
}

const IPS = lanIps();
const PRIMARY_IP = IPS[0] ?? '127.0.0.1';
const HTTPS_ORIGIN = `https://${PRIMARY_IP}:${HTTPS_PORT}`;

function randomSerial() {
  return randomBytes(16).toString('hex');
}

function createCa() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = randomSerial();
  cert.validity.notBefore = new Date(Date.now() - DAY);
  cert.validity.notAfter = new Date(Date.now() + 3650 * DAY);
  const attrs = [
    { name: 'commonName', value: 'qr-vault local CA' },
    { name: 'organizationName', value: 'qr-vault' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true, pathLenConstraint: 0, critical: true },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
    { name: 'subjectKeyIdentifier' },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return { cert, key: keys.privateKey };
}

function expectedSans() {
  return ['DNS:localhost', 'IP:127.0.0.1', ...IPS.map((ip) => `IP:${ip}`)].sort();
}

function createLeaf(ca) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = randomSerial();
  cert.validity.notBefore = new Date(Date.now() - DAY);
  cert.validity.notAfter = new Date(Date.now() + 90 * DAY);

  const caSkiHex = ca.cert.getExtension('subjectKeyIdentifier')?.subjectKeyIdentifier;
  // forge expects the raw identifier bytes, not its hex representation.
  const caSki = caSkiHex ? Buffer.from(caSkiHex.replaceAll(':', ''), 'hex').toString('binary') : null;

  cert.setSubject([
    { name: 'commonName', value: 'qr-vault local' },
    { name: 'organizationName', value: 'qr-vault' },
  ]);
  cert.setIssuer(ca.cert.subject.attributes);

  const extensions = [
    { name: 'basicConstraints', cA: false, critical: true },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
    { name: 'extKeyUsage', serverAuth: true },
    {
      name: 'subjectAltName',
      altNames: [
        { type: 2, value: 'localhost' },
        { type: 7, ip: '127.0.0.1' },
        ...IPS.map((ip) => ({ type: 7, ip })),
      ],
    },
    { name: 'subjectKeyIdentifier' },
  ];
  // The AKI must point to the CA key, not to the leaf key.
  if (caSki) extensions.push({ name: 'authorityKeyIdentifier', keyIdentifier: caSki });

  cert.setExtensions(extensions);
  cert.sign(ca.key, forge.md.sha256.create());
  return { cert, key: keys.privateKey };
}

function loadOrCreateTls() {
  const caKeyPath = join(DATA, 'ca-key.pem');
  const caCertPath = join(DATA, 'ca-cert.pem');
  const leafKeyPath = join(DATA, 'leaf-key.pem');
  const leafCertPath = join(DATA, 'leaf-cert.pem');
  const leafMetaPath = join(DATA, 'leaf.json');

  let ca;
  if (existsSync(caKeyPath) && existsSync(caCertPath)) {
    const cert = forge.pki.certificateFromPem(readFileSync(caCertPath, 'utf8'));
    const key = forge.pki.privateKeyFromPem(readFileSync(caKeyPath, 'utf8'));
    if (cert.validity.notAfter.getTime() - Date.now() > 30 * DAY) ca = { cert, key };
  }
  if (!ca) {
    ca = createCa();
    writeFileSync(caKeyPath, forge.pki.privateKeyToPem(ca.key));
    writeFileSync(caCertPath, forge.pki.certificateToPem(ca.cert));
    console.log('Создан новый локальный CA.');
  }

  let leaf = null;
  if (existsSync(leafKeyPath) && existsSync(leafCertPath) && existsSync(leafMetaPath)) {
    try {
      const meta = JSON.parse(readFileSync(leafMetaPath, 'utf8'));
      const cert = forge.pki.certificateFromPem(readFileSync(leafCertPath, 'utf8'));
      const fresh =
        meta.version === 3 &&
        cert.validity.notAfter.getTime() - Date.now() > 14 * DAY &&
        JSON.stringify(meta.sans) === JSON.stringify(expectedSans());
      if (fresh) {
        leaf = { cert, key: forge.pki.privateKeyFromPem(readFileSync(leafKeyPath, 'utf8')) };
      }
    } catch {
      leaf = null;
    }
  }
  if (!leaf) {
    leaf = createLeaf(ca);
    writeFileSync(leafKeyPath, forge.pki.privateKeyToPem(leaf.key));
    writeFileSync(leafCertPath, forge.pki.certificateToPem(leaf.cert));
    writeFileSync(
      leafMetaPath,
      JSON.stringify({ version: 3, sans: expectedSans(), notAfter: leaf.cert.validity.notAfter }),
    );
    console.log('Листовой сертификат перевыпущен для:', IPS.join(', ') || 'localhost');
  }

  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(ca.cert)).getBytes();
  const hex = forge.md.sha256.create().update(der).digest().toHex().toUpperCase();
  const fingerprint = hex.match(/.{2}/g).join(':');

  return {
    ca,
    leaf,
    caPem: forge.pki.certificateToPem(ca.cert),
    fingerprint,
  };
}

const tls = loadOrCreateTls();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

function inlineScriptHashes() {
  try {
    const html = readFileSync(join(DIST, 'index.html'), 'utf8');
    const hashes = [];
    const pattern = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    for (const match of html.matchAll(pattern)) {
      const body = match[1] ?? '';
      if (!body.trim()) continue;
      hashes.push(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
    }
    return [...new Set(hashes)];
  } catch {
    return [];
  }
}

const SCRIPT_HASHES = inlineScriptHashes();
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' ${SCRIPT_HASHES.join(' ')}`.trim(),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

function securityHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type });
  res.end(body);
}

function serveStatic(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    send(res, 400, 'text/plain; charset=utf-8', 'bad path');
    return;
  }
  if (pathname === '/') pathname = '/index.html';

  const filePath = resolve(join(DIST, pathname));
  if (!filePath.startsWith(DIST + sep) && filePath !== join(DIST, 'index.html')) {
    send(res, 403, 'text/plain; charset=utf-8', 'forbidden');
    return;
  }

  let target = filePath;
  if (!existsSync(target) || !statSync(target).isFile()) {
    if (!extname(pathname)) target = join(DIST, 'index.html');
    else {
      send(res, 404, 'text/plain; charset=utf-8', 'not found');
      return;
    }
  }

  try {
    const body = readFileSync(target);
    securityHeaders(res);
    res.writeHead(200, { 'Content-Type': MIME[extname(target)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    send(res, 500, 'text/plain; charset=utf-8', 'read error');
  }
}

function infoPayload() {
  return JSON.stringify({
    name: 'qr-vault',
    version: 1,
    ips: IPS,
    primaryIp: PRIMARY_IP,
    httpsPort: HTTPS_PORT,
    httpPort: HTTP_PORT,
    httpsOrigin: HTTPS_ORIGIN,
    caFingerprint: tls.fingerprint,
    caFingerprintShort: tls.fingerprint.replaceAll(':', '').slice(0, 16),
  });
}

function installPage() {
  const installUrl = `http://${PRIMARY_IP}:${HTTP_PORT}/ca.crt`;
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Установка qr-vault</title>
<style>
:root{color-scheme:dark}body{margin:0;background:#0f1115;color:#e7e9ee;font:16px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.55}
main{max-width:560px;margin:0 auto;padding:28px}
h1{font-size:26px;margin:0 0 6px}.muted{color:#9aa3b2}.card{background:#171a21;border:1px solid #262b36;border-radius:16px;padding:20px;margin:18px 0}
code,.mono{font-family:ui-monospace,Consolas,monospace;font-size:13px;word-break:break-all}
a.button,button{display:inline-block;background:#5b8cff;color:#fff;text-decoration:none;border:0;border-radius:10px;padding:11px 16px;font-size:15px;font-weight:600}
ol{padding-left:20px}li{margin:8px 0}.fp{background:#0b0d12;border:1px solid #262b36;border-radius:10px;padding:10px;margin-top:10px}
.warn{background:#2a2213;border:1px solid #5c4a1f;border-radius:10px;padding:12px;color:#f0d9a8}
</style></head>
<body><main>
<h1>qr-vault на телефон</h1>
<p class="muted">Одноразовая установка с компьютера. Интернет не нужен.</p>
<div class="card">
  <b>Отпечаток CA</b>
  <div class="fp mono">${tls.fingerprint}</div>
  <p class="muted">Сверьте его с отпечатком на экране компьютера. Если не совпадает — не продолжайте.</p>
</div>
<div class="warn">
  Эта страница открыта по <b>HTTP</b>, поэтому Chrome показывает «Не защищено» —
  это нормально. Сертификат устанавливается как раз для HTTPS-приложения по
  ссылке ниже. Не путайте предупреждение этой страницы с ошибкой HTTPS.
  <br><br>
  <b>POCO / Xiaomi / HyperOS:</b> сертификат нужно ставить именно как
  <b>«Сертификат CA»</b>. Если Android пишет «Сертификат Wi-Fi установлен» —
  это не тот тип, HTTPS он не доверяет.
</div>
<div class="card">
  <b>1. Установите сертификат</b>
  <p><a class="button" href="${installUrl}">Скачать сертификат CA (.crt)</a></p>
  <p class="muted">Если Android не принимает файл, попробуйте
    <a href="http://${PRIMARY_IP}:${HTTP_PORT}/ca.pem">вариант .pem</a>.</p>

  <div class="warn">
    <b>Если Android написал «Сертификат Wi-Fi установлен» — это НЕ тот тип.</b>
    Wi-Fi-сертификат не даёт браузеру доверия к HTTPS. Удалите его и установите
    заново строго как <b>«Сертификат CA»</b>. Не открывайте скачанный файл
    двойным тапом из «Загрузок» — Android часто ставит его как Wi-Fi.
  </div>

  <ol>
    <li><b>Xiaomi / POCO / HyperOS:</b> «Настройки» → «Конфиденциальность и
      безопасность» → «Шифрование и учётные данные».
      (На части версий: «Безопасность» → «Дополнительные настройки безопасности»
      → «Шифрование и учётные данные».)</li>
    <li>«Установить сертификат» → <b>«Сертификат CA»</b>.
      Не «Сертификат Wi-Fi» и не «VPN и приложения».</li>
    <li>«Установить всё равно» → введите PIN/графический ключ (без блокировки
      экрана Android не даст установить CA).</li>
    <li>Выберите скачанный <b>qr-vault-ca.crt</b> (или .pem).</li>
    <li>Проверьте: «Шифрование и учётные данные» → «Доверенные сертификаты» →
      вкладка <b>«Пользователь»</b> — там должен появиться
      <b>qr-vault local CA</b>.</li>
  </ol>

  <p class="muted"><b>Удалить ошибочный Wi-Fi-сертификат:</b> «Шифрование и
    учётные данные» → «Сертификаты Wi-Fi» (или «Сертификаты пользователя») →
    выбрать qr-vault → «Удалить».</p>
  <p class="muted">Если что-то не открывается:
    <a href="http://${PRIMARY_IP}:${HTTP_PORT}/diag">открыть диагностику</a>.</p>
</div>
<div class="card">
  <b>2. Откройте приложение</b>
  <p><a class="button" href="${HTTPS_ORIGIN}/">Открыть qr-vault (HTTPS)</a></p>
  <p class="muted">После загрузки: меню браузера → «Добавить на главный экран».</p>
  <p class="muted"><b>Если HTTPS всё ещё «Не защищено»:</b> полностью закройте
    Chrome (уберите из списка задач) и откройте ссылку снова. Проверьте, что
    адрес начинается с <b>https://</b> и порт <b>47813</b>, а не 47814.</p>
  <div class="warn">
    <b>Важно: перенесите хранилище с компьютера.</b> Иначе на телефоне создастся
    отдельный пустой vault, и синхронизация будет выдавать ошибку. На компьютере:
    «Синхронизация» → «Показать QR» → <b>«Хранилище на новое устройство»</b>.
    На телефоне: «Синхронизация» → «Сканировать» → введите мастер-пароль
    компьютера.
  </div>
</div>
<div class="card">
  <b>3. Проверьте офлайн</b>
  <p class="muted">Включите авиарежим и откройте иконку qr-vault. Приложение должно запуститься.</p>
</div>
<p class="warn">Если сертификат не установить, браузер не даст камеру и service worker, и офлайн-режим не заработает.</p>
</main></body></html>`;
}

function diagPage() {
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>qr-vault — диагностика</title>
<style>
:root{color-scheme:dark}body{margin:0;background:#0f1115;color:#e7e9ee;font:16px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.55}
main{max-width:600px;margin:0 auto;padding:24px}h1{font-size:24px;margin:0 0 8px}.muted{color:#9aa3b2}
.card{background:#171a21;border:1px solid #262b36;border-radius:14px;padding:16px;margin:14px 0}
pre{white-space:pre-wrap;word-break:break-word;background:#0b0d12;border:1px solid #262b36;border-radius:10px;padding:12px;font-size:12.5px}
a.button{display:inline-block;background:#5b8cff;color:#fff;text-decoration:none;border-radius:10px;padding:10px 14px;margin:4px 6px 4px 0;font-weight:600}
.warn{background:#2a2213;border:1px solid #5c4a1f;border-radius:10px;padding:12px;color:#f0d9a8}
.mono{font-family:ui-monospace,Consolas,monospace;word-break:break-all;font-size:12.5px}
</style></head>
<body><main>
<h1>Диагностика qr-vault</h1>
<p class="muted">Откройте эту страницу на телефоне по HTTP. Она проверит сеть и HTTPS, не трогая пароли.</p>

<div class="card">
  <b>Сервер</b>
  <div class="mono">IP: ${IPS.join(', ') || '—'}</div>
  <div class="mono">HTTP: ${HTTP_PORT} · HTTPS: ${HTTPS_PORT}</div>
  <div class="mono">CA: ${tls.fingerprint}</div>
</div>

<div class="card">
  <b>Проверка</b>
  <pre id="out">Проверяем…</pre>
  <button onclick="location.reload()">Повторить</button>
</div>

<div class="card">
  <b>Ссылки</b><br>
  <a class="button" href="http://${PRIMARY_IP}:${HTTP_PORT}/install">Установка / сертификат</a>
  <a class="button" href="${HTTPS_ORIGIN}/">Открыть HTTPS-приложение</a>
</div>

<div class="warn">
  Не очищайте «данные сайта» в Chrome — это удалит IndexedDB с паролями.
  Если иконка на главном экране висит, откройте HTTPS-ссылку в обычной вкладке
  Chrome. Если она открывается — удалите старую иконку и добавьте заново:
  данные останутся, потому что origin не меняется.
</div>

<div class="card">
  <b>Если ничего не открывается</b>
  <p class="muted">Проверьте, что телефон в той же Wi-Fi, выключен VPN и мобильные
  данные не перехватывают трафик. Android часто уводит запросы в мобильную сеть,
  если Wi-Fi без интернета.</p>
</div>

<script>
const out = document.getElementById('out');
const lines = [];
function log(...args) { lines.push(args.map(String).join(' ')); out.textContent = lines.join('\\n'); }
log('origin:', location.origin);
log('online:', navigator.onLine);
if (navigator.connection) log('connection:', navigator.connection.effectiveType || '?', navigator.connection.type || '');
log('userAgent:', navigator.userAgent);

(async () => {
  try {
    const started = performance.now();
    const r = await fetch('/api/info', { cache: 'no-store' });
    log('HTTP API:', r.status, Math.round(performance.now() - started) + 'ms');
  } catch (e) {
    log('HTTP API: FAIL', e.name, e.message);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const started = performance.now();
    const r = await fetch('${HTTPS_ORIGIN}/api/info', {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);
    log('HTTPS:', r.type, 'OK', Math.round(performance.now() - started) + 'ms');
  } catch (e) {
    log('HTTPS: FAIL', e.name, e.message);
    log('→ скорее всего сертификат не установлен как CA или не тот адрес/сеть');
  }
})();
</script>
</main></body></html>`;
}

function requestHandler(kind) {
  return (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname === '/diag') {
      securityHeaders(res);
      send(res, 200, 'text/html; charset=utf-8', diagPage());
      return;
    }

    if (url.pathname === '/api/shutdown') {
      const remote = req.socket.remoteAddress ?? '';
      const loopback =
        remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
      if (req.method !== 'POST' || !loopback || req.headers['x-shutdown-token'] !== SHUTDOWN_TOKEN) {
        send(res, 403, 'text/plain; charset=utf-8', 'forbidden');
        return;
      }
      res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end('{"ok":true}');
      setTimeout(() => void shutdown('api'), 50);
      return;
    }

    if (url.pathname === '/api/info') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': HTTPS_ORIGIN,
      });
      res.end(infoPayload());
      return;
    }

    if (kind === 'http') {
      if (url.pathname === '/ca.crt') {
        // DER is the most compatible format for the Android CA installer.
        const der = Buffer.from(
          forge.asn1.toDer(forge.pki.certificateToAsn1(tls.ca.cert)).getBytes(),
          'binary',
        );
        res.writeHead(200, {
          'Content-Type': 'application/x-x509-ca-cert',
          'Content-Disposition': 'attachment; filename="qr-vault-ca.crt"',
          'Cache-Control': 'no-store',
        });
        res.end(der);
        return;
      }
      if (url.pathname === '/ca.pem') {
        res.writeHead(200, {
          'Content-Type': 'application/x-pem-file',
          'Content-Disposition': 'attachment; filename="qr-vault-ca.pem"',
          'Cache-Control': 'no-store',
        });
        res.end(tls.caPem);
        return;
      }
      if (url.pathname === '/install') {
        securityHeaders(res);
        send(res, 200, 'text/html; charset=utf-8', installPage());
        return;
      }
    }

    serveStatic(req, res);
  };
}

const httpServer = createHttpServer(requestHandler('http'));
const httpsServer = createHttpsServer(
  {
    key: forge.pki.privateKeyToPem(tls.leaf.key),
    // Send the full chain: leaf + local root. Some clients need the root here.
    cert: `${forge.pki.certificateToPem(tls.leaf.cert)}${forge.pki.certificateToPem(tls.ca.cert)}`,
  },
  requestHandler('https'),
);

let shuttingDown = false;

async function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nОстановка qr-vault (${reason})...`);

  const closeServer = (server, name) =>
    new Promise((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        console.log(`${name} закрыт.`);
        resolve();
      };
      const timer = setTimeout(() => {
        server.closeAllConnections?.();
        done();
      }, 2_000);
      server.close(done);
      server.closeIdleConnections?.();
    });

  await Promise.all([
    closeServer(httpServer, 'HTTP 47814'),
    closeServer(httpsServer, 'HTTPS 47813'),
  ]);

  if (controlFilesWritten) {
    try {
      rmSync(join(DATA, 'host.pid'), { force: true });
      rmSync(join(DATA, 'shutdown.token'), { force: true });
    } catch {
      // ignore
    }
  }

  console.log('Порты 47813 и 47814 свободны. Выход.');
  process.exit(0);
}

function fail(error) {
  if (controlFilesWritten) {
    try {
      rmSync(join(DATA, 'host.pid'), { force: true });
      rmSync(join(DATA, 'shutdown.token'), { force: true });
    } catch {
      // ignore
    }
  }
  if (error?.code === 'EADDRINUSE') {
    console.error(`Порт занят: ${error.port}. Освободите его и запустите снова.`);
  } else {
    console.error(error);
  }
  process.exit(1);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGHUP', () => void shutdown('SIGHUP'));
process.on('uncaughtException', (error) => {
  console.error('Необработанная ошибка:', error);
  void shutdown('error');
});
process.on('unhandledRejection', (error) => {
  console.error('Необработанный promise:', error);
  void shutdown('error');
});

httpServer.on('error', fail);
httpsServer.on('error', fail);

function afterListen() {
  if (httpServer.listening && httpsServer.listening) writeControlFiles();
}

httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
  console.log(`HTTP bootstrap: http://${PRIMARY_IP}:${HTTP_PORT}/install`);
  console.log(`Desktop (localhost): http://localhost:${HTTP_PORT}/`);
  afterListen();
});

httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
  console.log(`HTTPS app: ${HTTPS_ORIGIN}/`);
  console.log(`CA fingerprint: ${tls.fingerprint}`);
  if (IPS.length === 0) console.warn('LAN IPv4 не найден: телефон не сможет подключиться.');
  afterListen();
});
