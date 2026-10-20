import type { MetadataRoute } from 'next';

/**
 * O manifesto que torna a Fina instalável (etapa 11).
 *
 * POR QUE ISTO VALE A PENA. A aplicação é usada do celular — o layout mobile
 * foi feito para isso desde a etapa 10 —, mas sem manifesto ela é uma aba de
 * navegador: abre com barra de endereço, não tem ícone na tela inicial e some
 * quando a pessoa fecha as abas. É o maior salto de qualidade percebida por
 * menos código do projeto, porque a tela já estava pronta.
 *
 * `display: standalone` tira a barra de endereço. `start_url: '/'` cai na
 * raiz, que redireciona para o último espaço — e não para um `/w/{id}`
 * gravado, que apontaria para um espaço que pode ter sido apagado.
 *
 * As cores vêm dos mesmos tokens do tema (§11): `#3365de` é o `--primary` em
 * sRGB, e o fundo é o `--background` claro. O navegador pinta a tela de
 * abertura com eles antes de o React existir, então um valor fora do tema
 * apareceria como um flash de cor errada a cada abertura.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Fina — controle e planejamento financeiro',
    short_name: 'Fina',
    description: 'Controle o que entra e sai, e veja os próximos meses antes de eles chegarem.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f5f6f8',
    theme_color: '#3365de',
    lang: 'pt-BR',
    categories: ['finance', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      /**
       * O `maskable` é um arquivo SEPARADO, com margem, e não o mesmo ícone
       * repetido. O sistema recorta a arte num círculo (ou num quadrado com
       * cantos, dependendo do aparelho), e um ícone sem margem perde as
       * pontas — no nosso caso, o "F" sairia cortado.
       */
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      {
        name: 'Novo lançamento',
        short_name: 'Lançar',
        description: 'Registrar o que entrou ou saiu',
        url: '/?novo=1',
      },
    ],
  };
}
