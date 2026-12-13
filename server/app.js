import crypto from 'node:crypto';
import express from 'express';
import { getPool } from './db.js';
import { DEFAULT_PLANS, isAtLeast18 } from '../shared/catalog.js';

const app = express();
const appCookie = 'rosa_admin_session';
const loginFailures = new Map();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = crypto.createHash('sha256').update(a).digest();
  const right = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => {
    const index = part.indexOf('=');
    if (index < 0) return ['', ''];
    const key = part.slice(0, index).trim();
    try { return [key, decodeURIComponent(part.slice(index + 1).trim())]; }
    catch { return [key, '']; }
  }).filter(([key]) => key));
}

function setCookie(res, name, value, { maxAge = 3600, sameSite = 'Lax' } = {}) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly${secure}; SameSite=${sameSite}; Max-Age=${maxAge}`);
}

function clearCookie(res, name, sameSite = 'Lax') {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=; Path=/; HttpOnly${secure}; SameSite=${sameSite}; Max-Age=0`);
}

function allowedOrigin(origin, req) {
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin) return false;
    const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const protocol = (req.get('x-forwarded-proto') || req.protocol || '').split(',')[0].trim();
    const requestOrigin = host ? `${protocol}://${host}` : '';
    if (parsed.origin === requestOrigin && (protocol === 'https' || (protocol === 'http' && ['localhost', '127.0.0.1'].includes(parsed.hostname)))) return true;
    return (process.env.APP_ALLOWED_ORIGINS || '').split(',').map((item) => item.trim()).includes(parsed.origin);
  } catch { return false; }
}

function requireJsonOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin || !allowedOrigin(origin, req) || !req.is('application/json')) {
    return res.status(403).json({ error: 'origin_rejected', message: 'Origem da solicitação não autorizada.' });
  }
  next();
}

async function loadPlans(db = getPool(), includeInactive = false) {
  const [rows] = await db.query(`SELECT plan_id, name, description, price_cents, duration_days, benefits_json, badge, accent, active
    FROM checkout_plans ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY FIELD(plan_id, 'inicial', 'vip', 'premium')`);
  return rows.map((row) => ({
    id: row.plan_id,
    name: row.name,
    description: row.description,
    priceCents: Number(row.price_cents),
    durationDays: Number(row.duration_days),
    benefits: JSON.parse(row.benefits_json || '[]'),
    badge: row.badge,
    accent: row.accent,
    active: Boolean(row.active),
  }));
}

async function setting(key, db = getPool()) {
  const [rows] = await db.execute('SELECT setting_value FROM checkout_settings WHERE setting_key = ?', [key]);
  return rows[0]?.setting_value || '';
}

function emailIsValid(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function birthDateIsValid(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isAtLeast18(value);
}

app.get('/api/health', async (_req, res) => {
  try {
    await getPool().query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false, message: 'Banco de dados indisponível.' });
  }
});

app.get('/api/checkout/config', async (_req, res) => {
  try {
    const db = getPool();
    const [plans, pixKeyEmail] = await Promise.all([loadPlans(db), setting('pix_key_email', db)]);
    res.set('Cache-Control', 'no-store');
    res.json({ plans, pixKeyEmail, paymentMode: 'static_pix_manual_confirmation' });
  } catch (error) {
    console.error('checkout_config_failed', error.message);
    res.status(503).json({ error: 'checkout_unavailable', message: 'O checkout está temporariamente indisponível.' });
  }
});

