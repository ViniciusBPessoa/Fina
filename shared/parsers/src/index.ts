/**
 * Leitura de extrato bancário: OFX e CSV.
 *
 * Mora em shared/ porque os dois lados usam o MESMO código (§19.1): o worker
 * na importação de verdade e o browser no preview da tela de mapeamento de
 * colunas. Implementações diferentes fariam o usuário ver uma coisa na tela de
 * revisão e importar outra — e o teste de paridade em `index.test.ts` existe
 * para que isso nunca aconteça sem alguém perceber.
 */

export * from './types';
export * from './csv';
export * from './ofx';
export * from './notification';
export * from './sentence';
export * from './bank-presets';
