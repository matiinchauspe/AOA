import { join } from "node:path";
import type { Places } from "./places";

export const placesIn = (root: string): Places => ({ yunque: join(root, ".yun"), projects: join(root, "code") });
