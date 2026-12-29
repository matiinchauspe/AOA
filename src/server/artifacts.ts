import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ArtifactFile } from "../model/tickets";

export type ArtifactPath = Omit<ArtifactFile, "text"> & { path: string };

const artifactsDir = (yunque: string) => join(yunque, "artifacts");

export const foldersIn = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((name) => statSync(join(dir, name), { throwIfNoEntry: false })?.isDirectory()).toSorted() : []);

export const artifactFolders = (yunque: string) => foldersIn(artifactsDir(yunque));

export function filesOf(yunque: string, folder: string, feature: string): ArtifactPath[] {
  const root = join(artifactsDir(yunque), folder, feature);
  const list = (dir: string, kind: ArtifactFile["kind"]): ArtifactPath[] =>
    existsSync(dir)
      ? readdirSync(dir)
          .filter((file) => file.endsWith(".md"))
          .map((file) => ({ feature, kind: file === "map.md" ? "map" : kind, file, path: join(dir, file) }))
      : [];
  return [...list(root, "implementation"), ...list(join(root, "decisions"), "decision")];
}

export const featuresOf = (yunque: string, folder: string) => foldersIn(join(artifactsDir(yunque), folder));
