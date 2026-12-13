import { useEffect, useState } from 'react';

const crownIcon = '/images/icons/site-crown.png';

export default function ContentAccess() {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const params = new URLSearchParams(window.location.search);
  const orderId = params.get('orderId') || '';
  const token = orderId ? sessionStorage.getItem(`rosa-order:${orderId}`) : '';

  useEffect(() => {
    let alive = true;
    if (!orderId || !token) {
      setState({ loading: false, data: null, error: 'Abra o link de acesso no mesmo navegador em que iniciou o pedido.' });
      return undefined;
    }
    fetch(`/api/access?orderId=${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'O pagamento ainda não foi confirmado.');
        if (alive) setState({ loading: false, data, error: '' });
      })
      .catch((error) => { if (alive) setState({ loading: false, data: null, error: error.message }); });
    return () => { alive = false; };
  }, [orderId, token]);

  return (
    <main className="access-page">
      <a href="/" className="admin-brand"><img className="brand-crown" src={crownIcon} alt="" /> OnlyFuego</a>
      <section className="access-card">
        <img className="checkout-crown" src={crownIcon} alt="" />
        {state.loading ? <p>Verificando seu acesso…</p> : state.data?.active ? (
          <><h1>Pagamento confirmado</h1><p>Seu plano <strong>{state.data.planName}</strong> está ativo até {new Date(state.data.accessExpiresAt).toLocaleDateString('pt-BR')}.</p><p>A biblioteca de conteúdo ainda não foi cadastrada pelo responsável. Seu acesso será exibido aqui quando os materiais forem adicionados.</p></>
        ) : (
          <><h1>Acesso ainda não liberado</h1><p>{state.error || 'O responsável ainda não confirmou o recebimento. Esta tela será atualizada após a aprovação no painel.'}</p><a className="admin-login" href="/">Voltar ao site</a></>
        )}
      </section>
    </main>
  );
}
