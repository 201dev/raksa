let injectedNowMs: number | null = null;

export function getServerNowMs(): number {
  return injectedNowMs ?? Date.now();
}

export function setTestClock(nowMs: number): void {
  injectedNowMs = nowMs;
}

export function clearTestClock(): void {
  injectedNowMs = null;
}
