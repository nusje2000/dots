import { basename } from "node:path";

export type RepoFiles = { root: string; byName: Map<string, string[]> };

export const parseLsFiles = (output: string): string[] => [...new Set(output.split("\0").filter(Boolean))];

export const indexFiles = (root: string, paths: string[]): RepoFiles => ({
  root,
  byName: paths.reduce((byName, path) => {
    const name = basename(path);
    byName.set(name, [...(byName.get(name) ?? []), path]);
    return byName;
  }, new Map<string, string[]>()),
});

export const isBareRelative = (path: string) => !/^(?:\/|~|\.{1,2}\/)/.test(path);

export const suffixMatches = (files: RepoFiles, mention: string): string[] =>
  (files.byName.get(basename(mention)) ?? []).filter((path) => path === mention || path.endsWith(`/${mention}`));