app.post('/api/orders', requireJsonOrigin, async (req, res) => {
  const planId = String(req.body?.planId || '');
  const buyerName = String(req.body?.name || '').trim();
  const buyerEmail = String(req.body?.email || '').trim().toLowerCase();
  const birthDate = req.body?.birthDate;
  if (buyerName.length < 2 || buyerName.length > 160 || !emailIsValid(buyerEmail)) {
    return res.status(400).json({ error: 'invalid_buyer', message: 'Informe seu nome e um e-mail válido.' });
  }
  if (!birthDateIsValid(birthDate)) {
    return res.status(400).json({ error: 'age_restricted', message: 'É necessário ter 18 anos ou mais para continuar.' });
  }
  if (req.body?.privacyAccepted !== true) {
    return res.status(400).json({ error: 'privacy_acknowledgement_required', message: 'Confirme o aviso sobre o armazenamento dos dados para continuar.' });
  }

  try {
    const db = getPool();
    const plans = await loadPlans(db);
    const plan = plans.find((item) => item.id === planId);
    if (!plan) return res.status(400).json({ error: 'invalid_plan', message: 'Escolha um plano ativo.' });
    const pixKeyEmail = await setting('pix_key_email', db);
    if (!pixKeyEmail) {
      const registrationId = crypto.randomUUID();
      await db.execute(
        `INSERT INTO checkout_registrations
          (registration_id, plan_id, plan_name, buyer_name, buyer_email, buyer_birth_date, source, privacy_acknowledged_at)
         VALUES (?, ?, ?, ?, ?, ?, 'interest', UTC_TIMESTAMP())`,
        [registrationId, plan.id, plan.name, buyerName, buyerEmail, birthDate],
      );
      res.set('Cache-Control', 'no-store');
      return res.status(201).json({ registrationOnly: true, registrationId, status: 'interest' });
    }
    if (!emailIsValid(pixKeyEmail)) {
      return res.status(409).json({ error: 'pix_not_configured', message: 'A chave PIX por e-mail ainda não foi cadastrada pelo responsável.' });
    }

    const orderId = crypto.randomUUID();
    const registrationId = crypto.randomUUID();
    const accessToken = crypto.randomBytes(32).toString('base64url');
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        `INSERT INTO checkout_orders
          (order_id, access_token_hash, plan_id, plan_name, price_cents, duration_days, buyer_name, buyer_email, pix_key_email, status, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 48 HOUR))`,
        [orderId, sha256(accessToken), plan.id, plan.name, plan.priceCents, plan.durationDays, buyerName, buyerEmail, pixKeyEmail],
      );
      await connection.execute(
        `INSERT INTO checkout_registrations
          (registration_id, order_id, plan_id, plan_name, buyer_name, buyer_email, buyer_birth_date, source, privacy_acknowledged_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'order', UTC_TIMESTAMP())`,
        [registrationId, orderId, plan.id, plan.name, buyerName, buyerEmail, birthDate],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    res.status(201).json({
      orderId,
      registrationId,
      accessToken,
      status: 'pending',
      plan: { id: plan.id, name: plan.name, priceCents: plan.priceCents, durationDays: plan.durationDays },
      pixKeyEmail,
      instructions: 'Copie a chave PIX e pague o valor exato. A confirmação será feita manualmente após a conferência do recebimento.',
    });
  } catch (error) {
    console.error('order_create_failed', error.message);
    res.status(503).json({ error: 'order_create_failed', message: 'Não foi possível registrar o pedido agora.' });
  }
});

async function getOrderForToken(orderId, token) {
  if (!token || typeof token !== 'string' || token.length > 128) return null;
  const [rows] = await getPool().execute('SELECT * FROM checkout_orders WHERE order_id = ? LIMIT 1', [orderId]);
  const order = rows[0];
  if (!order || !safeEqual(order.access_token_hash, sha256(token))) return null;
  return order;
}

app.get('/api/orders/:orderId', async (req, res) => {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
  try {
    const order = await getOrderForToken(req.params.orderId, token);
    if (!order) return res.status(404).json({ error: 'order_not_found' });
    let status = order.status;
    if (status === 'pending' && new Date(order.expires_at).getTime() <= Date.now()) status = 'expired';
    res.set('Cache-Control', 'no-store');
    res.json({
      orderId: order.order_id,
      status,
      planName: order.plan_name,
      priceCents: Number(order.price_cents),
      durationDays: Number(order.duration_days),
      createdAt: order.created_at,
      expiresAt: order.expires_at,
      accessExpiresAt: order.access_expires_at,
    });
  } catch (error) {
    console.error('order_status_failed', error.message);
    res.status(503).json({ error: 'order_status_unavailable' });
  }
});

app.get('/api/access', async (req, res) => {
  const orderId = String(req.query.orderId || '');
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
  try {
    const order = await getOrderForToken(orderId, token);
    if (!order || order.status !== 'paid' || !order.access_expires_at || new Date(order.access_expires_at).getTime() <= Date.now()) {
      return res.status(403).json({ active: false, message: 'A assinatura ainda não está confirmada ou já expirou.' });
    }
    res.set('Cache-Control', 'no-store');
    res.json({ active: true, planName: order.plan_name, accessExpiresAt: order.access_expires_at, contentItems: [] });
  } catch (error) {
    console.error('access_check_failed', error.message);
    res.status(503).json({ error: 'access_check_unavailable' });
  }
});

