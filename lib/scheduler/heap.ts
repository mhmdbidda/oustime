/**
 * Generic binary heap. `compare(a, b)` must return a negative number when
 * `a` has higher priority than `b` (a is popped first), a positive number
 * when `b` has higher priority, and 0 for equal priority.
 */
export class BinaryHeap<T> {
  private readonly items: T[] = [];

  constructor(private readonly compare: (a: T, b: T) => number) {}

  get size(): number {
    return this.items.length;
  }

  push(item: T): void {
    this.items.push(item);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): T | undefined {
    const top = this.items[0];
    if (top === undefined) return undefined;
    const last = this.items.pop() as T;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.bubbleDown(0);
    }
    return top;
  }

  private bubbleUp(index: number): void {
    let current = index;
    while (current > 0) {
      const parent = Math.floor((current - 1) / 2);
      const parentItem = this.items[parent] as T;
      const currentItem = this.items[current] as T;
      if (this.compare(currentItem, parentItem) >= 0) break;
      this.items[parent] = currentItem;
      this.items[current] = parentItem;
      current = parent;
    }
  }

  private bubbleDown(index: number): void {
    let current = index;
    for (;;) {
      const left = current * 2 + 1;
      const right = left + 1;
      let best = current;
      const bestItem = (): T => this.items[best] as T;
      if (left < this.items.length && this.compare(this.items[left] as T, bestItem()) < 0) {
        best = left;
      }
      if (right < this.items.length && this.compare(this.items[right] as T, bestItem()) < 0) {
        best = right;
      }
      if (best === current) break;
      const currentItem = this.items[current] as T;
      this.items[current] = this.items[best] as T;
      this.items[best] = currentItem;
      current = best;
    }
  }
}
