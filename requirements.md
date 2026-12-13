# Requisitos do produto — Rosa Exclusiva

## Identidade e apresentação

- Preservar o visual atual, os assets locais, a estrutura da landing page e a responsividade mobile-first.
- Exibir o nome **Rafaella Moraes** no local pedido, sem reintroduzir o nome anterior.
- O CTA abre o checkout na própria página. Os ícones usados no site são locais.

## Checkout e Pix

- Exibir os três planos disponíveis com preço e duração coerentes com a configuração do backend.
- Antes de criar um pedido, exigir nome, e-mail e data de nascimento. Validar a data e impedir a continuidade para menores de 18 anos, tanto no cliente quanto na API.
- A data de nascimento serve exclusivamente à validação da idade e não pode ser armazenada no pedido, banco ou sessão.
- A chave Pix inicia vazia. Enquanto não houver uma chave Pix por e-mail válida configurada, mostrar **“Pix em breve”** e manter a criação de pedidos desativada.
- Quando houver uma chave Pix de e-mail cadastrada, exibir a chave e o valor exato do plano separadamente. Não alegar geração de QR Code/copia-e-cola dinâmico nem confirmação bancária automática.
- Pedidos iniciam pendentes e só são confirmados manualmente no painel, depois da conferência do recebimento. O botão “Já paguei” não confirma nem libera acesso.
- O modo `?testePix=1`, se usado, é explicitamente uma simulação: não cria pedido, não verifica pagamento real e não libera acesso.
- Se API ou banco estiverem indisponíveis, não fingir que o pedido foi salvo nem confirmar pagamento.

## Painel, pedidos e dados

- `/admin` usa e-mail e senha administrativa configurados como variáveis privadas no ambiente de hospedagem. Não usar OAuth Manus no pacote Vercel.
- Proteger operações administrativas com sessão no servidor, validação de origem e conteúdo JSON. Encerrar sessões no logout e expirar sessões após oito horas.
- Permitir configurar a chave Pix por e-mail, editar planos, consultar pedidos e confirmar pagamentos manualmente.
- Persistir os pedidos no banco. Guardar dados necessários ao pedido, plano e confirmação, mas não a data de nascimento.
- `/conteudos` verifica a confirmação e validade do pedido antes de liberar qualquer acesso. Até cadastrar materiais, informar essa condição com transparência.

## Implantação

- Manter o mesmo frontend Vite e o backend Express, expondo a API por função serverless na Vercel.
- Inicializar o schema de forma idempotente e manter conexões compatíveis com execução serverless.
- Nunca incluir credenciais válidas, URI de banco ou senha administrativa no pacote ou controle de versão.
- Não publicar o site em nome da usuária; a implantação de produção será feita por ela na conta Vercel.
