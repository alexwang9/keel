import { describe, expect, it } from "vitest";
import { CONTEXT_LIMITS } from "@/lib/github/repo-context/schema";
import {
  capTree,
  contextFilePaths,
  fileBudget,
  isListable,
  isSensitive,
  truncateUtf8,
} from "@/lib/github/repo-context/select";

describe("isSensitive", () => {
  it.each([
    ".env",
    ".env.local",
    ".env.example",
    "apps/web/.env.production",
    "certs/server.pem",
    "deploy/tls.key",
    "id_rsa",
    "home/.ssh/id_ed25519.pub",
    "config/credentials.json",
    "secrets/db.yaml",
    "src/lib/secret-store.ts",
    ".npmrc",
    ".netrc",
  ])("flags %s", (path) => {
    expect(isSensitive(path)).toBe(true);
  });

  it.each(["README.md", "src/env.ts", "src/lib/env.test.ts", "docs/keys.md", "environment.md"])(
    "allows %s",
    (path) => {
      expect(isSensitive(path)).toBe(false);
    },
  );
});

describe("isListable", () => {
  it.each([
    "src/app/page.tsx",
    "package.json",
    "docs/PLAN.md",
    "src/lib/github/build.ts",
    "public/robots.txt",
  ])("lists %s", (path) => {
    expect(isListable(path)).toBe(true);
  });

  it.each([
    "node_modules/react/index.js",
    "packages/a/node_modules/x.js",
    "dist/index.js",
    "build/out.js",
    ".next/server/app.js",
    "vendor/lib.go",
    "pnpm-lock.yaml",
    "rust/Cargo.lock",
    "go.sum",
    "public/logo.png",
    "public/icon.svg",
    "fonts/inter.woff2",
    "static/app.min.js",
    "static/app.js.map",
    ".env",
  ])("skips %s", (path) => {
    expect(isListable(path)).toBe(false);
  });
});

describe("capTree", () => {
  it("drops unlistable paths without counting them as truncation", () => {
    expect(capTree(["a.ts", "node_modules/x.js", ".env"])).toEqual({
      tree: ["a.ts"],
      truncated: false,
    });
  });

  it("caps the count", () => {
    const paths = Array.from({ length: CONTEXT_LIMITS.treePaths + 5 }, (_, i) => `f${String(i)}`);
    const { tree, truncated } = capTree(paths);
    expect(tree).toHaveLength(CONTEXT_LIMITS.treePaths);
    expect(truncated).toBe(true);
  });

  it("caps the bytes", () => {
    const long = (i: number): string => `${"d/".repeat(200)}${String(i)}.ts`;
    const { tree, truncated } = capTree(Array.from({ length: 200 }, (_, i) => long(i)));
    expect(tree.join("\n").length).toBeLessThanOrEqual(CONTEXT_LIMITS.treeBytes);
    expect(truncated).toBe(true);
  });
});

describe("contextFilePaths", () => {
  it("orders README, CLAUDE.md, AGENTS.md, the first manifest, SPEC.md, then docs", () => {
    const paths = [
      "src/index.ts",
      "docs/b.md",
      "SPEC.md",
      "pyproject.toml",
      "package.json",
      "AGENTS.md",
      "docs/a.md",
      "docs/deep/c.md",
      "CLAUDE.md",
      "README.md",
      "readme.txt",
    ];
    expect(contextFilePaths(paths)).toEqual([
      "README.md",
      "CLAUDE.md",
      "AGENTS.md",
      "package.json",
      "SPEC.md",
      "docs/a.md",
      "docs/b.md",
    ]);
  });

  it("ignores nested READMEs and manifests", () => {
    expect(contextFilePaths(["packages/a/README.md", "packages/a/package.json"])).toEqual([]);
  });

  it("never picks a sensitive file", () => {
    expect(contextFilePaths(["docs/secrets.md", "docs/setup.md"])).toEqual(["docs/setup.md"]);
  });
});

describe("truncateUtf8", () => {
  it("keeps text under the limit", () => {
    expect(truncateUtf8("hello", 10)).toBe("hello");
  });

  it("never splits a multi-byte character", () => {
    // "é" is 2 bytes, so 3 bytes fits "aé" but 2 bytes fits only "a".
    expect(truncateUtf8("aéb", 3)).toBe("aé");
    expect(truncateUtf8("aéb", 2)).toBe("a");
  });
});

describe("fileBudget", () => {
  it("is the per-file cap until the total runs low", () => {
    expect(fileBudget(0)).toBe(CONTEXT_LIMITS.fileBytes);
    expect(fileBudget(CONTEXT_LIMITS.filesTotalBytes - 500)).toBe(500);
  });
});
