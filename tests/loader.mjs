import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;

    if (target.startsWith("@/")) {
      const candidate = path.join(projectRoot, "src", target.slice(2));
      const withExt = fs.existsSync(`${candidate}.ts`)
        ? `${candidate}.ts`
        : path.join(candidate, "index.ts");
      return nextResolve(pathToFileURL(withExt).href, context);
    }

    if (
      (target.startsWith("./") || target.startsWith("../")) &&
      !path.extname(target) &&
      context.parentURL
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidate = path.resolve(parentDir, target);
      if (fs.existsSync(`${candidate}.ts`)) {
        return nextResolve(pathToFileURL(`${candidate}.ts`).href, context);
      }
    }

    return nextResolve(specifier, context);
  },
});
