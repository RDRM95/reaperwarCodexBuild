import { assignSlots } from '@/simulation/formations';
import { FORMATION_LABELS, FORMATION_NOTES, type FormationType } from '@/simulation/types';

/**
 * A formation as a small picture: a sample fleet (two heavy ships, six cruisers, ten frigates) set out by the same
 * rule the battle uses, seen from above with the enemy to the top. It is the formation, not a drawing of it: if
 * the rule changes, so does the picture.
 */
const SAMPLE = [
  ...Array.from({ length: 2 }, (_, i) => ({ id: `d${i}`, role: 'dreadnought' as const, lengthKm: 0.9 })),
  ...Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, role: 'cruiser' as const, lengthKm: 0.5 })),
  ...Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, role: 'frigate' as const, lengthKm: 0.17 })),
];
const SIZE = { dreadnought: 2.2, cruiser: 1.5, frigate: 0.95 } as const;

/** Where each sample ship stands in a box `width` by `height`, with a margin: for the picture and for its test. */
export function formationDots(formation: FormationType, width = 44, height = 30, margin = 4): { x: number; y: number; r: number; role: string }[] {
  const slots = assignSlots(SAMPLE, formation, 1);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of slots.values()) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const scale = Math.min((width - 2 * margin) / Math.max(1e-6, maxX - minX), (height - 2 * margin) / Math.max(1e-6, maxZ - minZ));
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  return SAMPLE.map((ship) => { const p = slots.get(ship.id)!; return { x: width / 2 + (p.x - cx) * scale, y: height / 2 - (p.z - cz) * scale, r: SIZE[ship.role], role: ship.role }; });
}

export function formationGlyph(formation: FormationType): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 44 30'); svg.setAttribute('width', '44'); svg.setAttribute('height', '30'); svg.setAttribute('aria-hidden', 'true');
  for (const dot of formationDots(formation)) {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', dot.x.toFixed(1)); c.setAttribute('cy', dot.y.toFixed(1)); c.setAttribute('r', String(dot.r)); c.setAttribute('class', `fg-${dot.role}`);
    svg.append(c);
  }
  return svg;
}

/** The name of a formation and what it is for, as one line for a tool-tip or a message. */
export const formationTitle = (formation: FormationType): string => `${FORMATION_LABELS[formation]}: ${FORMATION_NOTES[formation]}`;
