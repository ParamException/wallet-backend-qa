import { randomUUID } from 'node:crypto';
import type { NewPlayer } from './api';

/** A unique address per call, so parallel tests never share a player. */
export function uniqueEmail(tag = 'player'): string {
  return `${tag}.${randomUUID().slice(0, 8)}@example.test`;
}

export function buildPlayer(overrides: Partial<NewPlayer> = {}): NewPlayer {
  return {
    email: uniqueEmail(),
    password: 'Str0ngPassw0rd',
    dateOfBirth: '1990-05-14',
    welcomeBonus: false,
    ...overrides,
  };
}

/** Date of birth (YYYY-MM-DD) of someone whose `years`th birthday is today (UTC). */
export function birthdayYearsAgo(years: number, today = new Date()): string {
  const birth = new Date(Date.UTC(today.getUTCFullYear() - years, today.getUTCMonth(), today.getUTCDate()));
  return birth.toISOString().slice(0, 10);
}

/** Whole cents as the API shows them: 5000 -> "50.00". */
export const money = (cents: number): string => (cents / 100).toFixed(2);
