/**
 * Tracks monotonic request IDs so an older slow async response never
 * overwrites state produced by a newer request.
 */
export class LatestRequestGuard {
  private latestId = 0;

  next(): number {
    this.latestId += 1;
    return this.latestId;
  }

  isLatest(requestId: number): boolean {
    return requestId === this.latestId;
  }
}
