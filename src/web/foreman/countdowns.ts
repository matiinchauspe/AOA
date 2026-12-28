export function createCountdowns() {
  const waiting = new Map<number, { timer: ReturnType<typeof setTimeout>; go: () => void }>();
  /** Whoever takes it out is the only one that can send it. */
  const take = (id: number) => {
    const one = waiting.get(id);
    if (one) clearTimeout(one.timer);
    waiting.delete(id);
    return one?.go;
  };
  return {
    start(id: number, ms: number, go: () => void) {
      take(id);
      waiting.set(id, { go, timer: setTimeout(() => take(id)?.(), ms) });
    },
    hurry: (id: number) => take(id)?.(),
    /** False when it already went. */
    stop: (id: number) => take(id) !== undefined,
    stopAll: () => [...waiting.keys()].forEach(take),
  };
}
