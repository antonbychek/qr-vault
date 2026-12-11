import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'portable');
const dist = join(root, 'dist');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html не найден. Сначала выполните: npm run build');
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

cpSync(dist, join(out, 'dist'), { recursive: true });
cpSync(join(root, 'server'), join(out, 'server'), { recursive: true });
cpSync(join(root, 'node_modules', 'node-forge'), join(out, 'node_modules', 'node-forge'), {
  recursive: true,
});
cpSync(process.execPath, join(out, 'node.exe'));

writeFileSync(
  join(out, 'qr-vault.cmd'),
  `@echo off
setlocal
cd /d "%~dp0"
if not exist "dist\\index.html" (
  echo dist\\index.html not found
  pause
  exit /b 1
)
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:47814/'"
"%~dp0node.exe" "%~dp0server\\host.mjs"
`,
);

writeFileSync(
  join(out, 'README.txt'),
  `qr-vault portable
================

1. Запустите qr-vault.cmd
2. Откроется http://localhost:47814/
3. Для телефона: откройте http://<LAN-IP>:47814/install
   (IP показан в окне консоли) и следуйте инструкции.

Папка .host создастся рядом при первом запуске: там локальный CA.
Не копируйте .host на другие компьютеры без необходимости.

Данные хранятся в браузере (IndexedDB) на этом компьютере.
Для переноса используйте экспорт vault.qrv или синхронизацию.
`,
);

console.log(`portable/ готов: ${out}`);
