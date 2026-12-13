import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLocalPixInstructions, DEFAULT_PIX_CODE, DEFAULT_PLANS, getPaymentNoticeTimeoutState, isAtLeast18 } from './catalog.js';

test('instruções locais não incluem chave Pix até que seja cadastrada e não representam pedido salvo', () => {
  const plan = DEFAULT_PLANS.find((item) => item.id === 'premium');
  const instructions = buildLocalPixInstructions(plan);

  assert.equal(instructions.localOnly, true);
  assert.equal(instructions.status, 'pending');
  assert.equal(instructions.priceCents, 4990);
  assert.equal(instructions.durationDays, 30);
  assert.equal(instructions.pixKeyEmail, '');
  assert.equal(DEFAULT_PIX_CODE, '');
  assert.equal('orderId' in instructions, false);
  assert.equal('accessToken' in instructions, false);
});

test('o card local permite substituir a chave Pix padrão por uma chave informada', () => {
  const plan = DEFAULT_PLANS.find((item) => item.id === 'inicial');
  const instructions = buildLocalPixInstructions(plan, 'alternativa@example.com');

  assert.equal(instructions.pixKeyEmail, 'alternativa@example.com');
  assert.equal(instructions.priceCents, 1990);
});

test('a conclusão após 10 segundos só é simulada com o modo de teste local ativo', () => {
  assert.equal(getPaymentNoticeTimeoutState({ testMode: true, localOnly: true }), 'test-complete');
  assert.equal(getPaymentNoticeTimeoutState({ testMode: true, localOnly: false }), 'pending');
  assert.equal(getPaymentNoticeTimeoutState({ testMode: false, localOnly: true }), 'pending');
});

test('valida 18 anos completos e rejeita menores, datas futuras e inválidas', () => {
  const today = new Date(2026, 11, 13);
  assert.equal(isAtLeast18('2008-12-13', today), true);
  assert.equal(isAtLeast18('2008-12-14', today), false);
  assert.equal(isAtLeast18('2000-01-01', today), true);
  assert.equal(isAtLeast18('2030-01-01', today), false);
  assert.equal(isAtLeast18('2008-02-30', today), false);
  assert.equal(isAtLeast18('', today), false);
});
