import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { getPool } from '../server/db.js';

if (process.env.ALLOW_CHECKOUT_INTEGRATION_TEST_WRITES !== '1') {
  throw new Error('Este teste grava dados. Execute somente com `pnpm test:integration` para usar um banco efêmero isolado.');
}

const port = 3200 + Math.floor(Math.random() * 3000);
const base = `http://127.0.0.1:${port}`;
let server;

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (server.exitCode !== null) throw new Error('O servidor de teste terminou antes de ficar pronto.');
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch { /* Aguarda a inicialização do banco isolado. */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Tempo esgotado aguardando a API de teste.');
}

before(async () => {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), PIX_KEY_EMAIL: 'pix.teste@example.test', APP_ADMIN_EMAIL: 'admin@example.test', APP_ADMIN_PASSWORD: 'Senha-teste-isolada-123!' },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(async () => {
  server?.kill('SIGTERM');
  await getPool().end();
});

test('configuração pública oferece planos e informa o modo Pix estático', async () => {
  const response = await fetch(`${base}/api/checkout/config`);
  const config = await response.json();
  assert.equal(response.status, 200);
  assert.equal(config.paymentMode, 'static_pix_manual_confirmation');
  assert.equal(config.pixKeyEmail, 'pix.teste@example.test');
  assert.equal(config.plans.length, 3);
  assert.ok(config.plans.every((plan) => plan.durationDays === 30));
  const vip = config.plans.find((plan) => plan.id === 'vip');
  const premium = config.plans.find((plan) => plan.id === 'premium');
  assert.equal(vip.badge, '');
  assert.equal(premium.badge, 'MAIS ESCOLHIDO');
  assert.equal(premium.accent, 'gold');
  assert.equal(premium.priceCents, 4990);
});

test('pedido novo fica pendente e status não expõe token nem confirma pagamento', async () => {
  const createResponse = await fetch(`${base}/api/orders`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ planId: 'premium', priceCents: 1, name: 'Cliente de Teste', email: 'cliente@example.test', birthDate: '1990-01-01', privacyAccepted: true }),
  });
  const created = await createResponse.json();
  assert.equal(createResponse.status, 201);
  assert.equal(created.status, 'pending');
  assert.equal(created.plan.priceCents, 4990);
  assert.equal(created.pixKeyEmail, 'pix.teste@example.test');
  assert.equal('qrCode' in created, false);
  assert.ok(created.accessToken);

  const statusResponse = await fetch(`${base}/api/orders/${created.orderId}`, {
    headers: { authorization: `Bearer ${created.accessToken}` },
  });
  const status = await statusResponse.json();
  assert.equal(statusResponse.status, 200);
  assert.equal(status.status, 'pending');
  assert.equal(status.priceCents, 4990);
  assert.equal('accessToken' in status, false);

  const accessResponse = await fetch(`${base}/api/access?orderId=${encodeURIComponent(created.orderId)}`, {
    headers: { authorization: `Bearer ${created.accessToken}` },
  });
  assert.equal(accessResponse.status, 403);
});

test('não registra pedido quando a chave Pix não está configurada', async () => {
  const db = getPool();
  let registrationId = '';
  await db.execute("DELETE FROM checkout_settings WHERE setting_key = 'pix_key_email'");
  try {
    const response = await fetch(`${base}/api/orders`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ planId: 'inicial', name: 'Cliente de Teste', email: 'cliente@example.test', birthDate: '1990-01-01', privacyAccepted: true }),
    });
    const data = await response.json();
    assert.equal(response.status, 201);
    assert.equal(data.registrationOnly, true);
    assert.equal(data.status, 'interest');
    registrationId = data.registrationId;
    const [rows] = await db.execute("SELECT DATE_FORMAT(buyer_birth_date, '%Y-%m-%d') AS buyer_birth_date, privacy_acknowledged_at FROM checkout_registrations WHERE registration_id = ?", [registrationId]);
    assert.equal(rows[0].buyer_birth_date, '1990-01-01');
    assert.ok(rows[0].privacy_acknowledged_at);
  } finally {
    if (registrationId) await db.execute('DELETE FROM checkout_registrations WHERE registration_id = ?', [registrationId]);
    await db.execute("INSERT INTO checkout_settings (setting_key, setting_value) VALUES ('pix_key_email', 'pix.teste@example.test')");
  }
});

