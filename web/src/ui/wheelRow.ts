import { animator, cardSpans, type Span } from './scrollAnim';
import { isMouseNotch, wheelPixels, WHEEL_MS } from '../theme/smoothScroll';

/** Wheel quiet for this long: the gesture is over and the row settles on a card. */
export const WHEEL_IDLE_MS = 130;
export const SETTLE_MS = 260;
/** Moving less than this part of a card goes back to it; more goes on to the next card in the scroll direction. */
const COMMIT = 0.12;

/** Where the row rests after a wheel gesture that ended at `at`, heading `dir`. Always a card edge (or the row's end). */
export function settleTarget(at: number, dir: number, spans: Span[], max: number): number {
  if (!spans.length || at >= max - 1) return Math.max(0, Math.min(max, at));
  let i = 0;
  while (i + 1 < spans.length && spans[i + 1]!.start <= at) i++;
  const here = spans[i]!.start;
  const next = spans[i + 1]?.start ?? max;
  const part = next > here ? (at - here) / (next - here) : 0;
  const forward = dir > 0 ? part > COMMIT : part >= 1 - COMMIT;
  return Math.max(0, Math.min(max, forward ? next : here));
}

interface Gesture { goal: number; dir: number; timer: ReturnType<typeof setTimeout> }
const gestures = new WeakMap<HTMLElement, Gesture>();

/**
 * Scroll a card row sideways with a vertical wheel. Returns false (event untouched) for sideways or shift scrolling
 * and pinch zoom, which the browser handles natively.
 *
 * The row has CSS scroll snap, and the browser re-snaps after every scripted scroll: small steps were pulled straight
 * back to the card they started from, so the row shook in place. Snap is therefore off (`.tide-wheeling`) for the
 * whole gesture, the position is tracked here (scrollLeft rounds, which loses slow trackpad movement), and once the
 * wheel is quiet the row glides to a card edge, where turning snap back on moves nothing.
 */
export function wheelRow(e: WheelEvent, track: HTMLElement): boolean {
  if (e.shiftKey || e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return false;
  e.preventDefault();
  // Only the vertical delta: trackpads mix in a pixel of sideways drift, which must not replace it.
  const px = wheelPixels(e, track, 'y');
  const a = animator(track, 'x');
  const max = Math.max(0, track.scrollWidth - track.clientWidth);
  const prev = gestures.get(track);
  if (prev) clearTimeout(prev.timer);
  // A new gesture that starts while the row still settles carries on from where that was going.
  const from = prev ? prev.goal : a.target() ?? track.scrollLeft;
  const goal = Math.max(0, Math.min(max, from + px));
  track.classList.add('tide-wheeling');
  if (isMouseNotch(e)) a.to(goal, WHEEL_MS);
  else a.jump(goal);
  gestures.set(track, { goal, dir: Math.sign(px), timer: setTimeout(() => settle(track), WHEEL_IDLE_MS) });
  return true;
}

function settle(track: HTMLElement): void {
  const g = gestures.get(track);
  gestures.delete(track);
  // Grabbed with the mouse meanwhile: the drag decides where the row goes.
  if (!g || track.classList.contains('tide-dragging')) { track.classList.remove('tide-wheeling'); return; }
  const { spans, max } = cardSpans(track);
  const a = animator(track, 'x');
  a.to(settleTarget(g.goal, g.dir, spans, max), SETTLE_MS);
  const release = () => {
    if (gestures.has(track)) return; // a new gesture took over and releases it itself
    if (a.running()) { setTimeout(release, 50); return; }
    track.classList.remove('tide-wheeling');
  };
  setTimeout(release, SETTLE_MS);
}
