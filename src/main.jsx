import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import CheckoutModal from './components/CheckoutModal.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import ContentAccess from './components/ContentAccess.jsx';

const ICONS = {
  crown: '/images/icons/site-crown.png',
  play: '/images/icons/play.png',
  chevron: '/images/icons/chevron.png',
  lock: '/images/icons/lock.png',
  heart: '/images/icons/heart.png',
};

function Landing() {
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  return (
    <main className="page-shell" id="inicio">
      <a className="admin-entry" href="/admin" aria-label="Entrar na área administrativa" title="Área administrativa">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 5.7 6v5.3c0 4 2.4 7.1 6.3 8.8 3.9-1.7 6.3-4.8 6.3-8.8V6L12 3.5Z" /><rect x="9" y="10" width="6" height="5.2" rx="1.2" /><path d="M10.3 10V8.7a1.7 1.7 0 0 1 3.4 0V10" /></svg>
      </a>
      <div className="backdrop-glow" aria-hidden="true" />
      <section className="landing" aria-labelledby="hero-title">
        <div className="top-ornament" aria-hidden="true"><span className="ornament-line" /><img className="crown-icon" src={ICONS.crown} alt="" /><span className="ornament-line" /></div>
        <header className="intro">
          <h1 id="hero-title">Acesse agora e descubra<br className="desktop-break" /> um mundo <span className="highlight">exclusivo</span> de conteúdos!</h1>
          <p className="subtitle">Sua diversão, em um só lugar <span aria-hidden="true" className="subtitle-heart">♡</span></p>
        </header>
        <div className="portrait-frame"><div className="portrait-halo" aria-hidden="true" /><img className="portrait" src="/images/portrait-center.jpg" alt="Retrato central" /><span className="portrait-orbit" aria-hidden="true" /></div>
        <p className="portrait-name">Rafaella Moraes</p>
        <button className="access-button" type="button" aria-label="Acesse para ver os conteúdos" onClick={() => setCheckoutOpen(true)}>
          <span className="button-icon button-play"><img src={ICONS.play} alt="" /></span><span className="button-label">Acesse pra ver os conteúdos</span><span className="button-icon button-chevron"><img src={ICONS.chevron} alt="" /></span>
        </button>
        <div className="heart-divider" aria-hidden="true"><span /><img src={ICONS.heart} alt="" /><span /></div>
        <p className="privacy-note"><img src={ICONS.lock} alt="" /><span>Acesso seguro e discreto</span></p>
      </section>
      {checkoutOpen && <CheckoutModal onClose={() => setCheckoutOpen(false)} />}
    </main>
  );
}

function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/admin') return <AdminPanel />;
  if (path === '/conteudos') return <ContentAccess />;
  return <Landing />;
}

createRoot(document.getElementById('root')).render(<App />);
