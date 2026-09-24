// Configuração ESLint da Fina.
//
// Além das regras normais de TypeScript, este arquivo implementa a REGRA DE
// DEPENDÊNCIA da §4.3 do ARQUITETURA.md. Ela não é uma boa intenção: cada
// fronteira abaixo quebra o `pnpm lint` e, portanto, o CI.
//
//   frontend/web         ──►  shared/*
//   backend/apps/*       ──►  shared/*  backend/packages/{core, events}
//   backend/packages/core    ──►  shared/*  backend/packages/{domain, db, events}
//   backend/packages/events  ──►  shared/contracts
//   backend/packages/domain  ──►  shared/*            (nada de I/O)
//   backend/packages/db      ──►  (só Prisma)
//   shared/*                 ──►  (nada do projeto)
//
// As fronteiras são verificadas pelo ESPECIFICADOR do import (o texto escrito
// no `from`), não pelo caminho resolvido: como todo cruzamento entre pacotes
// acontece por nome (`@fina/core`), a checagem é exata. Os padrões de caminho
// (`**/backend/**`) fecham a porta de trás dos imports relativos que tentem
// escapar do próprio bloco.

import tseslint from 'typescript-eslint';

const BACKEND_PACKAGES = [
  '@fina/core',
  '@fina/core/**',
  '@fina/domain',
  '@fina/domain/**',
  '@fina/db',
  '@fina/db/**',
  '@fina/events',
  '@fina/events/**',
];

const INFRA_LIBS = ['@prisma/client', '@prisma/client/**', 'nats', 'argon2'];

const NEST_LIBS = ['@nestjs/*', '@nestjs/**', 'express', 'express/**'];

const CROSS_BLOCK_PATHS = ['**/backend/**', '**/frontend/**'];

/** Monta a regra `no-restricted-imports` a partir de grupos rotulados. */
function fence(...groups) {
  return {
    '@typescript-eslint/no-restricted-imports': [
      'error',
      { patterns: groups.filter((g) => g.group.length > 0) },
    ],
  };
}

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/.turbo/**',
      '**/coverage/**',
      '**/generated/**',
      '**/*.config.js',
      '**/*.config.mjs',
      '**/next-env.d.ts',
    ],
  },

  // ---------------------------------------------------------------- base TS
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      eqeqeq: ['error', 'smart'],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },

  // -------------------------------------------------- shared/* é folha
  {
    files: ['shared/*/src/**/*.{ts,tsx}'],
    rules: fence(
      {
        group: [...BACKEND_PACKAGES, ...INFRA_LIBS, ...NEST_LIBS],
        message:
          'shared/ é folha: não pode importar nada do backend nem de infraestrutura. Se o front e o back precisam disso, o código desce para shared/.',
      },
      {
        group: CROSS_BLOCK_PATHS,
        message: 'shared/ não enxerga frontend/ nem backend/ (§4.3).',
      },
    ),
  },

  // ------------------------------------- frontend nunca importa o backend
  {
    files: ['frontend/**/*.{ts,tsx}'],
    rules: fence(
      {
        group: [...BACKEND_PACKAGES, ...INFRA_LIBS, ...NEST_LIBS],
        message:
          'O front não importa o back (§4.3). Use @fina/contracts, @fina/utils ou @fina/parsers — ou exponha um endpoint.',
      },
      {
        group: ['**/backend/**'],
        message: 'O front não importa o back (§4.3), nem por caminho relativo.',
      },
    ),
  },

  // ------------------------------- domain é puro: nenhuma forma de I/O
  {
    files: ['backend/packages/domain/src/**/*.ts'],
    rules: fence(
      {
        group: [
          '@fina/core',
          '@fina/core/**',
          '@fina/db',
          '@fina/db/**',
          '@fina/events',
          '@fina/events/**',
          ...INFRA_LIBS,
          ...NEST_LIBS,
        ],
        message:
          'domain é puro: sem banco, sem fila, sem framework (§4.3). Receba os dados por parâmetro e deixe o core buscá-los.',
      },
      {
        group: ['node:fs', 'node:fs/**', 'fs', 'node:net', 'net', 'node:http', 'http'],
        message: 'domain não faz I/O (§4.3).',
      },
    ),
  },

  // ---------------------- core é aplicação: conhece banco, não conhece HTTP
  {
    files: ['backend/packages/core/src/**/*.ts'],
    rules: fence({
      group: NEST_LIBS,
      message:
        'core não conhece o framework HTTP (§4.3): o worker usa este mesmo código. Deixe Nest e Express em backend/apps/.',
    }),
  },

  // ------------- apps só escrevem pelo core; Prisma direto é proibido
  {
    files: ['backend/apps/*/src/**/*.ts'],
    rules: fence({
      group: ['@prisma/client', '@prisma/client/**', '@fina/db', '@fina/db/**'],
      message:
        'API e worker não falam com o Prisma direto (§4.3): isso fura o caminho único de escrita e some com a auditoria e o outbox. Use um caso de uso de @fina/core.',
    }),
  },

  // ---------------------------------------- exceção dos apps NestJS
  // Com `emitDecoratorMetadata`, a classe injetada precisa estar no bundle em
  // tempo de execução: o Nest lê o metadado do construtor para resolver a
  // dependência. `import type` apaga o import na compilação e a injeção falha
  // com "Nest can't resolve dependencies". A regra vale no resto do repositório.
  {
    files: ['backend/apps/*/src/**/*.ts'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },

  // -------------------------------------------------------------- testes
  {
    files: ['**/*.test.ts', '**/*.spec.ts', '**/test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
    },
  },
);
