import { useEffect, useMemo, useState } from 'react';
import { buildLocalPixInstructions, DEFAULT_PLANS, isAtLeast18 } from '../../shared/catalog.js';

const money = (cents) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents || 0) / 100);
const ICONS = {
  star: '/images/icons/star.png',
  diamond: '/images/icons/diamond.png',
  check: '/images/icons/check.png',
  clock: '/images/icons/clock.png',
  close: '/images/icons/close.png',
  crown: '/images/icons/site-crown.png',
  chevron: '/images/icons/chevron.png',
  lock: '/images/icons/lock.png',
  heart: '/images/icons/heart.png',
};

const planIcon = (id) => id === 'inicial' ? ICONS.star : id === 'vip' ? ICONS.diamond : ICONS.crown;

export default function CheckoutModal({ onClose }) {
  const pixTestMode = import.meta.env.DEV && new URLSearchParams(window.location.search).get('testePix') === '1';
  const [config, setConfig] = useState({ plans: DEFAULT_PLANS, pixKeyEmail: '' });
  const [backendStatus, setBackendStatus] = useState('checking');
  const [selectedId, setSelectedId] = useState('');
  const [detailsId, setDetailsId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [birthDateError, setBirthDateError] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [registration, setRegistration] = useState(null);
  const [order, setOrder] = useState(null);
  const [accessToken, setAccessToken] = useState('');
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [paymentAcknowledged, setPaymentAcknowledged] = useState(false);
  const [paymentNoticeState, setPaymentNoticeState] = useState('idle');

  async function refreshOrderStatus() {
    if (!order?.orderId || !accessToken) return null;
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.orderId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store',
      });
      if (!response.ok) return null;
      const latest = await response.json();
      setOrder((current) => ({ ...current, ...latest }));
      return latest;
    } catch { return null; }
  }

  useEffect(() => {
    let alive = true;
    fetch('/api/checkout/config', { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Não foi possível carregar os planos.');
        if (alive) {
          setConfig({
            ...data,
            plans: Array.isArray(data.plans) && data.plans.length ? data.plans : DEFAULT_PLANS,
            pixKeyEmail: data.pixKeyEmail || '',
          });
          setStatus('ready');
          setBackendStatus('ready');
        }
      })
      .catch(() => {
        if (alive) {
          setConfig({ plans: DEFAULT_PLANS, pixKeyEmail: '' });
          setStatus('ready');
          setBackendStatus('offline');
        }
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!order?.orderId || !accessToken || order.status === 'paid') return undefined;
    const timer = window.setInterval(refreshOrderStatus, 10000);
    return () => window.clearInterval(timer);
  }, [order?.orderId, order?.status, accessToken]);

  useEffect(() => {
    if (order?.status === 'paid' && order.orderId && accessToken) {
      window.location.replace(`/conteudos?orderId=${encodeURIComponent(order.orderId)}`);
    }
  }, [order?.status, order?.orderId, accessToken]);

  const selectedPlan = useMemo(() => config.plans.find((plan) => plan.id === selectedId) || null, [config.plans, selectedId]);
  const detailsPlan = useMemo(() => config.plans.find((plan) => plan.id === detailsId) || null, [config.plans, detailsId]);

  async function createOrder(event) {
    event.preventDefault();
    if (!selectedPlan) { setError('Escolha um plano antes de continuar.'); return; }
    if (!isAtLeast18(birthDate)) { setBirthDateError('É necessário ter 18 anos ou mais para continuar.'); return; }
    if (!privacyAccepted) { setError('Confirme o aviso de armazenamento dos dados para continuar.'); return; }
    setError('');
    if (pixTestMode && config.pixKeyEmail) {
      setOrder(buildLocalPixInstructions(selectedPlan, config.pixKeyEmail));
      setPaymentAcknowledged(false);
      setPaymentNoticeState('idle');
      setStatus('order');
      return;
    }
    if (backendStatus !== 'ready') {
      setError('O cadastro está temporariamente indisponível. Tente novamente mais tarde.');
      return;
    }
    setStatus('creating');
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: selectedPlan.id, name, email, birthDate, privacyAccepted }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Não foi possível registrar o pedido.');
      if (data.registrationOnly) {
        setRegistration(data);
        setStatus('registered');
        return;
      }
      setOrder(data);
      setAccessToken(data.accessToken);
      sessionStorage.setItem(`rosa-order:${data.orderId}`, data.accessToken);
      setStatus('order');
    } catch (cause) {
      setError(cause.message);
      setStatus('ready');
    }
  }

  async function copyPixKey() {
    if (!order?.pixKeyEmail) return;
    try {
      await navigator.clipboard.writeText(order.pixKeyEmail);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2200);
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione e copie a chave exibida.');
    }
  }

  async function copyPixAmount() {
    const priceCents = Number(order?.priceCents ?? order?.plan?.priceCents);
    if (!Number.isInteger(priceCents) || priceCents < 0) return;
    try {
      await navigator.clipboard.writeText((priceCents / 100).toFixed(2).replace('.', ','));
      setCopiedAmount(true);
      window.setTimeout(() => setCopiedAmount(false), 2200);
    } catch {
      setError('Não foi possível copiar automaticamente. Digite no banco o valor exato mostrado acima.');
    }
  }

  function accessLink() {
    if (order?.orderId) window.location.assign(`/conteudos?orderId=${encodeURIComponent(order.orderId)}`);
  }

  const orderPriceCents = order?.priceCents ?? order?.plan?.priceCents ?? 0;