async function adminSession(req) {
  if (!process.env.APP_ADMIN_EMAIL || !process.env.APP_ADMIN_PASSWORD) return null;
  const sessionId = parseCookies(req.headers.cookie)[appCookie];
  if (!sessionId || sessionId.length > 128) return null;
  const [rows] = await getPool().execute(
    'SELECT email FROM admin_sessions WHERE session_hash = ? AND expires_at > UTC_TIMESTAMP() LIMIT 1',
    [sha256(sessionId)],
  );
  const email = rows[0]?.email || '';
  return email.toLowerCase() === process.env.APP_ADMIN_EMAIL.trim().toLowerCase() ? email : null;
}

async function requireAdmin(req, res, next) {
  if (!process.env.APP_ADMIN_EMAIL || !process.env.APP_ADMIN_PASSWORD) {
    return res.status(503).json({ error: 'admin_auth_unconfigured', message: 'Configure APP_ADMIN_EMAIL e APP_ADMIN_PASSWORD nas variáveis de ambiente da Vercel.' });
  }
  try {
    const email = await adminSession(req);
    if (!email) return res.status(401).json({ error: 'admin_login_required' });
    req.adminEmail = email;
    next();
  } catch (error) {
    console.error('admin_session_failed', error.message);
    res.status(503).json({ error: 'admin_unavailable' });
  }
}

function loginRateLimited(req) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  let entry = loginFailures.get(key);
  if (!entry || now - entry.startedAt > 15 * 60 * 1000) entry = { startedAt: now, count: 0 };
  entry.count += 1;
  loginFailures.set(key, entry);
  if (loginFailures.size > 5000) {
    for (const [ip, value] of loginFailures) if (now - value.startedAt > 15 * 60 * 1000) loginFailures.delete(ip);
  }
  return entry.count > 8;
}

app.post('/api/admin/login', requireJsonOrigin, async (req, res) => {
  const adminEmail = String(process.env.APP_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.APP_ADMIN_PASSWORD || '';
  if (!adminEmail || !adminPassword) {
    return res.status(503).json({ error: 'admin_auth_unconfigured', message: 'Configure APP_ADMIN_EMAIL e APP_ADMIN_PASSWORD nas variáveis de ambiente da Vercel.' });
  }
  if (loginRateLimited(req)) return res.status(429).json({ error: 'login_rate_limited', message: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' });
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = typeof req.body?.password === 'string' && req.body.password.length <= 1024 ? req.body.password : '';
  if (!safeEqual(email, adminEmail) || !safeEqual(password, adminPassword)) {
    return res.status(401).json({ error: 'admin_login_invalid', message: 'E-mail ou senha incorretos.' });
  }
  try {
    const sessionId = crypto.randomBytes(32).toString('base64url');
    await getPool().execute(
      'INSERT INTO admin_sessions (session_hash, email, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 8 HOUR))',
      [sha256(sessionId), adminEmail],
    );
    loginFailures.delete(req.ip || 'unknown');
    setCookie(res, appCookie, sessionId, { maxAge: 28800, sameSite: 'Lax' });
    res.set('Cache-Control', 'no-store');
    res.json({ authenticated: true, email: adminEmail });
  } catch (error) {
    console.error('admin_login_failed', error.message);
    res.status(503).json({ error: 'admin_login_unavailable', message: 'Não foi possível entrar no painel agora.' });
  }
});

app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ authenticated: true, email: req.adminEmail }));

app.post('/api/admin/logout', requireJsonOrigin, requireAdmin, async (req, res) => {
  const sessionId = parseCookies(req.headers.cookie)[appCookie];
  await getPool().execute('DELETE FROM admin_sessions WHERE session_hash = ?', [sha256(sessionId)]);
  clearCookie(res, appCookie);
  res.json({ ok: true });
});

