/**
 * Time to pay.
 *
 * Spec section 19 gives two different things to two different offences. A
 * captain who fires on lawful traffic in the Home Roads is wanted: "patrols
 * engage, and ports refuse you until you pay a fine". A captain caught with
 * a monopoly good suffers "confiscation and a composition", and nothing is
 * said about patrols. The game keeps one figure for both — what a captain
 * owes the Court — and reads any debt at all as posted, so a seizure made
 * the patrol that had just taken the goods open fire on the hull it had
 * taken them from, at hailing distance, before the notice could be read.
 *
 * So a composition entered for a seizure is a fine before it is a warrant.
 * The Court allows a while to settle it alongside, and posts the captain
 * only if that runs out with the money still owing. A composition for firing
 * on somebody is allowed nothing, and ends an allowance already running.
 *
 * Kept by account and not by room, so the allowance follows a captain down a
 * lane: a hull is scanned where it launches, and the next thing a captain
 * who has just launched does is spool. It is not written to the database. A
 * restart ends every allowance, which is the Court's side to err on and not
 * worth a column.
 *
 * The clock is the one hulls fly on, not the world's: an allowance is time
 * to reach a berth, and the soak runs the economy at many times the speed
 * anything in a room moves.
 */
export class Court {
  /** When each captain's allowance runs out, in the clock's milliseconds. */
  private readonly until = new Map<string, number>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  /**
   * Allow a captain this long to settle, and say how long they have.
   *
   * An allowance already running is not extended: a second seizure inside
   * the first one's time is more owed against the same deadline, or a
   * captain could keep the Court waiting for as long as they kept being
   * caught.
   */
  allow(accountId: string, seconds: number): number {
    const running = this.left(accountId);
    if (running > 0) return running;
    if (!(seconds > 0)) return 0;

    this.until.set(accountId, this.now() + seconds * 1000);
    return seconds * 1000;
  }

  /** What is left of a captain's allowance in milliseconds, or nothing. */
  left(accountId: string): number {
    const until = this.until.get(accountId);
    if (until === undefined) return 0;

    const left = until - this.now();
    if (left <= 0) {
      this.until.delete(accountId);
      return 0;
    }
    return left;
  }

  /** The matter is closed: settled, or overtaken by something the Court does not wait on. */
  close(accountId: string): void {
    this.until.delete(accountId);
  }
}
