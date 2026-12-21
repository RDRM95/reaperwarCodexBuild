import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KEY_GROUPS } from '@/ui/keysHelp';

/**
 * The owner, 20 Dec 2026: "shortcutes, use of use, gui". The list of controls shown by ? is only worth having if it
 * is the whole list: every key the battle's key handler answers to must be in it.
 */
describe('the list of controls', () => {
  const source = readFileSync('src/ui/app.ts', 'utf8');
  const handler = source.slice(source.indexOf('private onKeyDown(e: KeyboardEvent): void {'), source.indexOf('private onKeyUp(e: KeyboardEvent): void {'));
  const handled = [...handler.matchAll(/case '([^']+)':/g)].map((m) => m[1]);
  const entries = KEY_GROUPS.flatMap((g) => g.entries);
  const keys = new Set(entries.flatMap((e) => e.keys.map((k) => k.toLowerCase())));
  /** Keys that share an entry with another: where the entry's own words must name them. */
  const within: Record<string, [entry: string, words: string]> = { '=': ['+', '+'], ']': ['+', 'also ] and ['], '[': ['+', 'also ] and ['], z: ['8', '(Z: zoom)'] };
  const name: Record<string, string> = { ' ': 'space', escape: 'esc' };

  it('reads the battle\'s key handler', () => {
    expect(handled.length).toBeGreaterThan(25);
    expect(handled).toContain('m');
    expect(handled).toContain('?');
  });

  it('names every key the battle answers to', () => {
    for (const key of handled) {
      const shared = within[key];
      if (shared) {
        const entry = entries.find((e) => e.keys.some((k) => k.toLowerCase() === shared[0]));
        expect(entry, `the key "${key}"`).toBeDefined();
        expect(key === '=' || entry!.does.includes(shared[1]), `the key "${key}" in "${entry!.does}"`).toBe(true);
      } else expect(keys.has(name[key] ?? key), `the key "${key}"`).toBe(true);
    }
  });

  it('gives each entry its keys and what they do, and marks the system map as a system battle\'s', () => {
    for (const group of KEY_GROUPS) {
      expect(group.entries.length, group.title).toBeGreaterThan(0);
      for (const entry of group.entries) { expect(entry.keys.length).toBeGreaterThan(0); expect(entry.does.length).toBeGreaterThan(3); }
    }
    expect(KEY_GROUPS.flatMap((g) => g.entries).filter((e) => e.system).map((e) => e.keys[0])).toEqual(['N']);
  });
});