app.get('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    const db = getPool();
    if (req.query?.registrations === '1') {
      const parsedOffset = Number.parseInt(String(req.query.offset || '0'), 10);
      const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.min(1000000, parsedOffset)) : 0;
      const [registrations] = await db.execute(`SELECT registration_id, source, plan_name, buyer_name, buyer_email,
        DATE_FORMAT(buyer_birth_date, '%Y-%m-%d') AS buyer_birth_date, created_at
        FROM checkout_registrations ORDER BY created_at DESC, registration_id DESC LIMIT ? OFFSET ?`, [50, offset]);
      const [countRows] = await db.query('SELECT COUNT(*) AS total FROM checkout_registrations');
      res.set('Cache-Control', 'no-store');
      return res.json({ registrations, totalRegistrations: Number(countRows[0]?.total || 0), offset, limit: 50 });
    }
    const [plans, pixKeyEmail, contentNote] = await Promise.all([
      loadPlans(db, true), setting('pix_key_email', db), setting('content_note', db),
    ]);
    const [[orders], [revenueRows], [monthlyRows], [registrations], [registrationCountRows], [withdrawals], [withdrawalRows]] = await Promise.all([
      db.query(`SELECT order_id, plan_name, price_cents, duration_days, buyer_name, buyer_email, status,
        created_at, expires_at, confirmed_at, access_expires_at FROM checkout_orders ORDER BY created_at DESC LIMIT 100`),
      db.query(`SELECT
        COALESCE(SUM(CASE WHEN status = 'paid' THEN price_cents ELSE 0 END), 0) AS confirmed_revenue_cents,
        COALESCE(SUM(CASE WHEN status = 'paid' AND created_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01') THEN price_cents ELSE 0 END), 0) AS this_month_revenue_cents,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN price_cents ELSE 0 END), 0) AS pending_value_cents,
        COALESCE(SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_order_count,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_order_count
        FROM checkout_orders`),
      db.query(`SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, SUM(price_cents) AS revenue_cents
        FROM checkout_orders WHERE status = 'paid'
          AND created_at >= DATE_SUB(DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01'), INTERVAL 5 MONTH)
        GROUP BY DATE_FORMAT(created_at, '%Y-%m') ORDER BY month`),
      db.execute(`SELECT registration_id, source, plan_name, buyer_name, buyer_email,
        DATE_FORMAT(buyer_birth_date, '%Y-%m-%d') AS buyer_birth_date, created_at
        FROM checkout_registrations ORDER BY created_at DESC, registration_id DESC LIMIT 50`),
      db.query('SELECT COUNT(*) AS total FROM checkout_registrations'),
      db.query(`SELECT withdrawal_id, amount_cents, pix_key, note, status, created_at, paid_at, cancelled_at
        FROM admin_withdrawals ORDER BY created_at DESC LIMIT 100`),
      db.query(`SELECT
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END), 0) AS paid_withdrawal_cents,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN amount_cents ELSE 0 END), 0) AS reserved_withdrawal_cents
        FROM admin_withdrawals`),
    ]);
    const monthlyByKey = new Map(monthlyRows.map((row) => [row.month, Number(row.revenue_cents || 0)]));
    const now = new Date();
    const revenueByMonth = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + index, 1));
      const month = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
      return {
        month,
        label: new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }).format(date).replace('.', ''),
        revenueCents: monthlyByKey.get(month) || 0,
      };
    });
    const revenue = revenueRows[0] || {};
    const withdrawalTotals = withdrawalRows[0] || {};
    const paidWithdrawalCents = Number(withdrawalTotals.paid_withdrawal_cents || 0);
    const reservedWithdrawalCents = Number(withdrawalTotals.reserved_withdrawal_cents || 0);
    const confirmedRevenueCents = Number(revenue.confirmed_revenue_cents || 0);
    const dashboard = {
      registrationCount: Number(registrationCountRows[0]?.total || 0),
      confirmedRevenueCents,
      thisMonthRevenueCents: Number(revenue.this_month_revenue_cents || 0),
      pendingValueCents: Number(revenue.pending_value_cents || 0),
      paidOrderCount: Number(revenue.paid_order_count || 0),
      pendingOrderCount: Number(revenue.pending_order_count || 0),
      paidWithdrawalCents,
      reservedWithdrawalCents,
      availableBalanceCents: Math.max(0, confirmedRevenueCents - paidWithdrawalCents - reservedWithdrawalCents),
      revenueByMonth,
    };
    res.set('Cache-Control', 'no-store');
    res.json({ plans, pixKeyEmail, contentNote, orders, registrations, withdrawals, totalRegistrations: dashboard.registrationCount, dashboard });
  } catch (error) {
    console.error('admin_settings_failed', error.message);
    res.status(503).json({ error: 'admin_settings_unavailable' });
  }
});

