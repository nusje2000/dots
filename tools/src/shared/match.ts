export const match = <T extends { kind: string }, R>(
  value: T,
  cases: { [K in T["kind"]]: (x: Extract<T, { kind: K }>) => R },
): R => cases[value.kind as T["kind"]](value as never);
