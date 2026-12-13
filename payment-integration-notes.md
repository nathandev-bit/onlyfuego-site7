# Notas de integração Pix — fontes oficiais

O fluxo atual escolhido pelo responsável usa uma chave Pix estática por e-mail. Uma chave estática só identifica o destinatário; sem integração bancária/provedor, não produz uma confirmação assinada de pagamento. Por isso o checkout registra pedidos pendentes e a confirmação é manual no painel, após conferência no extrato. Nenhum QR ou status de pago é simulado.

Se o responsável optar futuramente por cobranças dinâmicas Mercado Pago, a integração deve ser feita no servidor, com token privado fora do frontend, chave de idempotência por criação de cobrança e retorno dos dados reais do pagamento; webhooks devem ser validados criptograficamente antes de atualizar pedidos. As referências atuais consultadas foram:

- Pix/Checkout API: https://www.mercadopago.com.br/developers/en/docs/checkout-api/integration-configuration/integrate-pix
- Webhooks e validação da origem: https://www.mercadopago.com.br/developers/en/docs/checkout-api/additional-content/your-integrations/notifications/webhooks

Essas referências são para uma futura integração dinâmica e não são usadas no modo de chave estática escolhido para esta versão.