app.put('/api/admin/settings', requireJsonOrigin, requireAdmin, async (req, res) => {
  const pixKeyEmail = String(req.body?.pixKeyEmail || '').trim().toLowerCase();
  const plans = req.body?.plans;
  if (pixKeyEmail && !emailIsValid(pixKeyEmail)) return res.status(400).json({ error: 'invalid_pix_email', message: 'A chave PIX deve ser um e-mail válido.' });
  if (!Array.isArray(plans) || plans.length !== DEFAULT_PLANS.length) return res.status(400).json({ error: 'invalid_plans' });
  const defaults = new Map(DEFAULT_PLANS.map((plan) => [plan.id, plan]));
  const normalized = [];
  for (const candidate of plans) {
    const template = defaults.get(candidate?.id);
    const name = String(candidate?.name || '').trim();
    const description = String(candidate?.description || '').trim();
    const priceCents = Number(candidate?.priceCents);
    const durationDays = Number(candidate?.durationDays);
    if (!template || !name || name.length > 120 || description.length > 500 || !Number.isInteger(priceCents) || priceCents < 100 || priceCents > 10000000 || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) {
      return res.status(400).json({ error: 'invalid_plan', message: 'Revise nome, preço e duração de cada plano.' });
    }
    normalized.push({ ...template, name, description, priceCents, durationDays, active: candidate.active !== false });
  }

  const db = getPool();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(`INSERT INTO checkout_settings (setting_key, setting_value) VALUES ('pix_key_email', ?)
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, [pixKeyEmail]);
    for (const plan of normalized) {
      await connection.execute(`UPDATE checkout_plans SET name = ?, description = ?, price_cents = ?, duration_days = ?, active = ? WHERE plan_id = ?`,
        [plan.name, plan.description, plan.priceCents, plan.durationDays, plan.active ? 1 : 0, plan.id]);
    }
    await connection.commit();
    res.json({ ok: true });
  } catch (error) {
    await connection.rollback();
    console.error('admin_settings_save_failed', error.message);
    res.status(503).json({ error: 'settings_save_failed' });
  } finally { connection.release(); }
});

app.post('/api/admin/withdrawals', requireJsonOrigin, requireAdmin, async (req, res) => {
  const amountCents = Number(req.body?.amountCents);
  const pixKey = typeof req.body?.pixKey === 'string' ? req.body.pixKey.trim() : '';
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  if (!Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 4294967295) {
    return res.status(400).json({ error: 'invalid_withdrawal_amount', message: 'Informe um valor de saque válido.' });
  }
  if (!pixKey || pixKey.length > 254 || /[\u0000-\u001f\u007f]/.test(pixKey)) {
    return res.status(400).json({ error: 'invalid_withdrawal_pix_key', message: 'Informe uma chave Pix de destino válida.' });
  }
  if (note.length > 500) return res.status(400).json({ error: 'invalid_withdrawal_note', message: 'A observação deve ter no máximo 500 caracteres.' });

  const db = getPool();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(`INSERT IGNORE INTO checkout_settings (setting_key, setting_value)
      VALUES ('withdrawal_balance_guard', '1')`);
    await connection.execute(`SELECT setting_value FROM checkout_settings
      WHERE setting_key = 'withdrawal_balance_guard' FOR UPDATE`);
    const [revenueRows] = await connection.query(`SELECT COALESCE(SUM(price_cents), 0) AS confirmed_revenue_cents
      FROM checkout_orders WHERE status = 'paid'`);
    const [withdrawalRows] = await connection.query(`SELECT COALESCE(SUM(amount_cents), 0) AS reserved_cents
      FROM admin_withdrawals WHERE status IN ('pending', 'paid')`);
    const confirmedCents = Number(revenueRows[0]?.confirmed_revenue_cents || 0);
    const reservedCents = Number(withdrawalRows[0]?.reserved_cents || 0);
    const availableCents = Math.max(0, confirmedCents - reservedCents);
    if (amountCents > availableCents) {
      await connection.rollback();
      return res.status(409).json({ error: 'withdrawal_exceeds_balance', message: 'O valor solicitado ultrapassa o saldo disponível.' });
    }
    const withdrawalId = crypto.randomUUID();
    await connection.execute(`INSERT INTO admin_withdrawals
      (withdrawal_id, amount_cents, pix_key, note, status)
      VALUES (?, ?, ?, ?, 'pending')`, [withdrawalId, amountCents, pixKey, note]);
    await connection.commit();
    res.set('Cache-Control', 'no-store');
    res.status(201).json({ ok: true, withdrawalId, status: 'pending' });
  } catch (error) {
    await connection.rollback();
    console.error('withdrawal_create_failed', error.message);
    res.status(503).json({ error: 'withdrawal_create_failed', message: 'Não foi possível registrar o saque agora.' });
  } finally { connection.release(); }
});

app.post('/api/admin/withdrawals/:withdrawalId/status', requireJsonOrigin, requireAdmin, async (req, res) => {
  const status = req.body?.status;
  if (!['paid', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: 'invalid_withdrawal_status', message: 'Status de saque inválido.' });
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(`INSERT IGNORE INTO checkout_settings (setting_key, setting_value)
      VALUES ('withdrawal_balance_guard', '1')`);
    await connection.execute(`SELECT setting_value FROM checkout_settings
      WHERE setting_key = 'withdrawal_balance_guard' FOR UPDATE`);
    const [rows] = await connection.execute(`SELECT status FROM admin_withdrawals
      WHERE withdrawal_id = ? FOR UPDATE`, [req.params.withdrawalId]);
    if (!rows[0]) {
      await connection.rollback();
      return res.status(404).json({ error: 'withdrawal_not_found', message: 'Saque não encontrado.' });
    }
    if (rows[0].status !== 'pending') {
      await connection.rollback();
      return res.status(409).json({ error: 'withdrawal_not_pending', message: 'Somente saques pendentes podem ser alterados.' });
    }
    if (status === 'paid') {
      await connection.execute(`UPDATE admin_withdrawals SET status = 'paid', paid_at = UTC_TIMESTAMP()
        WHERE withdrawal_id = ?`, [req.params.withdrawalId]);
    } else {
      await connection.execute(`UPDATE admin_withdrawals SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP()
        WHERE withdrawal_id = ?`, [req.params.withdrawalId]);
    }
    await connection.commit();
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, status });
  } catch (error) {
    await connection.rollback();
    console.error('withdrawal_status_failed', error.message);
    res.status(503).json({ error: 'withdrawal_status_failed', message: 'Não foi possível atualizar o saque agora.' });
  } finally { connection.release(); }
});

app.post('/api/admin/orders/:orderId/confirm', requireJsonOrigin, requireAdmin, async (req, res) => {
  const db = getPool();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT status, duration_days, expires_at FROM checkout_orders WHERE order_id = ? FOR UPDATE', [req.params.orderId]);
    const order = rows[0];
    if (!order) {
      await connection.rollback();
      return res.status(404).json({ error: 'order_not_found' });
    }
    if (order.status === 'paid') {
      await connection.commit();
      return res.json({ ok: true, status: 'paid', message: 'Este pedido já foi confirmado.' });
    }
    if (order.status !== 'pending' || new Date(order.expires_at).getTime() <= Date.now()) {
      await connection.rollback();
      return res.status(409).json({ error: 'order_not_pending', message: 'O pedido não está mais pendente.' });
    }
    await connection.execute(`UPDATE checkout_orders SET status = 'paid', confirmed_at = UTC_TIMESTAMP(),
      access_expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY) WHERE order_id = ?`, [Number(order.duration_days), req.params.orderId]);
    await connection.commit();
    res.json({ ok: true, status: 'paid' });
  } catch (error) {
    await connection.rollback();
    console.error('admin_order_confirm_failed', error.message);
    res.status(503).json({ error: 'order_confirm_failed' });
  } finally { connection.release(); }
});

app.use((error, _req, res, _next) => {
  console.error('http_request_failed', error.message);
  res.status(500).json({ error: 'internal_error' });
});

export default app;
