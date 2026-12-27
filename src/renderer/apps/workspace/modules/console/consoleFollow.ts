/** How far from the end still counts as being at it: about a line. */
const TAIL_SLACK_PX = 24;

/**
 * Whether the console goes on following new lines, asked on every scroll event.
 *
 * Following stops when the view moves UP, and not because the end is far away. The panel's own jump
 * to the newest line raises a scroll event too, and it is delivered a frame late: by then the next
 * lines are often in, the end is somewhere below, and a distance alone reads that as the author
 * having scrolled away. A build that logs two lines a few milliseconds apart stopped the console
 * half way that way, with nobody having touched it.
 */
export function followsConsoleTail(
    following: boolean,
    previousTop: number,
    view: { scrollTop: number; scrollHeight: number; clientHeight: number },
): boolean {
    if (view.scrollHeight - view.scrollTop - view.clientHeight < TAIL_SLACK_PX) {
        return true;
    }
    return following && view.scrollTop >= previousTop;
}
