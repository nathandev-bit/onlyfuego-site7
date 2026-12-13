import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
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
    env: { ...process.env, PORT: String(port), PIX_KEY_EMAIL: 'pix.teste@example.test', APP_ADMIN_EMAIL: 'admin@example.test' },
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
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ planId: 'premium', priceCents: 1, name: 'Cliente de Teste', email: 'cliente@example.test', birthDate: '1990-01-01' }),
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
  await db.execute("DELETE FROM checkout_settings WHERE setting_key = 'pix_key_email'");
  try {
    const response = await fetch(`${base}/api/orders`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ planId: 'inicial', name: 'Cliente de Teste', email: 'cliente@example.test', birthDate: '1990-01-01' }),
    });
    const data = await response.json();
    assert.equal(response.status, 409);
    assert.equal(data.error, 'pix_not_configured');
  } finally {
    await db.execute("INSERT INTO checkout_settings (setting_key, setting_value) VALUES ('pix_key_email', 'pix.teste@example.test')");
  }
});
