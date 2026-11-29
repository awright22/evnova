/**
 * The one audio mix.
 *
 * Built on the first sound and kept for the session. The flight view used to
 * make its own and close it on unmount, which was fine while flying was the
 * only thing that made a noise — the stamp happens on the port screens,
 * where that view is long gone, and a second context per screen is both
 * wasteful and a second set of volumes to keep in step.
 *
 * Browsers refuse to start audio without a gesture. Every caller here is
 * already one: a key press in flight, a click on a stamp.
 */

import { AudioMix, type Volumes } from './mix.ts';

let mix: AudioMix | undefined;
/** What the captain has the volumes set to, for a mix that is not built yet. */
let wanted: Volumes | undefined;

/** The mix, made if it does not exist yet. */
export function sharedMix(): AudioMix {
  if (!mix) {
    mix = new AudioMix();
    // At the captain's volumes from its first note. Settings are applied
    // before any mix exists, so without this a mix was built at the
    // defaults and stayed there until a slider was next moved: music turned
    // off came back on every time the page was opened.
    if (wanted) mix.setVolumes(wanted);
  }
  return mix;
}

/** Set the volumes, on the mix if there is one and for the mix when there is. */
export function setMixVolumes(volumes: Volumes): void {
  wanted = volumes;
  mix?.setVolumes(volumes);
}

/** The mix if it has been made, without making one. */
export function existingMix(): AudioMix | undefined {
  return mix;
}
