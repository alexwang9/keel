import { CONTEXT_LIMITS, utf8Bytes } from "@/lib/github/repo-context/schema";

// Which of a repo's paths Keel lists and reads. Pure, so the rules are tested without GitHub.

// Secrets and credentials: never read, and left out of the listing too.
const SENSITIVE = [
  /^\.env(\..*)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks|kdbx|asc|gpg)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)/i,
  /credential/i,
  /secret/i,
  /^\.(npmrc|netrc|pypirc|htpasswd)$/i,
];

const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  "coverage",
  "target",
  "vendor",
  "third_party",
  "__pycache__",
  ".venv",
  "venv",
  ".git",
]);

const LOCKFILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "bun.lockb",
  "bun.lock",
  "cargo.lock",
  "poetry.lock",
  "uv.lock",
  "pipfile.lock",
  "gemfile.lock",
  "composer.lock",
  "go.sum",
]);

const BINARY =
  /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|svg|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|woff2?|ttf|otf|eot|mp[34]|mov|avi|webm|wav|ogg|flac|exe|dll|so|dylib|wasm|jar|class|pyc|o|a|bin|dat|db|sqlite)$/i;

const basename = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** True for a path Keel must never read: a secret-looking file, or one inside such a folder. */
export const isSensitive = (path: string): boolean =>
  path.split("/").some((part) => SENSITIVE.some((pattern) => pattern.test(part)));

/** True for a file path worth showing the model: not secret, generated, vendored or binary. */
export function isListable(path: string): boolean {
  const parts = path.split("/");
  if (parts.slice(0, -1).some((part) => SKIPPED_DIRS.has(part))) return false;
  const name = basename(path);
  if (isSensitive(path) || LOCKFILES.has(name.toLowerCase())) return false;
  return !BINARY.test(name) && !name.endsWith(".min.js") && !name.endsWith(".map");
}

/** The listing the model sees: listable paths, capped by count and bytes. */
export function capTree(paths: readonly string[]): { tree: string[]; truncated: boolean } {
  const listable = paths.filter(
    (path) => path.length <= CONTEXT_LIMITS.pathChars && isListable(path),
  );
  const tree: string[] = [];
  let bytes = 0;
  for (const path of listable) {
    // One byte for the newline that joins the paths.
    const size = utf8Bytes(path) + (tree.length === 0 ? 0 : 1);
    if (tree.length === CONTEXT_LIMITS.treePaths || bytes + size > CONTEXT_LIMITS.treeBytes) break;
    tree.push(path);
    bytes += size;
  }
  return { tree, truncated: tree.length < listable.length };
}

const README = /^readme(\.(md|markdown|rst|txt))?$/i;
const MANIFESTS = [
  "package.json",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "Gemfile",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "composer.json",
  "mix.exs",
];
const TOP_LEVEL_DOC = /^docs\/[^/]+\.md$/i;

/**
 * The files to read, most useful first: README, CLAUDE.md, AGENTS.md, the first manifest found,
 * SPEC.md, then top-level `docs/*.md` alphabetically. Only root files (and `docs/`) count.
 */
export function contextFilePaths(paths: readonly string[]): string[] {
  const files = new Set(paths.filter((path) => !isSensitive(path)));
  const root = [...files].filter((path) => !path.includes("/"));
  const exact = (name: string): string[] => (files.has(name) ? [name] : []);
  const manifest = MANIFESTS.find((name) => files.has(name));
  const docs = [...files].filter((path) => TOP_LEVEL_DOC.test(path)).sort();
  return [
    ...root.filter((path) => README.test(path)).slice(0, 1),
    ...exact("CLAUDE.md"),
    ...exact("AGENTS.md"),
    ...(manifest ? [manifest] : []),
    ...exact("SPEC.md"),
    ...docs,
  ];
}

/** `text` cut to at most `maxBytes` of UTF-8, never splitting a character. */
export function truncateUtf8(text: string, maxBytes: number): string {
  if (utf8Bytes(text) <= maxBytes) return text;
  const bytes = new TextEncoder().encode(text).slice(0, Math.max(0, maxBytes));
  // A cut multi-byte character decodes as U+FFFD; drop it.
  return new TextDecoder().decode(bytes).replace(/�+$/, "");
}

/** Below this much budget left, another file isn't worth reading. */
export const MIN_FILE_BUDGET = 1000;

/** How many bytes the next file may take, given what's already been read. */
export const fileBudget = (usedBytes: number): number =>
  Math.min(CONTEXT_LIMITS.fileBytes, CONTEXT_LIMITS.filesTotalBytes - usedBytes);
