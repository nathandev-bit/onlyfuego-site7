# Arquitetura e direção visual — Rosa Exclusiva

## Arquitetura
- Frontend React 19 + Vite 6, servido em desenvolvimento pelo middleware do Vite dentro do servidor Express.
- Backend Express em `server/index.js`; APIs para configuração pública do checkout, registro/status de pedidos, validação de acesso e painel administrativo.
- Banco MySQL gerenciado via `DATABASE_URL`; `server/db.js` cria tabelas idempotentes para chave/configurações, planos, pedidos e sessões administrativas e semeia os planos iniciais apenas quando a tabela está vazia.
- `shared/catalog.js` centraliza os planos, preços/duração e a chave Pix pública padrão usada apenas quando a API está indisponível. A configuração do servidor prevalece quando disponível; pedidos reais guardam cópia imutável de preço, nome e duração.
- CTA da landing monta `CheckoutModal` na mesma rota. `/admin` usa OAuth Manus e exige `APP_ADMIN_EMAIL`; `/conteudos` chama a API autenticada por token do pedido.
- PIX estático por e-mail, configurável no painel. Não usa provedor, QR, cobrança dinâmica nem webhook. Aprovação só após conferência humana no extrato.
- Sem API, `CheckoutModal` usa somente dados locais para abrir o card de instruções Pix, avisa que o pedido não foi registrado e não concede acesso; com API, cria o pedido real no servidor.
- O clique em “Já paguei” exibe aviso de espera por 10 segundos e depois continua indicando pendência; “Assinatura concluída” verde depende do status confirmado pelo servidor. Apenas `?testePix=1` pode simular a tela verde, com aviso explícito e sem pedido ou acesso real.
- Conteúdos não foram fornecidos: tela protegida explica que a biblioteca ainda será cadastrada.
- Servidor de desenvolvimento deve iniciar com `pnpm dev` na porta configurada pelo runtime (atualmente 3000); build estático gerado com `pnpm build` para o frontend.

## Design
- **Movimento:** editorial noturno com neon magenta; sensualidade sugerida por iluminação e retrato de moda, sem conteúdo explícito.
- **Princípios:** composição mobile-first; foco único no CTA; contraste forte e camadas atmosféricas; efeitos luminosos contidos.
- **Cores:** carvão e vinho formam uma moldura imersiva; branco sustenta a leitura; magenta identifica destaque, coroa, bordas e ação.
- **Layout:** landing em coluna vertical única; checkout, painel e área de acesso em cards responsivos e legíveis.
- **Motivos:** coroa entre filetes; retrato circular com halo; coração entre linhas finas.
- **Interações:** CTA com transições rápidas, flutuação vertical de baixa amplitude, hover moderado, foco explícito; checkout modal com resumo, estados pendente/confirmado e cópia da chave.
- **Animação:** botão sobe e desce suavemente em ciclo lento; todas as animações são reduzidas com `prefers-reduced-motion`.
- **Tipografia:** DM Sans/sans-serif de sistema; título semibold e microcopy espaçada.
- **Essência:** acesso reservado a conteúdos, com apresentação elegante e íntima; personalidade: confiante, envolvente, discreta.
- **Voz:** clara e direta, sem exagero. Exemplos: “Acesse agora e descubra um mundo exclusivo de conteúdos!” e “Acesso seguro e discreto”.
- **Marca:** coroa minimalista em contorno como símbolo, centralizada entre dois traços de luz.
- **Cor proprietária:** rosa-magenta luminoso sobre fundo vinho escuro.
