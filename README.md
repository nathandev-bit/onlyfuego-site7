# Rosa Exclusiva — pacote para Vercel

Site responsivo em React + Vite, com backend Express em função serverless, API e banco MySQL/TiDB para persistir pedidos. O visual e as alterações solicitadas foram preservados: nome exibido **Rafaella Moraes**, data de nascimento obrigatória com validação de 18 anos (a data não é gravada), e Pix em branco exibido como **“Pix em breve”** até que uma chave seja cadastrada.

## O que este pacote faz

A Vercel publica o frontend e executa `api/[...path].js` como função serverless. Essa função importa o Express sem iniciar um servidor local e inicializa as tabelas do banco de forma idempotente antes do primeiro uso da API. O banco persiste os pedidos, mas a data de nascimento não é incluída no pedido.

O login do painel `/admin` usa `APP_ADMIN_EMAIL` e `APP_ADMIN_PASSWORD`, guardados somente como variáveis privadas da Vercel. A senha nunca deve ser colocada no código nem no ZIP. As sessões administrativas ficam no banco e expiram após oito horas.

## Banco e conexão

A Vercel executa o site e a API; o banco fica no **TiDB Cloud Starter**, compatível com MySQL. Para esta aplicação Node/Express com `mysql2` (sem Prisma), use a integração TiDB–Vercel em **Cluster → General**. Ela fornece `TIDB_HOST`, `TIDB_PORT`, `TIDB_USER`, `TIDB_PASSWORD` e `TIDB_DATABASE`; o backend usa essas variáveis com TLS e cria as tabelas automaticamente na primeira chamada da API.

Como alternativa manual, o backend também aceita `DATABASE_URL` no formato MySQL com TLS habilitado; se a URI tiver `sslaccept=strict` ou apontar para um host TiDB Cloud, o código ativa TLS com validação do certificado. Não escolha o framework Prisma apenas para obter `DATABASE_URL`: este projeto não usa Prisma.

Referências oficiais: [Express na Vercel](https://vercel.com/docs/frameworks/backend/express), [Vite na Vercel](https://vercel.com/docs/frameworks/frontend/vite), [integração TiDB Cloud–Vercel](https://docs.pingcap.com/tidbcloud/integrate-tidbcloud-with-vercel) e [conexão mysql2 com SSL](https://sidorares.github.io/node-mysql2/docs/examples/connections/create-connection).

## Variáveis privadas obrigatórias

A integração TiDB–Vercel preenche as cinco variáveis `TIDB_*` acima. Para o painel, configure no projeto Vercel **Settings → Environment Variables**:

| Nome | Valor |
|---|---|
| `APP_ADMIN_EMAIL` | E-mail escolhido para entrar em `/admin`. |
| `APP_ADMIN_PASSWORD` | Senha única e aleatória de pelo menos 16 caracteres. Guarde-a num gerenciador de senhas. |

Se não usar a integração, configure `DATABASE_URL` com a URI MySQL/TiDB e TLS. O backend aceita `DATABASE_URL` ou o conjunto `TIDB_*`; nunca coloque valores reais no ZIP/repositório.

`PIX_KEY_EMAIL` é opcional. Pode ficar vazia; nesse caso, o checkout continua desativado e exibe **“Pix em breve”**. Quando tiver uma chave PIX de e-mail, você pode cadastrá-la no painel administrativo. O painel aceita chave do tipo e-mail (este modo não gera QR Code nem copia-e-cola Pix dinâmico).

O arquivo `.env.example` mostra somente nomes e valores de exemplo; não contém credenciais válidas. **Nunca envie a URI do banco ou a senha administrativa dentro do ZIP/repositório.**

## Como colocar o pacote na Vercel

A Vercel não oferece o fluxo “arrastar ZIP” do Netlify Drop. Use uma destas opções:

### Opção A — pela Vercel CLI, a partir do ZIP

1. Baixe e extraia `rosa-exclusiva-vercel.zip` numa pasta do computador.
2. Instale Node.js, abra um terminal dentro dessa pasta e execute `npx vercel login`.
3. Execute `npx vercel` e siga as perguntas para criar ou vincular o projeto. O comando faz uma implantação de prévia.
4. No painel da Vercel, confira as variáveis do banco e configure `APP_ADMIN_EMAIL` e `APP_ADMIN_PASSWORD` antes da implantação de produção.
5. Aguarde o estado **Ready** e teste `/`, `/api/health` e `/admin` no domínio do projeto.

### Opção B — Git conectado à Vercel

Extraia o ZIP, envie a pasta a um repositório Git e importe esse repositório em **Add New → Project** na Vercel. Confirme as configurações de `vercel.json`, adicione as variáveis privadas antes da implantação de produção e publique. A pasta `dist/` não é o pacote completo: a implantação precisa também dos fontes e da função API.

Depois de conectar o banco, a primeira chamada da API cria as tabelas e os planos padrão. `/api/health` deve responder com `{ "ok": true }`. Se responder indisponível, confira `DATABASE_URL` ou `TIDB_*`, TLS e as permissões/rede do cluster.

## Uso do site e painel

O pedido só é salvo quando o backend e o banco estão disponíveis e uma chave PIX válida foi cadastrada. O formulário exige nome, e-mail e nascimento; rejeita menores de 18 anos tanto no navegador quanto na API. A data é usada somente para validar a idade e não é persistida.

Pedidos ficam pendentes até a administradora confirmar manualmente o recebimento no extrato. O botão “Já paguei” não confirma pagamento automaticamente. A chave Pix fica vazia por padrão; quando cadastrada, a modalidade deste projeto aceita apenas chave estática por e-mail. O painel permite editar essa chave e os planos, consultar pedidos e confirmar recebimentos.

## Desenvolvimento e testes

Requer Node.js 20 ou superior e pnpm. Para desenvolvimento local, configure as variáveis no ambiente local (nunca comite o `.env`), execute `pnpm install` e `pnpm dev`. O comando local também requer um banco MySQL/TiDB acessível.

`pnpm build` compila os arquivos estáticos em `dist/`; `pnpm test` roda os testes unitários sem precisar de banco. O script `test:integration` do projeto original usa a ferramenta de banco efêmero do ambiente Manus e não é necessário para implantar na Vercel. O `pnpm start` serve o build localmente e requer `DATABASE_URL` ou o conjunto completo `TIDB_*`.
