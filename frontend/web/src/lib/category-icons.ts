import {
  ArrowLeftRight,
  Baby,
  Bike,
  BookOpen,
  Briefcase,
  Car,
  CircleDollarSign,
  Dog,
  Droplets,
  Dumbbell,
  Fuel,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Landmark,
  Laptop,
  Pill,
  Plane,
  Receipt,
  Scissors,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Sofa,
  Sparkles,
  Stethoscope,
  TrendingUp,
  Tv,
  Undo2,
  UtensilsCrossed,
  Wifi,
  Wine,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/**
 * O ícone de uma categoria, pelo nome.
 *
 * É apresentação, não dado: a categoria não guarda ícone no catálogo padrão, e
 * um extrato em que toda linha tem o mesmo círculo cinza obriga a ler cada
 * descrição para achar o mercado. Com o ícone, o olho acha antes de ler —
 * é o que os apps de banco fazem.
 *
 * A busca é por palavra-chave no nome normalizado, então serve também para as
 * categorias que a pessoa cria ("Mercado do mês" cai em `mercado`). O que não
 * casa com nada recebe o ícone genérico do tipo.
 */
const RULES: ReadonlyArray<[RegExp, LucideIcon]> = [
  [/salari|pagamento|holerite|pro-labore/, Briefcase],
  [/renda extra|freela|bico/, Sparkles],
  [/rendiment|investiment|dividend|juros recebid/, TrendingUp],
  [/reembols|estorno|devoluc/, Undo2],
  [/presente|doac/, Gift],
  [/aluguel|financiamento|moradia|condomin|casa\b/, House],
  [/energia|luz/, Zap],
  [/agua|saneamento/, Droplets],
  [/internet|telefon|celular/, Wifi],
  [/supermercado|mercado|feira|hortifruti|alimentac/, ShoppingCart],
  [/delivery|ifood/, Bike],
  [/restaurante|lanche|padaria|cafe/, UtensilsCrossed],
  [/bar|passeio|balada|vinho|bebida/, Wine],
  [/combustivel|gasolina|posto/, Fuel],
  [/manutenc|mecanic|oficina/, Wrench],
  [/transporte|aplicativo|uber|onibus|metro|ipva|veiculo|carro|estacionamento|pedagio/, Car],
  [/plano de saude|saude/, HeartPulse],
  [/farmacia|remedio/, Pill],
  [/consulta|exame|medic|dentist/, Stethoscope],
  [/mensalidade|escola|faculdade|educac/, GraduationCap],
  [/curso|livro/, BookOpen],
  [/assinatura|streaming|netflix|spotify/, Tv],
  [/viage|hotel|passage/, Plane],
  [/roupa|calcado|vestuario/, Shirt],
  [/eletronic|computador|notebook/, Laptop],
  [/decorac|movel|moveis/, Sofa],
  [/cabelo|estetica|beleza|cuidados/, Scissors],
  [/academia|esporte/, Dumbbell],
  [/pet|cachorro|gato|veterinar/, Dog],
  [/crianca|filho|bebe/, Baby],
  [/tarifa|banco|imposto|juros|multa/, Landmark],
  [/compras|shopping/, ShoppingBag],
  [/ajuste/, CircleDollarSign],
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

export function categoryIcon(
  categoryName: string | null | undefined,
  type?: 'INCOME' | 'EXPENSE' | 'TRANSFER',
): LucideIcon {
  if (type === 'TRANSFER') return ArrowLeftRight;
  if (categoryName) {
    const name = normalize(categoryName);
    for (const [pattern, Icon] of RULES) if (pattern.test(name)) return Icon;
  }
  return type === 'INCOME' ? CircleDollarSign : Receipt;
}
