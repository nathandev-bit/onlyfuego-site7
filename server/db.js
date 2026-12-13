import mysql from 'mysql2/promise';
import { DEFAULT_PLANS } from '../shared/catalog.js';

let pool;

function getConnectionConfig() {
  if (process.env.DATABASE_URL) {
    let url;
    try {
      url = new URL(process.env.DATABASE_URL);
    } catch {
      throw new Error('DATABASE_URL precisa ser uma URI MySQL válida.');
    }
    if (url.protocol !== 'mysql:') {
      throw new Error('DATABASE_URL precisa usar o protocolo mysql://.');
    }

    let ssl;
    if (url.searchParams.has('ssl')) {
      const sslValue = url.searchParams.get('ssl');
      try {
        ssl = JSON.parse(sslValue);
      } catch {
        ssl = sslValue;
      }
    } else if (
      url.searchParams.get('sslaccept') === 'strict' ||
      /(^|\.)tidbcloud\.com$/i.test(url.hostname)
    ) {
      ssl = { rejectUnauthorized: true };
    }

    return {
      host: url.hostname,
      port: Number(url.port || process.env.TIDB_PORT || 3306),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.replace(/^\/+/, '')),
      ...(ssl ? { ssl } : {}),
    };
  }

  if (process.env.TIDB_HOST) {
    const required = ['TIDB_USER', 'TIDB_PASSWORD', 'TIDB_DATABASE'];
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length) {
      throw new Error(`Variáveis TiDB ausentes: ${missing.join(', ')}.`);
    }
    return {
      host: process.env.TIDB_HOST,
      port: Number(process.env.TIDB_PORT || 4000),
      user: process.env.TIDB_USER,
      password: process.env.TIDB_PASSWORD,
      database: process.env.TIDB_DATABASE,
      ssl: { rejectUnauthorized: true },
    };
  }

  throw new Error('Configure DATABASE_URL ou as variáveis TIDB_* da integração.');
}

export function getPool() {
  if (pool) return pool;
  pool = mysql.createPool({
    ...getConnectionConfig(),
    waitForConnections: true,
    connectionLimit: Math.max(1, Math.min(6, Number(process.env.DB_CONNECTION_LIMIT || 3))),
    maxIdle: 1,
    idleTimeout: 240000,
    queueLimit: 0,
    enableKeepAlive: true,
  });
  return pool;
}

export async function initializeDatabase() {
  const db = getPool();
  await db.query(`CREATE TABLE IF NOT EXISTS checkout_settings (
    setting_key VARCHAR(80) NOT NULL PRIMARY KEY,
    setting_value LONGTEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS checkout_plans (
    plan_id VARCHAR(40) NOT NULL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    description VARCHAR(500) NOT NULL,
    price_cents INT UNSIGNED NOT NULL,
    duration_days SMALLINT UNSIGNED NOT NULL,
    benefits_json LONGTEXT NOT NULL,
    badge VARCHAR(80) NOT NULL DEFAULT '',
    accent VARCHAR(20) NOT NULL DEFAULT 'pink',
    active TINYINT(1) NOT NULL DEFAULT 1,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS checkout_orders (
    order_id CHAR(36) NOT NULL PRIMARY KEY,
    access_token_hash CHAR(64) NOT NULL,
    plan_id VARCHAR(40) NOT NULL,
    plan_name VARCHAR(120) NOT NULL,
    price_cents INT UNSIGNED NOT NULL,
    duration_days SMALLINT UNSIGNED NOT NULL,
    buyer_name VARCHAR(160) NOT NULL,
    buyer_email VARCHAR(254) NOT NULL,
    pix_key_email VARCHAR(254) NOT NULL,
    status ENUM('pending','paid','expired','cancelled') NOT NULL DEFAULT 'pending',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    confirmed_at DATETIME NULL,
    access_expires_at DATETIME NULL,
    KEY checkout_orders_status_created (status, created_at),
    KEY checkout_orders_buyer_email (buyer_email)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS checkout_registrations (
    registration_id CHAR(36) NOT NULL PRIMARY KEY,
    order_id CHAR(36) NULL,
    plan_id VARCHAR(40) NOT NULL,
    plan_name VARCHAR(120) NOT NULL,
    buyer_name VARCHAR(160) NOT NULL,
    buyer_email VARCHAR(254) NOT NULL,
    buyer_birth_date DATE NULL,
    source ENUM('interest','order') NOT NULL DEFAULT 'interest',
    privacy_acknowledged_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY checkout_registrations_order_id (order_id),
    KEY checkout_registrations_created (created_at),
    KEY checkout_registrations_buyer_email (buyer_email)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS admin_sessions (
    session_hash CHAR(64) NOT NULL PRIMARY KEY,
    email VARCHAR(254) NOT NULL,
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY admin_sessions_expiry (expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS admin_withdrawals (
    withdrawal_id CHAR(36) NOT NULL PRIMARY KEY,
    amount_cents INT UNSIGNED NOT NULL,
    pix_key VARCHAR(254) NOT NULL,
    note VARCHAR(500) NOT NULL DEFAULT '',
    status ENUM('pending','paid','cancelled') NOT NULL DEFAULT 'pending',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    paid_at DATETIME NULL,
    cancelled_at DATETIME NULL,
    KEY admin_withdrawals_status_created (status, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

  await db.query(`INSERT IGNORE INTO checkout_registrations
    (registration_id, order_id, plan_id, plan_name, buyer_name, buyer_email, buyer_birth_date, source, privacy_acknowledged_at, created_at)
    SELECT order_id, order_id, plan_id, plan_name, buyer_name, buyer_email, NULL, 'order', NULL, created_at
    FROM checkout_orders`);

  const [existingPlans] = await db.query('SELECT COUNT(*) AS total FROM checkout_plans');
  if (Number(existingPlans[0].total) === 0) {
    for (const plan of DEFAULT_PLANS) {
      await db.execute(
        `INSERT IGNORE INTO checkout_plans
          (plan_id, name, description, price_cents, duration_days, benefits_json, badge, accent, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [plan.id, plan.name, plan.description, plan.priceCents, plan.durationDays,
          JSON.stringify(plan.benefits), plan.badge, plan.accent, plan.active ? 1 : 0],
      );
    }
  }

  const initialPixEmail = (process.env.PIX_KEY_EMAIL || '').trim();
  await db.execute(`INSERT IGNORE INTO checkout_settings (setting_key, setting_value) VALUES ('pix_key_email', ?)`, [initialPixEmail]);
  if (initialPixEmail) {
    await db.execute(`UPDATE checkout_settings SET setting_value = ? WHERE setting_key = 'pix_key_email' AND setting_value = ''`, [initialPixEmail]);
  }
  // Migrate the original seed labels once without changing plan prices or descriptions.
  await db.execute(`UPDATE checkout_plans SET badge = '', accent = 'magenta' WHERE plan_id = 'vip' AND badge = 'MAIS ESCOLHIDO'`);
  await db.execute(`UPDATE checkout_plans SET badge = 'MAIS ESCOLHIDO', accent = 'gold' WHERE plan_id = 'premium' AND badge IN ('MAIS COMPLETO', 'MAIS ESCOLHIDO')`);
  await db.execute(
    `INSERT IGNORE INTO checkout_settings (setting_key, setting_value) VALUES ('content_note', ?)`,
    ['A área de conteúdo está pronta para receber os materiais do responsável.'],
  );
  return db;
}
