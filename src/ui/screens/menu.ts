import type { App } from '../app';
import { el } from '../dom';
import { SCENARIOS } from '@/scenarios';
import { SOL_SCENARIOS } from '@/system/solScenario';

export function renderMenu(app: App): HTMLElement {
  const rules = app.currentRules();
  const lastScenario = SCENARIOS.find((s) => s.id === app.prefs.lastScenarioId) ?? SCENARIOS[0];
  const item = (label: string, onClick: (() => void) | undefined, tag?: string, primary = false) =>
    el(
      'button',
      {
        class: `btn ${primary ? 'primary' : ''} ${onClick ? '' : 'disabled'}`,
        onclick: onClick
          ? () => {
              app.playUi('ui_click');
              onClick();
            }
          : () => app.toast('NOT YET IMPLEMENTED — SEE ROADMAP'),
        onmouseenter: () => app.playUi('ui_hover'),
        'data-menu': label.toLowerCase().replace(/[^a-z]+/g, '-'),
      },
      [label, tag ? el('span', { class: 'tag' }, tag) : null],
    );

  const left = el('div', { class: 'menu-left' }, [
    el('div', { class: 'menu-title' }, ['MASS EFFECT 3', el('span', {}, 'REAPER WAR SIMULATOR')]),
    el('div', { class: 'menu-tagline' }, 'CHANGE THE VARIABLES. CHANGE THE WAR.'),
    item('New Galactic Campaign', () => app.show('campaign_setup')),
    item('Quick Battle', () => app.show('briefing', { scenarioId: lastScenario.id }), undefined, true),
    item('Custom Battle', () => app.show('custom')),
    item('Sol System Battle', () => chooseSol(), 'NEW'),
    item('AU Worlds & Civilizations', () => app.show('au_hub'), 'AU'),
    item('Alternate Timelines', () => app.show('timelines')),
    item('Canon vs AU Comparison', () => app.show('comparison')),
    item('Fleet Database', () => app.show('database')),
    item('Codex', () => app.show('codex')),
    item('Scenario Editor', () => app.show('custom'), 'VIA CUSTOM'),
    item('Load Game', () => app.show('saves'), app.campaign ? 'IN PROGRESS' : undefined),
    item('Settings', () => app.show('settings')),
    el('div', { class: 'menu-foot' }, [
      'Unofficial, non-commercial fan project. Mass Effect is a trademark of Electronic Arts / BioWare. No game assets are used; all models, audio and text are original.',
      el('br'),
      el('span', { class: 'mono' }, `v${__APP_VERSION__} · timeline: ${rules.name}`),
    ]),
  ]);

  const info = el('div', { class: 'panel menu-info' }, [
    el('div', { class: 'panel-title' }, ['ACTIVE TIMELINE', el('span', { class: `badge ${rules.category}` }, rules.category)]),
    el('h3', {}, rules.name),
    el('p', { class: 'dim' }, rules.tagline),
    el('p', {}, rules.description.slice(0, 260) + (rules.description.length > 260 ? '…' : '')),
    el('div', { class: 'row' }, [
      el('button', { class: 'btn small', onclick: () => app.show('timelines') }, 'Change timeline'),
      el('button', { class: 'btn small primary', onclick: () => app.show('briefing', { scenarioId: 'battle_of_earth' }) }, 'Battle of Earth'),
    ]),
  ]);

  // The battles for Sol, to choose between: shown in place of the timeline panel.
  const sol = el('div', { class: 'panel menu-sol', 'data-sol': 'chooser' }, [
    el('div', { class: 'panel-title' }, ['SOL SYSTEM BATTLE', el('span', { class: 'badge' }, rules.name)]),
    el('p', { class: 'dim' }, 'A battle across the whole system, at true distances: fleets cross between Earth, Luna, Mars, Jupiter, Saturn and the Charon Relay. Fought under the active timeline.'),
    ...SOL_SCENARIOS.map((s) => el('div', { class: 'sol-choice' }, [
      el('h3', {}, s.name), el('p', {}, s.blurb),
      el('button', { class: 'btn small primary', 'data-sol': s.id, onclick: () => app.startSolSystem(s.id) }, `Fight ${s.name}`),
    ])),
    el('div', { class: 'row' }, [el('button', { class: 'btn small', 'data-sol': 'back', onclick: () => { sol.style.display = 'none'; info.style.display = ''; } }, 'Back')]),
  ]);
  sol.style.display = 'none';
  // Shown outright: on a narrow screen the panels of this column are hidden by the stylesheet, and this one is a choice the player has to make.
  function chooseSol(): void { info.style.display = 'none'; sol.style.display = 'block'; }

  const right = el('div', { class: 'menu-right' }, [el('div', { class: 'grid-bg' }), info, sol]);
  return el('div', { class: 'screen' }, [el('div', { class: 'menu' }, [left, right])]);
}
