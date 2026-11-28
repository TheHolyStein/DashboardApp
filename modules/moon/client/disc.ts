// Geometry of the lit part of the moon, for an SVG of unit radius centred on 0,0.
// The lit side is on the right for a waxing moon seen from the northern hemisphere; a southern observer sees the
// moon the other way round, so the side flips with the hemisphere.

/** `phase` is 0 at new, 0.5 at full. The path bounds the lit area: the lit limb plus the terminator ellipse. */
export function litPath(phase: number, southern: boolean): string {
  const c = Math.cos(2 * Math.PI * phase); // 1 at new, -1 at full, 0 at the quarters
  const litRight = phase < 0.5 !== southern;
  const side = litRight ? 1 : -1;
  // Limb: from the top to the bottom through the lit side. Sweep 1 is clockwise on screen.
  const limbSweep = litRight ? 1 : 0;
  // Terminator: from the bottom to the top, bulging to the lit side when gibbous and away from it when crescent.
  const termSweep = side * c > 0 ? 0 : 1;
  return `M 0 -1 A 1 1 0 0 ${limbSweep} 0 1 A ${Math.abs(c).toFixed(4)} 1 0 0 ${termSweep} 0 -1 Z`;
}
