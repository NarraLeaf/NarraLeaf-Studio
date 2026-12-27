/** One queue per game. Different targets can proceed while a host is deciding an earlier request. */
export function createMutationQueue() {
    const tails = new Map<string, Promise<void>>();
    return (target: string, start: () => Promise<void>): Promise<void> => {
        const previous = tails.get(target);
        const result = previous ? previous.then(start, start) : Promise.resolve().then(start);
        tails.set(target, result);
        const release = () => {
            if (tails.get(target) === result) tails.delete(target);
        };
        void result.then(release, release);
        return result;
    };
}