const orderPlanId = order?.plan?.id;

const paymentNoticeTitle = paymentNoticeState === 'checking'
    ? 'Consultando o status do pedido…'
    : paymentNoticeState === 'waiting'
      ? 'Pagamento ainda não confirmado'
    : order?.localOnly
      ? 'Pedido de teste local'
      : 'Aguardando confirmação do pagamento.';

const paymentNoticeText = paymentNoticeState === 'checking'
    ? 'Esta consulta não confirma o pagamento. A aprovação só acontece depois que o recebimento real for conferido.'
    : paymentNoticeState === 'waiting'
    ? pixTestMode
      ? 'Estamos preparando as informações do seu pedido.'
      : order?.localOnly
        ? 'Este pedido local não comprova um pagamento real nem libera acesso.'
        : 'Seu pedido continua pendente até a conferência do recebimento. Após a confirmação real no painel, esta tela abrirá automaticamente o acesso ao plano escolhido.'
    : order?.localOnly
      ? 'Este pedido local não comprova um pagamento real nem libera acesso.'
      : 'O acesso só será liberado depois que o recebimento real do Pix for conferido e confirmado.';

  return (
    <div className="checkout-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="checkout-dialog" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
        <button className="checkout-close" type="button" aria-label="Fechar checkout" onClick={onClose}><img src={ICONS.close} alt="" /></button>
        <img className="checkout-crown" src={ICONS.crown} alt="" />
        <p className="checkout-kicker">ACESSO EXCLUSIVO</p>
        <h2 id="checkout-title">ASSINE PARA <span>LIBERAR</span> OS CONTEÚDOS</h2>
        <p className="checkout-subtitle">Seu acesso exclusivo está a poucos passos.</p>
        <div className="checkout-divider" aria-hidden="true"><i /><b><img src={ICONS.heart} alt="" /></b><i /></div>

        {registration ? (
          <div className="registration-confirmation" role="status" aria-live="polite">
            <span className="status-icon status-check" aria-hidden="true"><img src={ICONS.check} alt="" /></span>
            <h3>Interesse registrado</h3>
            <p>Seu cadastro foi salvo com segurança. O Pix ainda está em breve; nenhum pedido de pagamento ou assinatura foi iniciado.</p>
            <small>Protocolo {registration.registrationId}</small>
            <button className="confirm-button" type="button" onClick={onClose}>Fechar</button>
          </div>
        ) : order ? (
          <div className="pix-order-view">
            {pixTestMode && order.localOnly && (
              <div className="payment-status" role="note">
                <span className="status-icon status-clock" aria-hidden="true"><img src={ICONS.clock} alt="" /></span>
                <div><strong>Modo de teste local</strong><p>Este pedido é simulado: nenhum pagamento real será confirmado e nenhum conteúdo será liberado.</p></div>
              </div>
            )}
            {order.status === 'paid' ? (
              <div className="payment-status payment-status-paid">
                <span className="status-icon status-check" aria-hidden="true"><img src={ICONS.check} alt="" /></span>
                <h3>Assinatura concluída</h3>
                <p>A empresa confirmou o recebimento. Seu acesso está liberado por {order.durationDays} dias.</p>
                <button className="confirm-button" type="button" onClick={accessLink}>Acessar conteúdos <img className="checkout-chevron-icon" src={ICONS.chevron} alt="" /></button>
              </div>
            ) : order.status === 'expired' ? (
              <div className="payment-status">
                <span className="status-icon status-clock" aria-hidden="true"><img src={ICONS.clock} alt="" /></span>
                <h3>Pedido expirado</h3>
                <p>Feche este card e escolha um plano para iniciar um novo pedido.</p>
              </div>
            ) : (
              <>
                <div className="selected-plan-summary selected-plan-summary-compact">
                  <span className={`plan-symbol ${orderPlanId || ''}`}><img src={planIcon(orderPlanId)} alt="" /></span>
                  <div><small>PLANO SELECIONADO</small><strong>{order.plan?.name || order.planName}</strong><span>{order.durationDays || order.plan?.durationDays} dias de acesso</span></div>
                  <b>{money(orderPriceCents)}</b>
                </div>
                <div className="pix-instructions">
                  <div className="pix-heading"><span className="pix-mark">PIX</span><div><h3>Pagamento via Pix copia e cola</h3><p>Copie o código abaixo e cole no app do seu banco em “Pix copia e cola”.</p></div></div>
                  <label className="pix-key-label" htmlFor="pix-key-value">PIX COPIA E COLA</label>
                  <div className="pix-key-row"><code id="pix-key-value">{order.pixKeyEmail}</code><button type="button" onClick={copyPixKey}>{copiedKey ? 'Copiado!' : 'Copiar código'}</button></div>
                  <div className="amount-row">
                    <div className="amount-summary"><span>Valor exato</span><strong>{money(orderPriceCents)}</strong></div>
                    <button className="copy-amount-button" type="button" onClick={copyPixAmount}>{copiedAmount ? 'Valor copiado!' : 'Copiar valor'}</button>
                  </div>
                  <p className="amount-note">O código Pix não preenche o valor automaticamente. COPIE também o valor exato e informe-o no app bancário.</p>
                </div>
                <div className="payment-status">
                  <span className="status-icon status-clock" aria-hidden="true"><img src={ICONS.clock} alt="" /></span>
                  <div>
                    <strong>{order.localOnly ? 'Pedido de teste local' : 'Aguardando conferência do pagamento'}</strong>
                    <p>{order.localOnly ? 'Este pedido de teste não comprova um pagamento real.' : 'O pedido só será aprovado após a conferência do recebimento real do Pix. Depois da confirmação, o acesso ao plano escolhido será aberto automaticamente.'}</p>
                  </div>
                </div>
                <button className="manual-payment-button" type="button" disabled={paymentNoticeState === 'checking'} onClick={async () => {
                  setPaymentAcknowledged(true);
                  setPaymentNoticeState('checking');
                  const latest = await refreshOrderStatus();
                  if (latest?.status !== 'paid') setPaymentNoticeState('waiting');
                }} aria-pressed={paymentAcknowledged}>
                  {paymentNoticeState === 'checking' ? 'Consultando…' : paymentAcknowledged ? 'Verificar novamente' : 'Já paguei'}
                </button>
                {paymentNoticeState !== 'idle' && (
                  <div className={`payment-status ${isTestCompletion ? 'payment-status-paid' : ''}`} role="status" aria-live="polite">
                    <span className={`status-icon ${isTestCompletion ? 'status-check' : 'status-clock'}`} aria-hidden="true"><img src={isTestCompletion ? ICONS.check : ICONS.clock} alt="" /></span>
                    <div><strong>{paymentNoticeTitle}</strong><p>{paymentNoticeText}</p></div>
                  </div>
                )}
                {error && <p className="checkout-error" role="alert">{error}</p>}
                {order.orderId && <p className="order-reference">Pedido {order.orderId}</p>}
              </>
            )}
          </div>
        ) : (
          <form onSubmit={createOrder} className="checkout-form">
            {pixTestMode && (
              <div className="payment-status" role="note">
                <span className="status-icon status-clock" aria-hidden="true"><img src={ICONS.clock} alt="" /></span>
                <div><strong>Modo de teste local</strong><p>Este modo é apenas visual: não cria pedido real, não verifica pagamento e não libera conteúdo.</p></div>
              </div>
            )}
            <div className="selected-plan-summary">
              <span className={`plan-symbol ${selectedPlan?.id || ''}`}><img src={planIcon(selectedPlan?.id)} alt="" /></span>
              <div><small>PLANO SELECIONADO</small><strong>{selectedPlan?.name || 'Nenhuma categoria escolhida'}</strong><span>{selectedPlan ? `${selectedPlan.durationDays} dias de acesso · renovação manual` : 'Escolha um plano abaixo'}</span></div>
              <b>{money(selectedPlan?.priceCents || 0)}</b>
            </div>

            <div className="plan-grid" aria-label="Planos disponíveis">
              {config.plans.map((plan) => (
                <article key={plan.id} className={`plan-card plan-${plan.accent} ${selectedId === plan.id ? 'is-selected' : ''}`}>
                  {plan.badge && <span className="plan-badge">{plan.badge}</span>}
                  <span className={`plan-symbol ${plan.id}`}><img src={planIcon(plan.id)} alt="" /></span>
                  <h3>{plan.name}</h3>
                  <p>{plan.description}</p>
                  <strong className="plan-price">{money(plan.priceCents)} <small>/ {plan.durationDays} dias</small></strong>
                  <button type="button" className="more-button" onClick={() => setDetailsId(detailsId === plan.id ? '' : plan.id)}>Mais informações</button>
                  <button type="button" className="select-plan-button" aria-pressed={selectedId === plan.id} onClick={() => { setSelectedId(plan.id); setError(''); }}>
                    {selectedId === plan.id ? 'Plano selecionado' : 'Selecionar plano'}
                  </button>
                  {detailsPlan?.id === plan.id && <ul className="plan-benefits">{plan.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul>}
                </article>
              ))}
            </div>

            <div className={`pix-empty ${backendStatus === 'offline' || !config.pixKeyEmail ? 'pix-empty-warning' : ''}`}>
              <span className="pix-mark">PIX</span>
              <div><strong>{config.pixKeyEmail ? 'Pix copia e cola' : 'Pix em breve'}</strong><p>{backendStatus === 'checking' ? 'Carregando configuração do checkout…' : config.pixKeyEmail ? 'O código Pix será exibido após a escolha do plano.' : backendStatus === 'ready' ? 'Você pode registrar seu interesse agora; nenhum pagamento será iniciado até o Pix ficar disponível.' : 'Não foi possível carregar o checkout agora.'}</p></div>
            </div>

            <div className="buyer-fields">
              <label>Seu nome<input autoComplete="name" required minLength="2" maxLength="160" value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome completo" /></label>
              <label>Seu e-mail<input type="email" autoComplete="email" required maxLength="254" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="voce@email.com" /></label>
              <label className="birthdate-field" htmlFor="buyer-birth-date">Data de nascimento
                <input id="buyer-birth-date" type="date" autoComplete="bday" required value={birthDate} aria-invalid={Boolean(birthDateError)} aria-describedby="birth-date-hint birth-date-error" onChange={(event) => {
                  const value = event.target.value;
                  setBirthDate(value);
                  setBirthDateError(value && !isAtLeast18(value) ? 'É necessário ter 18 anos ou mais para continuar.' : '');
                }} />
                <small id="birth-date-hint" className="birthdate-hint">A data será armazenada para validar 18+ e ficará visível somente no painel administrativo.</small>
                {birthDateError && <small id="birth-date-error" className="birthdate-error" role="alert">{birthDateError}</small>}
              </label>
            </div>

            <label className="privacy-consent"><input type="checkbox" required checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /><span>Autorizo o registro do meu nome, e-mail e data de nascimento para validar 18+ e administrar meu cadastro. Esses dados serão visíveis somente ao administrador autorizado.</span></label>

            {error && <p className="checkout-error" role="alert">{error}</p>}
            <button className="confirm-button" type="submit" disabled={!selectedPlan || status === 'creating' || backendStatus === 'checking' || backendStatus === 'offline'}>
              {status === 'creating' ? (config.pixKeyEmail ? 'Preparando pedido…' : 'Registrando…') : config.pixKeyEmail ? 'Confirmar assinatura' : 'Registrar interesse'} {config.pixKeyEmail && <img className="checkout-chevron-icon" src={ICONS.chevron} alt="" />}
            </button>
            <p className="checkout-security"><img src={ICONS.lock} alt="" /> {config.pixKeyEmail ? 'Pagamento via Pix · confirmação após a verificação do recebimento!' : backendStatus === 'ready' ? 'Registrar interesse não gera cobrança nem assinatura.' : 'O cadastro ficará disponível assim que a conexão for restabelecida.'}</p>
          </form>
        )}
      </section>
    </div>
  );
}
