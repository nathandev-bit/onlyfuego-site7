import app from './app.js';
import { initializeDatabase } from './db.js';

let databaseReady;

export default async function handler(req, res) {
  try {
    if (!databaseReady) {
      databaseReady = initializeDatabase().catch((error) => {
        databaseReady = undefined;
        throw error;
      });
    }
    await databaseReady;
  } catch (error) {
    console.error('vercel_database_initialization_failed', error.message);
    res.setHeader('Cache-Control', 'no-store');
    const payload = {
      error: 'database_unavailable',
      message: 'Banco de dados indisponível. Confira a conexão com o banco.',
    };
    if (typeof res.status === 'function' && typeof res.json === 'function') return res.status(503).json(payload);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify(payload));
  }
  return app(req, res);
}
