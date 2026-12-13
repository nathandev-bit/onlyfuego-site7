import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import app from './app.js';
import { initializeDatabase } from './db.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const httpServer = http.createServer(app);

async function start() {
  await initializeDatabase();
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(root, 'dist'), { maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
  } else {
    const vite = await createViteServer({
      configFile: path.join(root, 'vite.config.js'),
      server: { middlewareMode: true, hmr: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }
  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => console.log(`Rosa Exclusiva listening on ${port}`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((error) => {
    console.error('startup_failed', error.message);
    process.exit(1);
  });
}
