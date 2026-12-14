import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { apiApp } from './src/server/apiApp.ts';
import { storage } from './src/server/storage.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const flagIdx = process.argv.findIndex((arg) => arg === '--port' || arg.startsWith('--port='));
  if (flagIdx !== -1) {
    const raw = process.argv[flagIdx].startsWith('--port=')
      ? process.argv[flagIdx].slice('--port='.length)
      : process.argv[flagIdx + 1];
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
      return parsed;
    }
  }
  return 3000;
}

const app = express();
app.set('trust proxy', 1);
const PORT = resolveServerPort();

app.use(apiApp);

setInterval(() => {
  void storage
    .runLocked(() => {
      storage.processScheduledAccruals();
    })
    .catch((err) => {
      console.error('Scheduled accrual tick error:', err);
    });
}, 30 * 60 * 1000);

app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
  const filePath = path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=300');
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
    return;
  }
  res.status(404).json({ error: 'assetlinks.json not found' });
});

app.get('/.well-known/apple-app-site-association', (_req: Request, res: Response) => {
  const filePath = path.resolve(__dirname, 'public', '.well-known', 'apple-app-site-association');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=300');
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
    return;
  }
  res.status(404).json({ error: 'apple-app-site-association not found' });
});

app.get('/app.apk', (_req: Request, res: Response) => {
  const candidates = [
    path.resolve(__dirname, 'public', 'app.apk'),
    path.resolve(__dirname, 'dist', 'app.apk'),
  ];
  const apkPath = candidates.find((p) => fs.existsSync(p));
  if (!apkPath) {
    res.status(404).json({ error: 'Android APK binary not yet hosted at /public/app.apk.' });
    return;
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="Aethelgard.apk"');
  res.sendFile(apkPath);
});

async function startServer() {
  await storage.ensureReady();

  const distPath = path.resolve(__dirname, 'dist');
  const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));
  const isRunningViaTsx = process.execArgv.some((arg) => arg.includes('tsx'));
  const shouldAttemptVite = process.env.NODE_ENV !== 'production' && (isRunningViaTsx || !hasDistBuild);
  let usingVite = false;

  if (shouldAttemptVite) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'spa',
        plugins: [
          {
            name: 'disable-hmr-websocket',
            transform(code, id) {
              if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
                return code
                  .replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR disabled: WebSocket connection skipped */'
                  )
                  .replace(
                    'else throw new SendBeforeConnectError("send was called before connect");',
                    'else return;'
                  );
              }
            },
          },
        ],
      });
      app.use((req: Request, res: Response, next: NextFunction) => {
        if (
          req.url.startsWith('/src/') ||
          req.url === '/' ||
          req.url.endsWith('.html') ||
          req.url.includes('sw.js') ||
          req.url.endsWith('manifest.json')
        ) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
        next();
      });
      app.use(vite.middlewares);
      app.use('*', async (req: Request, res: Response, next: NextFunction) => {
        const url = req.originalUrl;
        if (req.path.startsWith('/api/') || req.path.startsWith('/assets/') || /\.[a-zA-Z0-9]{1,8}$/.test(req.path)) {
          res.status(404).end();
          return;
        }
        try {
          const indexHtmlPath = path.resolve(__dirname, 'index.html');
          let template = fs.readFileSync(indexHtmlPath, 'utf-8');
          template = await vite.transformIndexHtml(url, template);
          res
            .status(200)
            .set({
              'Content-Type': 'text/html',
              'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            })
            .end(template);
        } catch (e) {
          vite.ssrFixStacktrace(e as Error);
          next(e);
        }
      });
      usingVite = true;
    } catch (viteErr) {
      if (!hasDistBuild) {
        throw viteErr;
      }
      console.error('Vite middleware unavailable, serving prebuilt dist bundle:', viteErr);
    }
  }

  if (!usingVite) {
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.json')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/assets/') ||
        /\.[a-zA-Z0-9]{1,8}$/.test(req.path)
      ) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aethelgard Capital Platform active on port ${PORT}`);
  });
}

startServer();
