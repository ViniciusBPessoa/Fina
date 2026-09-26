/**
 * O catálogo de categorias que todo workspace novo recebe (§6.2).
 *
 * A etapa 2 usa isto ao criar o workspace pessoal e ao criar workspaces novos;
 * o seed aplica em qualquer workspace que ainda esteja sem categoria.
 *
 * `nature` e `essential` só existem em despesa, e são o que permite os
 * relatórios "quanto do meu gasto é fixo" e "quanto é supérfluo" (UC-120).
 */

export interface DefaultCategory {
  name: string;
  type: 'INCOME' | 'EXPENSE';
  nature?: 'FIXED' | 'VARIABLE' | 'OCCASIONAL';
  essential?: boolean;
  isSystem?: boolean;
  children?: DefaultCategory[];
}

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  // ------------------------------------------------------------- receitas
  { name: 'Salário', type: 'INCOME' },
  { name: 'Renda extra', type: 'INCOME' },
  { name: 'Rendimentos', type: 'INCOME' },
  { name: 'Reembolsos', type: 'INCOME' },
  { name: 'Outras receitas', type: 'INCOME' },

  // ------------------------------------------------------------- despesas
  {
    name: 'Moradia',
    type: 'EXPENSE',
    nature: 'FIXED',
    essential: true,
    children: [
      { name: 'Aluguel ou financiamento', type: 'EXPENSE', nature: 'FIXED', essential: true },
      { name: 'Condomínio', type: 'EXPENSE', nature: 'FIXED', essential: true },
      { name: 'Energia', type: 'EXPENSE', nature: 'VARIABLE', essential: true },
      { name: 'Água', type: 'EXPENSE', nature: 'VARIABLE', essential: true },
      { name: 'Internet e telefone', type: 'EXPENSE', nature: 'FIXED', essential: true },
    ],
  },
  {
    name: 'Alimentação',
    type: 'EXPENSE',
    nature: 'VARIABLE',
    essential: true,
    children: [
      { name: 'Supermercado', type: 'EXPENSE', nature: 'VARIABLE', essential: true },
      { name: 'Restaurantes', type: 'EXPENSE', nature: 'VARIABLE', essential: false },
      { name: 'Delivery', type: 'EXPENSE', nature: 'VARIABLE', essential: false },
    ],
  },
  {
    name: 'Transporte',
    type: 'EXPENSE',
    nature: 'VARIABLE',
    essential: true,
    children: [
      { name: 'Combustível', type: 'EXPENSE', nature: 'VARIABLE', essential: true },
      {
        name: 'Transporte público e aplicativos',
        type: 'EXPENSE',
        nature: 'VARIABLE',
        essential: true,
      },
      { name: 'Manutenção do veículo', type: 'EXPENSE', nature: 'OCCASIONAL', essential: true },
      {
        name: 'IPVA, licenciamento e seguro',
        type: 'EXPENSE',
        nature: 'OCCASIONAL',
        essential: true,
      },
    ],
  },
  {
    name: 'Saúde',
    type: 'EXPENSE',
    nature: 'FIXED',
    essential: true,
    children: [
      { name: 'Plano de saúde', type: 'EXPENSE', nature: 'FIXED', essential: true },
      { name: 'Farmácia', type: 'EXPENSE', nature: 'VARIABLE', essential: true },
      { name: 'Consultas e exames', type: 'EXPENSE', nature: 'OCCASIONAL', essential: true },
    ],
  },
  {
    name: 'Educação',
    type: 'EXPENSE',
    nature: 'FIXED',
    essential: true,
    children: [
      { name: 'Mensalidade', type: 'EXPENSE', nature: 'FIXED', essential: true },
      { name: 'Cursos e livros', type: 'EXPENSE', nature: 'OCCASIONAL', essential: false },
    ],
  },
  {
    name: 'Lazer',
    type: 'EXPENSE',
    nature: 'VARIABLE',
    essential: false,
    children: [
      { name: 'Assinaturas e streaming', type: 'EXPENSE', nature: 'FIXED', essential: false },
      { name: 'Bares e passeios', type: 'EXPENSE', nature: 'VARIABLE', essential: false },
      { name: 'Viagens', type: 'EXPENSE', nature: 'OCCASIONAL', essential: false },
    ],
  },
  {
    name: 'Compras',
    type: 'EXPENSE',
    nature: 'VARIABLE',
    essential: false,
    children: [
      { name: 'Roupas e calçados', type: 'EXPENSE', nature: 'VARIABLE', essential: false },
      { name: 'Eletrônicos', type: 'EXPENSE', nature: 'OCCASIONAL', essential: false },
      { name: 'Casa e decoração', type: 'EXPENSE', nature: 'OCCASIONAL', essential: false },
    ],
  },
  {
    name: 'Cuidados pessoais',
    type: 'EXPENSE',
    nature: 'VARIABLE',
    essential: false,
    children: [
      { name: 'Cabelo e estética', type: 'EXPENSE', nature: 'VARIABLE', essential: false },
      { name: 'Academia', type: 'EXPENSE', nature: 'FIXED', essential: false },
    ],
  },
  { name: 'Pets', type: 'EXPENSE', nature: 'VARIABLE', essential: true },
  {
    name: 'Financeiro',
    type: 'EXPENSE',
    nature: 'FIXED',
    essential: true,
    children: [
      { name: 'Tarifas bancárias', type: 'EXPENSE', nature: 'FIXED', essential: true },
      { name: 'Juros e multas', type: 'EXPENSE', nature: 'OCCASIONAL', essential: true },
      { name: 'Impostos', type: 'EXPENSE', nature: 'OCCASIONAL', essential: true },
    ],
  },
  { name: 'Outras despesas', type: 'EXPENSE', nature: 'VARIABLE', essential: false },
];

/**
 * Categorias de sistema (§8.4): não podem ser renomeadas nem apagadas.
 *
 * "Ajuste de saldo" existe nos DOIS tipos porque a reconciliação pode ser para
 * cima ou para baixo (UC-037), e o tipo da transação de ajuste segue a direção
 * da diferença. "Sem categoria" é o destino de quem importa sem classificar.
 */
export const SYSTEM_CATEGORIES: DefaultCategory[] = [
  { name: 'Ajuste de saldo', type: 'INCOME', isSystem: true },
  {
    name: 'Ajuste de saldo',
    type: 'EXPENSE',
    nature: 'OCCASIONAL',
    essential: true,
    isSystem: true,
  },
  { name: 'Sem categoria', type: 'INCOME', isSystem: true },
  { name: 'Sem categoria', type: 'EXPENSE', nature: 'VARIABLE', essential: false, isSystem: true },
];

/** Quantas categorias um workspace novo ganha, contando filhas e as de sistema. */
export function countDefaultCategories(): number {
  const count = (list: DefaultCategory[]): number =>
    list.reduce((acc, c) => acc + 1 + (c.children ? count(c.children) : 0), 0);
  return count(DEFAULT_CATEGORIES) + SYSTEM_CATEGORIES.length;
}
