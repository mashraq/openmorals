import type { FileKind } from "./types.js";

const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  "sh", "bash", "zsh", "fish", "ksh", "ps1", "psm1", "psd1", "bat", "cmd",
  "py", "js", "mjs", "cjs", "ts", "mts", "cts", "jsx", "tsx", "rb", "pl", "php", "lua", "go", "rs",
  "applescript", "scpt", "vbs", "wsf",
]);

const MEDIA_EXTENSIONS: ReadonlySet<string> = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "tiff", "avif",
  "woff", "woff2", "ttf", "otf", "eot", "pdf", "mp3", "mp4", "wav", "ogg", "webm",
]);

function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i >= 0 ? path.slice(i + 1) : path;
}

export function extensionOf(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isMediaFile(path: string): boolean {
  return MEDIA_EXTENSIONS.has(extensionOf(path));
}

/**
 * Hook event names across the agents whose hook files the scanner reads: Claude Code (and Codex, Grok Build and
 * Antigravity, which use the same names), Gemini CLI, Cursor and Antigravity's own.
 */
export const HOOK_EVENTS: ReadonlySet<string> = new Set([
  // Claude Code, Codex
  "PreToolUse", "PostToolUse", "PostToolUseFailure", "UserPromptSubmit", "Stop", "SubagentStart", "SubagentStop",
  "SessionStart", "SessionEnd", "PreCompact", "PostCompact", "Notification", "PermissionRequest", "PreModelRequest",
  "PostModelRequest", "Interrupt", "TaskCompleted", "TeammateIdle", "ConfigChange", "WorktreeCreate", "WorktreeRemove",
  // Gemini CLI
  "BeforeTool", "AfterTool", "BeforeAgent", "AfterAgent", "BeforeModel", "AfterModel", "BeforeToolSelection", "PreCompress",
  // Antigravity
  "PreInvocation", "PostInvocation",
  // Cursor
  "preToolUse", "postToolUse", "postToolUseFailure", "beforeShellExecution", "afterShellExecution", "beforeMCPExecution",
  "afterMCPExecution", "beforeReadFile", "afterFileEdit", "beforeSubmitPrompt", "subagentStart", "subagentStop",
  "sessionStart", "sessionEnd", "preCompact", "stop", "afterAgentResponse", "afterAgentThought", "beforeTabFileRead",
  "afterTabFileEdit",
]);

export type PluginFormat = "claude" | "codex" | "cursor" | "antigravity" | "root-plugin-json" | "gemini-extension" | "marketplace";

/**
 * Which plugin or extension manifest a path is, by name and folder: Claude Code `.claude-plugin/plugin.json`, Codex
 * `.codex-plugin/plugin.json`, Cursor `.cursor-plugin/plugin.json`, Antigravity `.antigravity-plugin/plugin.json`, a
 * `plugin.json` anywhere else (the root manifest of Agent Plugins 1.0, Codex, Copilot CLI, Cursor's open format and
 * Antigravity), a Gemini CLI `gemini-extension.json`, and the marketplaces of Claude Code, Cursor and Codex.
 */
export function pluginManifestFormat(path: string, text?: string): PluginFormat | null {
  const p = path.replace(/\\/g, "/");
  const lower = baseName(p).toLowerCase();
  const inDir = (d: string): boolean => p.startsWith(`${d}/`) || p.includes(`/${d}/`);
  if (lower === "plugin.json") {
    if (inDir(".claude-plugin")) return "claude";
    if (inDir(".codex-plugin")) return "codex";
    if (inDir(".cursor-plugin")) return "cursor";
    if (inDir(".antigravity-plugin")) return "antigravity";
    // A plugin.json elsewhere is an agent plugin only at the scanned folder's root, or when its own text says so (the
    // Agent Plugins schema, or a hooks, mcpServers or skills entry): other tools (Grafana, say) use the same name.
    if (!p.includes("/")) return "root-plugin-json";
    if (text !== undefined && (/agent-plugins\.org\/schemas\//.test(text) || /"(hooks|mcpServers|skills)"\s*:/.test(text))) return "root-plugin-json";
    return null;
  }
  if (lower === "gemini-extension.json") return "gemini-extension";
  if (lower === "marketplace.json" && (inDir(".claude-plugin") || inDir(".cursor-plugin") || /(?:^|\/)\.agents\/plugins\/marketplace\.json$/.test(p))) return "marketplace";
  return null;
}

export function classifyFile(path: string, text: string): FileKind {
  const name = baseName(path);
  const lower = name.toLowerCase();
  const ext = extensionOf(path);
  if (name === "SKILL.md") return "skill-md";
  if (lower === "package.json") return "package-json";
  if (lower === ".mcp.json" || lower === "mcp.json" || lower === "mcp_config.json" || lower === "claude_desktop_config.json") return "mcp-config";
  if (pluginManifestFormat(path, text) !== null) return "plugin-manifest";
  if (lower === "hooks.json") return "hooks-config";
  if (/^settings(\.local)?\.json$/.test(lower)) return "settings-json";
  if (ext === "md" || ext === "mdx" || ext === "markdown") return "markdown";
  if (ext === "json" || ext === "jsonc") {
    if (/"mcpServers"\s*:/.test(text)) return "mcp-config";
    if (/"hooks"\s*:\s*\{/.test(text) && new RegExp(`"(${[...HOOK_EVENTS].join("|")})"\\s*:\\s*\\[`).test(text)) return "hooks-config";
    if (/"permissions"\s*:\s*\{/.test(text)) return "settings-json";
    return "json";
  }
  if (ext === "toml") return "toml";
  if (SCRIPT_EXTENSIONS.has(ext)) return "script";
  if (text.startsWith("#!")) return "script";
  return "text";
}

export function isProbablyBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 8192);
  for (let i = 0; i < n; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}
