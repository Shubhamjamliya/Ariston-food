import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

function readJsonBody(req, limitBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function openNativeWindowsFolderPicker() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, message: 'Native dev folder picker is available on Windows dev machines only.' });
      return;
    }
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$f = New-Object System.Windows.Forms.Form',
      '$f.TopMost = $true',
      '$f.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$d.Description = "Select folder to save Bill & KOT PDFs"',
      '$d.ShowNewFolderButton = $true',
      'if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }',
    ].join('; ');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', psScript],
      { timeout: 120000 },
      (err, stdout) => {
        if (err) {
          resolve({ ok: false, message: err.message || 'Could not open folder picker' });
          return;
        }
        const selected = String(stdout || '').trim();
        if (!selected) {
          resolve({ ok: false, cancelled: true, message: 'Folder selection cancelled' });
          return;
        }
        resolve({ ok: true, folderPath: selected });
      },
    );
  });
}

/**
 * Dev-only Vite middleware enabling browsers like Brave (where File System Access API
 * is disabled by default) to select a local Windows folder and write 80mm KOT PDFs directly.
 */
export default function localPrinterDevPlugin() {
  return {
    name: 'local-thermal-printer-dev',
    configureServer(server) {
      server.middlewares.use('/__local-printer/pick-folder', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        const result = await openNativeWindowsFolderPicker();
        sendJson(res, 200, result);
      });

      server.middlewares.use('/__local-printer/save-pdf', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const body = await readJsonBody(req);
          const folderPath = String(body?.folderPath || '').trim();
          const rawName = String(body?.fileName || '').trim();
          const base64 = String(body?.base64 || '').trim();
          const safeName = path.basename(rawName);
          if (!folderPath || !base64 || !/^[a-zA-Z0-9._-]+\.pdf$/i.test(safeName)) {
            sendJson(res, 400, { ok: false, message: 'Invalid folderPath, fileName, or PDF payload' });
            return;
          }
          if (!fs.existsSync(folderPath) || !fs.statSync(folderPath).isDirectory()) {
            sendJson(res, 400, { ok: false, message: 'Selected folder does not exist on disk' });
            return;
          }
          const fullPath = path.join(folderPath, safeName);
          fs.writeFileSync(fullPath, Buffer.from(base64, 'base64'));
          sendJson(res, 200, { ok: true, fullPath, fileName: safeName });
        } catch (err) {
          sendJson(res, 500, { ok: false, message: err?.message || 'Failed saving PDF' });
        }
      });
    },
  };
}
