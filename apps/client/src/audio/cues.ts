/**
 * One-off sounds the scene asks for at the moment it draws them (#310): a blow on the frame it is
 * seen to land. The scene does not hold the audio (which may not be running yet); it says what
 * happened here, and the game's audio, when there is one, plays it.
 */
export type CuePlayer = (sound: string, x: number, y: number, z: number, gain: number) => void;

let player: CuePlayer | null = null;

/** The game's audio takes the cues (null: nobody does). */
export function setCuePlayer(p: CuePlayer | null): void {
  player = p;
}

export function playCue(sound: string, x: number, y: number, z: number, gain = 1): void {
  player?.(sound, x, y, z, gain);
}
