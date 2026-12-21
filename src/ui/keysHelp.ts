import { el } from './dom';

/**
 * Every control in a battle, in one place.
 *
 * The owner, 20 Dec 2026: "shortcutes, use of use, gui". A battle answers to some thirty keys and half a dozen
 * uses of the mouse, and the only place they were written down was the tool-tips of the buttons that have them.
 * `?` (or F1, or the Keys button) shows them all; the same key, Escape or a click puts them away.
 *
 * This list is the reference: a key added to the battle's key handler belongs here too (tests/keys-help.test.ts
 * holds the two together).
 */
export interface KeyEntry { keys: string[]; does: string; system?: boolean }
export interface KeyGroup { title: string; entries: KeyEntry[] }

export const KEY_GROUPS: KeyGroup[] = [
  { title: 'Time', entries: [
    { keys: ['Space'], does: 'Pause and resume' },
    { keys: ['+', '-'], does: 'Faster, slower (also ] and [)' },
  ] },
  { title: 'Looking', entries: [
    { keys: ['Wheel'], does: 'Zoom: ships, then the sensors plot' },
    { keys: ['Left-drag'], does: 'Turn the camera' },
    { keys: ['Double-click'], does: 'Go to a ship, a fleet or a spot' },
    { keys: ['M'], does: 'Sensors: the whole field as a plot' },
    { keys: ['N'], does: 'System map (a system battle)', system: true },
    { keys: ['T'], does: 'Theatre: the battle with nothing over it' },
    { keys: ['H'], does: 'Hide and show the panels' },
    { keys: ['O'], does: 'Fleet labels and markers on and off' },
  ] },
  { title: 'Cameras', entries: [
    { keys: ['1'], does: 'Tactical' }, { keys: ['2'], does: 'Cinematic' }, { keys: ['3'], does: 'Follow a ship' }, { keys: ['4'], does: 'Free flight (W A S D, Q E)' },
    { keys: ['5'], does: 'Ride a round' }, { keys: ['6'], does: 'The Reapers\' side' }, { keys: ['7'], does: 'Command' }, { keys: ['8'], does: 'Gun camera (Z: zoom)' },
    { keys: ['9'], does: 'Bridge' }, { keys: ['0'], does: 'Chase' }, { keys: ['G'], does: 'Cut to the gun camera when a main gun fires' },
  ] },
  { title: 'Choosing', entries: [
    { keys: ['Click'], does: 'Choose a ship or a fleet' },
    { keys: ['Tab'], does: 'Choose your next fleet' },
    { keys: ['B'], does: 'Area select: then left-drag over ships' },
  ] },
  { title: 'Orders', entries: [
    { keys: ['Right-click'], does: 'Move there, or attack that ship' },
    { keys: ['Shift'], does: 'With a move: set its height' },
    { keys: ['X'], does: 'Hold where you are' },
    { keys: ['V'], does: 'Back to your fleet' },
    { keys: ['C'], does: 'Take the helm of the ship you are with (W A S D)' },
    { keys: ['L'], does: 'Long rail: fire down a line (then click)' },
    { keys: ['J'], does: 'FTL: jump your fleets to just outside the enemy\'s guns' },
    { keys: ['F'], does: 'Next formation (Shift+F: the one before)' },
  ] },
  { title: 'This list', entries: [
    { keys: ['?', 'F1'], does: 'Show and hide these keys' },
    { keys: ['Esc'], does: 'Menu (or leave theatre, or put this away)' },
  ] },
];

/** The panel of keys. `system` says whether this is a system battle (its key is left out of any other). */
export function buildKeysHelp(system: boolean, close: () => void): HTMLElement {
  const groups = KEY_GROUPS.map((g) => el('div', { class: 'keys-group' }, [
    el('h4', {}, g.title.toUpperCase()),
    ...g.entries.filter((e) => system || !e.system).map((e) => el('div', { class: 'keys-row' }, [
      el('span', { class: 'keys-keys' }, e.keys.map((k) => el('kbd', {}, k))),
      el('span', { class: 'keys-does' }, e.does),
    ])),
  ]));
  return el('div', { class: 'keys-help', 'data-hud': 'keys-help', onclick: (ev: Event) => { if (ev.target === ev.currentTarget) close(); } }, [
    el('div', { class: 'keys-card' }, [
      el('div', { class: 'keys-head' }, [el('b', {}, 'CONTROLS'), el('button', { class: 'btn small', 'data-action': 'keys-close', onclick: close }, 'Close (?)')]),
      el('div', { class: 'keys-groups' }, groups),
    ]),
  ]);
}
