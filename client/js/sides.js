// Friend or foe colours.
// Everything that tells the player whose side somebody is on is coloured by RELATION, not by faction: the player's own side is
// green and the other side is red, whichever of the two teams the server put him in. That covers the markers above heads, name
// tags, minimap, compass, score line, scoreboard, kill feed, announcements, and the identification lights in the world (lamps on
// turrets and drones, tank markings, the Falcon's beacon).
// Uniforms, shields and ability effects keep their faction colours (TEAMS[].color in shared/config.js, GLOW in gfx/).
//
// HUD elements carry the class t0 / t1 (the team number) as before; sides.set() points the CSS variables --t0 / --t1 at
// --ally / --foe (css/ui.css), so those classes need no change. Canvas and 3D code asks sides.color(team).
export const SIDE = { ally: '#52ee72', foe: '#ff4638' };
/** the same two colours for additive particles (linear rgb, brighter than 1 so that they bloom) */
export const SIDE_GLOW = { ally: [0.45, 2.8, 0.8], foe: [3.0, 0.7, 0.35] };

let mine = 0;
export const sides = {
  /** the local player's team (0 or 1); call it as soon as the server says which, before anything of the room is drawn */
  set(team) {
    mine = team ? 1 : 0;
    const s = document.documentElement.style;
    s.setProperty('--t' + mine, 'var(--ally)'); s.setProperty('--t' + (1 - mine), 'var(--foe)');
  },
  get team() { return mine; },
  ally(team) { return team === mine; },
  color(team) { return team === mine ? SIDE.ally : SIDE.foe; },
  glow(team) { return team === mine ? SIDE_GLOW.ally : SIDE_GLOW.foe; },
  label(team) { return team === mine ? '我方' : '敌方'; },
};
