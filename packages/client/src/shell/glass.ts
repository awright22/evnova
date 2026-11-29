/**
 * How large the screen is, for the stylesheets.
 *
 * A phone held sideways is 320 to 430 CSS pixels high, and the flight
 * instruments were laid out for a glass three times that. So the root says
 * when the glass is small, and the instruments answer by closing up and
 * moving to the top edge, the same move they make when the on-screen helm
 * needs the bottom corners for thumbs.
 *
 * An attribute and not a media query on its own, because two things ask for
 * that layout, a small glass and the on-screen helm, and one of them is a
 * setting. With both on the root a rule can name either.
 */

/**
 * Below this on either side, in CSS pixels, the glass is small.
 *
 * The desktop layout's own instruments stand 330 high in the two left
 * corners and need the rest of the edge for the scope, so this is where they
 * begin to run into each other.
 */
export const SMALL_GLASS_PX = 520;

/** Whether a glass this size is a small one. Pure, so it can be tested without a page. */
export function glassIsSmall(width: number, height: number): boolean {
  return width < SMALL_GLASS_PX || height < SMALL_GLASS_PX;
}

/**
 * Keep the root saying how large the glass is.
 *
 * Called once, before anything is drawn, so no screen is ever laid out for
 * the wrong one. Returns the function that stops it.
 */
export function watchGlass(): () => void {
  const apply = (): void => {
    document.documentElement.dataset.glass = glassIsSmall(window.innerWidth, window.innerHeight)
      ? 'small'
      : 'full';
  };
  apply();
  // A phone turned on its side is a resize. So is its address bar coming and
  // going, which changes the height by fifty pixels or so.
  window.addEventListener('resize', apply);
  // The page is not pinched larger: see `touch-action` on the page in
  // `base.css`. This says the same to an iPhone in its own older way, for
  // the versions of it that do not take the stylesheet's word.
  const noPinch = (event: Event): void => event.preventDefault();
  document.addEventListener('gesturestart', noPinch);
  return () => {
    window.removeEventListener('resize', apply);
    document.removeEventListener('gesturestart', noPinch);
  };
}
