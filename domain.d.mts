export function check(ok: unknown, message: string, status?: number): asserts ok;
export function day(value: unknown): string;
export function zone(value: unknown): string;
export function local(instant: string | number, timeZone: string): string;
export function instant(value: unknown, timeZone: string): string | null;
export function currency(value: unknown): string;
export function digits(code: string): number;
export function minor(input: unknown, code: string, allowZero?: boolean): bigint;
type Trip = {start: string; end: string; zone: string; currency: string};
type Data = Record<string, unknown>;
type Totals = {paid: string; owed: string; net: string};
export function schedule(data: Data, room: Trip): Data;
export function reservation(data: Data, room: Trip): {key: string; kind: string; data: Data}[];
export function expense(data: Data, base: string, allowed: Set<string>): Data;
export function settle(items: {kind: string; data: Data}[]): {
  people: Record<string, Totals>;
  suggestions: {from: string; to: string; minor: string}[];
};
