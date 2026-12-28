/**
 * The name said ahead of the player (#315), unless the guide's marker already says it (#393
 * review: a second, grey "Supply crate" stood in mid-screen while the marker named the crate).
 * One name is enough.
 */
export function aheadBesideGuide(ahead: string | null, guideName: string | null): string | null {
  if (ahead === null) return null;
  return guideName !== null && guideName.toLowerCase() === ahead.toLowerCase() ? null : ahead;
}
