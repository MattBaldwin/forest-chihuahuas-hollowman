/**
 * "Too tired" at a refused button (#296 round 12 blind review): a press the player can't afford
 * (Attack, Dodge or Block, too tired) says so in words where it happened, beside its dull shake.
 * Once per tired spell, not per press: the first refused press says it, later ones only shake,
 * until the player can afford everything again.
 */

/** How long the words show, ms (they fade in and out within it). */
export const TIRED_WORD_MS = 1400;

export class TiredWord {
  private said = false;

  /** What the player can't afford changed (`CANT` bits): rested again (0), a new spell starts. */
  afford(cant: number): void {
    if (cant === 0) this.said = false;
  }

  /** A press began; true when it was refused and this spell has not said it yet. */
  press(refused: boolean): boolean {
    if (!refused || this.said) return false;
    this.said = true;
    return true;
  }
}
