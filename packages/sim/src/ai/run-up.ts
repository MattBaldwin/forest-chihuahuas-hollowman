/**
 * How fast an enemy runs `since` seconds after a blow last held it, staggered or pushed back (#310):
 * from a walk to its full run over `runUpMs`. The run it is on anyway is untouched.
 */
export function runUpSpeed(
  def: { readonly walkSpeed: number; readonly runSpeed: number; readonly runUpMs: number },
  since: number,
): number {
  if (since * 1000 >= def.runUpMs) return def.runSpeed;
  return def.walkSpeed + (def.runSpeed - def.walkSpeed) * ((since * 1000) / def.runUpMs);
}
