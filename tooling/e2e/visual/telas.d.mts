import type { Page } from '@playwright/test';

export interface Screen {
  name: string;
  path: string;
  persona?: string;
  type?: string;
  fail?: string;
  anonymous?: boolean;
  privacy?: boolean;
}

export const NOW: string;
export const PORT: number;
export const SIZES: Record<string, { width: number; height: number }>;
export const THEMES: Record<string, 'light' | 'dark'>;
export const SCREENS: Screen[];
export function resolve(path: string, ids: Record<string, string>): string;
export function settle(page: Page): Promise<void>;
