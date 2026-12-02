import { spawnSync } from "node:child_process";
import { join } from "node:path";

/** Fixed, read-only Git process settings shared by the offline collectors. */
export function createOfflineGitRun(repository: string, maxBuffer = 1024 * 1024) {
  const executable = process.platform === "win32" ?
    join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe") : "git";
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
    TEMP: process.env.TEMP, TMP: process.env.TMP, LC_ALL: "C",
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_LAZY_FETCH: "1",
    GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat",
  };
  return (...args: string[]) => spawnSync(executable, [
    "--no-lazy-fetch", "--no-replace-objects", "--no-optional-locks", "-c", "core.fsmonitor=false", ...args,
  ], { cwd: repository, env, shell: false, windowsHide: true, timeout: 10000, maxBuffer, encoding: "buffer" });
}
