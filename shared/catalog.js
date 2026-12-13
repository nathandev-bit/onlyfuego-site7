/** Vazio até a responsável cadastrar a chave Pix. */
export const DEFAULT_PIX_CODE = '';

export const buildLocalPixInstructions = (plan, pixKeyEmail = DEFAULT_PIX_CODE) => ({
  localOnly: true,
  status: 'pending',
  plan,
  planName: plan.name,
  durationDays: plan.durationDays,
  priceCents: plan.priceCents,
  pixKeyEmail,
});

export const isAtLeast18 = (birthDate, today = new Date()) => {
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return false;
  const [year, month, day] = birthDate.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return false;
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age >= 18;
};

export const getPaymentNoticeTimeoutState = ({ testMode, localOnly }) => (
  testMode && localOnly ? 'test-complete' : 'pending'
);

export const DEFAULT_PLANS = [
  {
    id: 'inicial',
    name: 'Acesso Inicial',
    badge: '',
    icon: 'star',
    description: 'Conteúdos básicos e exclusivos.',
    priceCents: 1990,
    durationDays: 30,
    benefits: ['Acesso aos conteúdos básicos', 'Fotos exclusivas selecionadas', 'Vídeos disponíveis no plano', 'Atualizações de conteúdo'],
    accent: 'pink',
    active: true,
  },
  {
    id: 'vip',
    name: 'Plano VIP',
    badge: '',
    icon: 'diamond',
    description: 'Mais conteúdos e vantagens exclusivas.',
    priceCents: 2990,
    durationDays: 30,
    benefits: ['Todos os benefícios do Acesso Inicial', 'Conteúdos adicionais', 'Fotos e vídeos exclusivos', 'Atualizações prioritárias', 'Materiais especiais para assinantes'],
    accent: 'magenta',
    active: true,
  },
  {
    id: 'premium',
    name: 'Plano Premium',
    badge: 'MAIS ESCOLHIDO',
    icon: 'crown',
    description: 'A experiência completa com tudo o que você precisa.',
    priceCents: 4990,
    durationDays: 30,
    benefits: ['Todos os benefícios do VIP', 'Acesso completo aos conteúdos Premium', 'Conteúdos especiais e exclusivos', 'Chamadas conforme disponibilidade e condições anunciadas', 'Acesso prioritário às novidades'],
    accent: 'gold',
    active: true,
  },
];

export const formatBRL = (cents) => new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
}).format(Number(cents || 0) / 100);
