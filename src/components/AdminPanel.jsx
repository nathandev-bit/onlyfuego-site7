import { useEffect, useState } from 'react';

const money = (cents) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents || 0) / 100);
const dateTime = (value) => value ? new Date(value).toLocaleString('pt-BR') : '—';
const birthDate = (value) => value ? new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR') : 'Não informada (cadastro antigo)';
const crownIcon = '/images/icons/site-crown.png';

export default function AdminPanel() {
  const [authState, setAuthState] = useState('loading');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [data, setData] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [registrationPage, setRegistrationPage] = useState({ registrations: [], totalRegistrations: 0, offset: 0, limit: 50 });
  const [registrationBusy, setRegistrationBusy] = useState(false);
  const [withdrawalAmount, setWithdrawalAmount] = useState('');
  const [withdrawalPixKey, setWithdrawalPixKey] = useState('');
  const [withdrawalNote, setWithdrawalNote] = useState('');

  async function loadSettings() {
    const response = await fetch('/api/admin/settings', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.message || 'Não foi possível carregar o painel.'), { code: result.error, status: response.status });
    setData(result);
    setRegistrationPage({ registrations: result.registrations || [], totalRegistrations: result.totalRegistrations || 0, offset: 0, limit: 50 });
  }

  async function loadRegistrationPage(offset) {
    setRegistrationBusy(true);
    try {
      const response = await fetch(`/api/admin/settings?registrations=1&offset=${offset}`, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Não foi possível carregar os cadastros.');
      setRegistrationPage(result);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setRegistrationBusy(false);
    }
  }

  useEffect(() => {
    let alive = true;
    fetch('/api/admin/me', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json();
        if (response.ok) {
          if (!alive) return;
          setEmail(result.email);
          await loadSettings();
          if (alive) setAuthState('authenticated');
        } else if (alive) {
          if (result.error === 'admin_auth_unconfigured') setAuthState('unconfigured');
          else setAuthState(response.status === 401 ? 'signed-out' : 'error');
        }
      })
      .catch(() => { if (alive) setAuthState('error'); });
    return () => { alive = false; };
  }, []);

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Não foi possível entrar no painel.');
      setPassword('');
      setEmail(result.email);
      await loadSettings();
      setAuthState('authenticated');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  function updatePlan(id, key, value) {
    setData((current) => ({ ...current, plans: current.plans.map((plan) => plan.id === id ? { ...plan, [key]: value } : plan) }));
  }

  async function saveSettings(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/settings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pixKeyEmail: data.pixKeyEmail, plans: data.plans }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Não foi possível salvar as configurações.');
      setMessage('Configurações salvas.');
      await loadSettings();
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function confirmOrder(orderId) {
    const accepted = window.confirm('Confirme somente depois de localizar o valor exato no extrato da conta PIX. A confirmação libera o acesso.');
    if (!accepted) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/confirm`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Não foi possível confirmar o pedido.');
      setMessage('Pagamento confirmado e acesso liberado pelo período do plano.');
      await loadSettings();
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function createWithdrawal(event) {
    event.preventDefault();
    const amountCents = Math.round(Number(withdrawalAmount) * 100);
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/withdrawals', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountCents, pixKey: withdrawalPixKey, note: withdrawalNote }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Não foi possível registrar o saque.');
      setWithdrawalAmount('');
      setWithdrawalPixKey('');
      setWithdrawalNote('');
      setMessage('Saque registrado como pendente. Faça a transferência pelo seu banco e depois marque como pago.');
      await loadSettings();
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function updateWithdrawalStatus(withdrawalId, status) {
    const prompt = status === 'paid'
      ? 'Confirme que você já fez a transferência pelo seu banco antes de marcar este saque como pago.'
      : 'Cancelar este saque pendente e devolver o valor ao saldo disponível?';
    if (!window.confirm(prompt)) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`/api/admin/withdrawals/${encodeURIComponent(withdrawalId)}/status`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Não foi possível atualizar o saque.');
      setMessage(status === 'paid' ? 'Saque marcado como pago.' : 'Saque cancelado; o valor voltou ao saldo disponível.');
      await loadSettings();
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    window.location.reload();
  }

  return (
    <main className="admin-page">
      <header className="admin-header"><a href="/" className="admin-brand"><img className="brand-crown" src={crownIcon} alt="" /> OnlyFuego</a><a href="/" className="admin-back">Voltar ao site</a></header>
      {authState === 'loading' ? <p className="admin-state">Carregando painel…</p> : null}
      {authState === 'unconfigured' ? <section className="admin-gate"><h1>Painel administrativo</h1><p>Para ativar o painel, configure <code>APP_ADMIN_EMAIL</code> e <code>APP_ADMIN_PASSWORD</code> nas variáveis de ambiente protegidas da Vercel. Não coloque a senha no site ou no repositório.</p></section> : null}
      {authState === 'signed-out' ? <section className="admin-gate"><h1>Painel administrativo</h1><p>Acesso restrito, apenas acessores tem acesso e permissão.</p><form className="admin-login-form" onSubmit={login}>
        <label className="admin-field">E-mail<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
        <label className="admin-field">Senha<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
        <button className="admin-login" type="submit" disabled={busy}>{busy ? 'Entrando…' : 'Entrar como administrador'}</button>
      </form>{message && <p className="admin-message" role="alert">{message}</p>}</section> : null}
      {authState === 'error' ? <section className="admin-gate"><h1>Painel indisponível</h1><p>Não foi possível acessar o painel agora. Confira se o banco de dados está conectado e tente novamente.</p><button className="admin-login" onClick={() => window.location.reload()}>Tentar novamente</button></section> : null}
      {authState === 'authenticated' && data ? (
        <div className="admin-content">
          <div className="admin-title-row"><div><p className="admin-kicker">CONFIGURAÇÃO SEGURA</p><h1>Painel administrativo</h1><p className="admin-muted">Conectado como {email}</p></div><button className="admin-logout" type="button" onClick={logout}>Sair</button></div>
          <section className="admin-card admin-dashboard">
            <div className="admin-section-heading"><div><h2>Dashboard de faturamento</h2><p className="admin-help">Somente pagamentos confirmados entram no faturamento. Interesses e pedidos pendentes não são contabilizados como receita.</p></div></div>
            <div className="admin-metric-grid">
              <article className="admin-metric admin-metric-primary"><span>Faturamento confirmado</span><strong>{money(data.dashboard?.confirmedRevenueCents || 0)}</strong><small>{data.dashboard?.paidOrderCount || 0} pagamento(s) confirmado(s)</small></article>
              <article className="admin-metric"><span>Confirmado neste mês</span><strong>{money(data.dashboard?.thisMonthRevenueCents || 0)}</strong><small>Somente pedidos pagos no mês atual</small></article>
              <article className="admin-metric"><span>Valor pendente</span><strong>{money(data.dashboard?.pendingValueCents || 0)}</strong><small>{data.dashboard?.pendingOrderCount || 0} pedido(s) aguardando conferência</small></article>
              <article className="admin-metric"><span>Cadastros registrados</span><strong>{data.dashboard?.registrationCount || 0}</strong><small>Interesses e pedidos</small></article>
            </div>
            <div className="admin-chart-wrap"><h3>Faturamento confirmado · últimos 6 meses</h3><div className="admin-revenue-chart" role="img" aria-label="Gráfico de faturamento confirmado por mês">
              {(data.dashboard?.revenueByMonth || []).map((month) => {
                const max = Math.max(1, ...(data.dashboard?.revenueByMonth || []).map((item) => item.revenueCents));
                const height = month.revenueCents ? Math.max(8, Math.round(month.revenueCents / max * 100)) : 0;
                return <div className="admin-chart-column" key={month.month} title={`${month.label}: ${money(month.revenueCents)}`}><span className="admin-chart-value">{money(month.revenueCents)}</span><div className="admin-chart-track"><i style={{ height: `${height}%` }} /></div><span className="admin-chart-label">{month.label}</span></div>;
              })}
            </div></div>
          </section>
          <section className="admin-card">
            <div className="admin-section-heading"><div><h2>Saldo e saques</h2><p className="admin-help">O saldo considera apenas pagamentos confirmados, menos saques pendentes e pagos. O sistema não transfere dinheiro: faça o Pix pelo seu banco e só então marque o saque como pago.</p></div></div>
            <div className="withdrawal-metrics">
              <article className="admin-metric admin-metric-primary"><span>Saldo disponível</span><strong>{money(data.dashboard?.availableBalanceCents || 0)}</strong><small>Disponível para registrar um saque</small></article>
              <article className="admin-metric"><span>Saques pendentes</span><strong>{money(data.dashboard?.reservedWithdrawalCents || 0)}</strong><small>Reservados até pagar ou cancelar</small></article>
              <article className="admin-metric"><span>Total sacado</span><strong>{money(data.dashboard?.paidWithdrawalCents || 0)}</strong><small>Marcado como pago manualmente</small></article>
            </div>
            <form className="withdrawal-form" onSubmit={createWithdrawal}>
              <label className="admin-field">Valor do saque (R$)<input type="number" min="0.01" step="0.01" max={((data.dashboard?.availableBalanceCents || 0) / 100).toFixed(2)} value={withdrawalAmount} onChange={(event) => setWithdrawalAmount(event.target.value)} required /></label>
              <label className="admin-field">Chave Pix de destino<input type="text" autoComplete="off" maxLength="254" value={withdrawalPixKey} onChange={(event) => setWithdrawalPixKey(event.target.value)} placeholder="Digite a chave que receberá o saque" required /></label>
              <label className="admin-field withdrawal-note">Observação (opcional)<input type="text" maxLength="500" value={withdrawalNote} onChange={(event) => setWithdrawalNote(event.target.value)} placeholder="Ex.: transferência feita pelo banco" /></label>
              <button className="admin-save withdrawal-submit" type="submit" disabled={busy || (data.dashboard?.availableBalanceCents || 0) <= 0}>{busy ? 'Salvando…' : 'Registrar saque pendente'}</button>
            </form>
            {data.withdrawals?.length ? <div className="admin-withdrawals">{data.withdrawals.map((withdrawal) => (
              <article className="admin-withdrawal" key={withdrawal.withdrawal_id}>
                <div className="admin-withdrawal-details"><strong>{money(withdrawal.amount_cents)} · {withdrawal.status === 'pending' ? 'Pendente' : withdrawal.status === 'paid' ? 'Pago' : 'Cancelado'}</strong><span>Pix: {withdrawal.pix_key}</span>{withdrawal.note && <span>Observação: {withdrawal.note}</span>}<small>{dateTime(withdrawal.created_at)}{withdrawal.paid_at ? ` · Pago em ${dateTime(withdrawal.paid_at)}` : ''}{withdrawal.cancelled_at ? ` · Cancelado em ${dateTime(withdrawal.cancelled_at)}` : ''}</small></div>
                {withdrawal.status === 'pending' && <div className="admin-withdrawal-actions"><button type="button" disabled={busy} onClick={() => updateWithdrawalStatus(withdrawal.withdrawal_id, 'paid')}>Marcar como pago</button><button type="button" disabled={busy} onClick={() => updateWithdrawalStatus(withdrawal.withdrawal_id, 'cancelled')}>Cancelar</button></div>}
              </article>
            ))}</div> : <p className="admin-muted">Nenhum saque registrado.</p>}
            {message && <p className="admin-message" role="status">{message}</p>}
          </section>
          <section className="admin-card">
            <div className="admin-section-heading"><div><h2>Cadastros</h2><p className="admin-help">Nome, e-mail e data de nascimento enviados na tela de planos. A data não existia nos registros antigos e, por isso, não pode ser recuperada.</p></div><span className="admin-count-badge">{registrationPage.totalRegistrations} no total</span></div>
            {registrationPage.registrations.length ? <>
              <div className="admin-registration-table-wrap"><table className="admin-registration-table"><thead><tr><th>Nome completo</th><th>E-mail</th><th>Nascimento</th><th>Plano</th><th>Tipo</th><th>Data do cadastro</th></tr></thead><tbody>
                {registrationPage.registrations.map((item) => <tr key={item.registration_id}><td>{item.buyer_name}</td><td><a href={`mailto:${item.buyer_email}`}>{item.buyer_email}</a></td><td>{birthDate(item.buyer_birth_date)}</td><td>{item.plan_name}</td><td><span className={`registration-source ${item.source === 'order' ? 'source-order' : ''}`}>{item.source === 'order' ? 'Pedido PIX' : 'Interesse'}</span></td><td>{dateTime(item.created_at)}</td></tr>)}
              </tbody></table></div>
              <div className="admin-pagination"><span>Exibindo {registrationPage.offset + 1}–{Math.min(registrationPage.offset + registrationPage.limit, registrationPage.totalRegistrations)} de {registrationPage.totalRegistrations}</span><div><button type="button" disabled={registrationBusy || registrationPage.offset <= 0} onClick={() => loadRegistrationPage(Math.max(0, registrationPage.offset - registrationPage.limit))}>Anterior</button><button type="button" disabled={registrationBusy || registrationPage.offset + registrationPage.limit >= registrationPage.totalRegistrations} onClick={() => loadRegistrationPage(registrationPage.offset + registrationPage.limit)}>Próxima</button></div></div>
            </> : <p className="admin-muted">{registrationBusy ? 'Carregando cadastros…' : 'Nenhum cadastro registrado ainda.'}</p>}
          </section>
          <form onSubmit={saveSettings} className="admin-card">
            <h2>Chave PIX e planos</h2>
            <p className="admin-help">A chave é um e-mail PIX estático. Os clientes copiarão exatamente este texto; não há QR dinâmico neste modo.</p>
            <label className="admin-field">E-mail da chave PIX<input type="email" value={data.pixKeyEmail || ''} onChange={(event) => setData({ ...data, pixKeyEmail: event.target.value })} placeholder="seu-email@exemplo.com" /></label>
            <div className="admin-plan-list">
              {data.plans.map((plan) => (
                <section key={plan.id} className={`admin-plan admin-plan-${plan.accent}`}>
                  <h3>{plan.name}</h3>
                  <label>Nome<input value={plan.name} maxLength="120" onChange={(event) => updatePlan(plan.id, 'name', event.target.value)} /></label>
                  <label>Preço (R$)<input type="number" min="1" step="0.01" value={(plan.priceCents / 100).toFixed(2)} onChange={(event) => updatePlan(plan.id, 'priceCents', Math.round(Number(event.target.value || 0) * 100))} /></label>
                  <label>Duração (dias)<input type="number" min="1" max="3650" step="1" value={plan.durationDays} onChange={(event) => updatePlan(plan.id, 'durationDays', Number(event.target.value))} /></label>
                  <label>Descrição<input value={plan.description} maxLength="500" onChange={(event) => updatePlan(plan.id, 'description', event.target.value)} /></label>
                </section>
              ))}
            </div>
            <button className="admin-save" type="submit" disabled={busy}>{busy ? 'Salvando…' : 'Salvar chave e planos'}</button>
            {message && <p className="admin-message" role="status">{message}</p>}
          </form>
          <section className="admin-card">
            <h2>Pedidos PIX</h2>
            <p className="admin-help">Confira o recebimento no extrato antes de confirmar. A confirmação manual libera o acesso pelo período do plano salvo no pedido.</p>
            {data.orders.length ? <div className="admin-orders">
              {data.orders.map((order) => (
                <article className="admin-order" key={order.order_id}>
                  <div><strong>{order.buyer_name}</strong><span>{order.buyer_email}</span><span>{order.plan_name} · {money(order.price_cents)}</span><small>{dateTime(order.created_at)} · {order.status === 'paid' ? 'Confirmado' : order.status === 'pending' ? 'Pendente' : order.status}</small></div>
                  {order.status === 'pending' && <button type="button" disabled={busy} onClick={() => confirmOrder(order.order_id)}>Confirmar recebimento</button>}
                </article>
              ))}
            </div> : <p className="admin-muted">Nenhum pedido registrado.</p>}
          </section>
        </div>
      ) : null}
    </main>
  );
}
