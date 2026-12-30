// When the viewer deletes or leaves a task themselves, the server also sends them
// `task:removed`. The action handler shows its own toast and redirects, so TaskRealtime
// skips its "You were removed" toast for tasks listed here.
const expected = new Set<string>();

export function expectRemoval(taskId: string): void {
  expected.add(taskId);
}

export function cancelExpectedRemoval(taskId: string): void {
  expected.delete(taskId);
}

export function isRemovalExpected(taskId: string): boolean {
  return expected.has(taskId);
}