test('saques ficam restritos ao admin, não excedem saldo confirmado e atualizam o saldo manualmente', async () => {
  const db = getPool();
  const orderId = crypto.randomUUID();
  const withdrawalIds = [];
  let sessionCookie = '';
  await db.execute(`INSERT INTO checkout_orders
    (order_id, access_token_hash, plan_id, plan_name, price_cents, duration_days, buyer_name, buyer_email,
     pix_key_email, status, expires_at, confirmed_at)
    VALUES (?, ?, 'premium', 'Plano de teste', 3000, 30, 'Cliente de teste', 'cliente@example.test',
     'pix.teste@example.test', 'paid', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 48 HOUR), UTC_TIMESTAMP())`,
  [orderId, 'a'.repeat(64)]);
  try {
    const unauthenticated = await fetch(`${base}/api/admin/settings`);
    assert.equal(unauthenticated.status, 401);

    const login = await fetch(`${base}/api/admin/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ email: 'admin@example.test', password: 'Senha-teste-isolada-123!' }),
    });
    assert.equal(login.status, 200);
    sessionCookie = login.headers.get('set-cookie').split(';')[0];
    const headers = { 'content-type': 'application/json', origin: base, cookie: sessionCookie };
    const adminResponse = await fetch(`${base}/api/admin/settings`, { headers: { cookie: sessionCookie } });
    const adminData = await adminResponse.json();
    assert.equal(adminResponse.status, 200);
    assert.equal(adminData.dashboard.availableBalanceCents, 3000);

    const createResponse = await fetch(`${base}/api/admin/withdrawals`, {
      method: 'POST', headers,
      body: JSON.stringify({ amountCents: 1200, pixKey: 'destino@example.test', note: 'teste isolado' }),
    });
    const created = await createResponse.json();
    assert.equal(createResponse.status, 201);
    assert.equal(created.status, 'pending');
    withdrawalIds.push(created.withdrawalId);

    const overdraw = await fetch(`${base}/api/admin/withdrawals`, {
      method: 'POST', headers,
      body: JSON.stringify({ amountCents: 1801, pixKey: 'destino@example.test' }),
    });
    assert.equal(overdraw.status, 409);

    const pendingSettings = await (await fetch(`${base}/api/admin/settings`, { headers: { cookie: sessionCookie } })).json();
    assert.equal(pendingSettings.dashboard.availableBalanceCents, 1800);
    assert.equal(pendingSettings.dashboard.reservedWithdrawalCents, 1200);
    assert.equal(pendingSettings.withdrawals[0].pix_key, 'destino@example.test');

    const paidResponse = await fetch(`${base}/api/admin/withdrawals/${encodeURIComponent(created.withdrawalId)}/status`, {
      method: 'POST', headers, body: JSON.stringify({ status: 'paid' }),
    });
    assert.equal(paidResponse.status, 200);
    const paidSettings = await (await fetch(`${base}/api/admin/settings`, { headers: { cookie: sessionCookie } })).json();
    assert.equal(paidSettings.dashboard.availableBalanceCents, 1800);
    assert.equal(paidSettings.dashboard.paidWithdrawalCents, 1200);
    assert.equal(paidSettings.dashboard.reservedWithdrawalCents, 0);

    const cancelCreate = await fetch(`${base}/api/admin/withdrawals`, {
      method: 'POST', headers, body: JSON.stringify({ amountCents: 500, pixKey: 'destino@example.test' }),
    });
    const second = await cancelCreate.json();
    assert.equal(cancelCreate.status, 201);
    withdrawalIds.push(second.withdrawalId);
    const cancelResponse = await fetch(`${base}/api/admin/withdrawals/${encodeURIComponent(second.withdrawalId)}/status`, {
      method: 'POST', headers, body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(cancelResponse.status, 200);
    const cancelledSettings = await (await fetch(`${base}/api/admin/settings`, { headers: { cookie: sessionCookie } })).json();
    assert.equal(cancelledSettings.dashboard.availableBalanceCents, 1800);
    assert.equal(cancelledSettings.withdrawals.find((item) => item.withdrawal_id === second.withdrawalId).status, 'cancelled');
  } finally {
    for (const withdrawalId of withdrawalIds) await db.execute('DELETE FROM admin_withdrawals WHERE withdrawal_id = ?', [withdrawalId]);
    await db.execute('DELETE FROM checkout_orders WHERE order_id = ?', [orderId]);
    if (sessionCookie) await db.execute('DELETE FROM admin_sessions WHERE session_hash = SHA2(?, 256)', [decodeURIComponent(sessionCookie.split('=')[1])]);
  }
});
