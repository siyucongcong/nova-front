// Entry point. Runs the real server (main.js) as a child process and restarts it whenever the code under server/ or
// shared/ changes on disk, so an update never leaves an old server process answering a new client.
// Set NF_NO_WATCH=1 to run the server directly without this supervisor (e.g. under your own process manager).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { novaServerAt, alreadyRunningText } from './probe.js';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const PORT = Number(process.env.PORT) || 8080;
const WATCHED = ['server', 'shared'];

if (process.env.NF_NO_WATCH) await import('./main.js');
else if (await novaServerAt(PORT)) console.log(alreadyRunningText(PORT));   // started a second time: not an error, the game is already up
else {
  let child = null, restarting = false, timer = null, quitting = false;
  const start = () => {
    child = spawn(process.execPath, [path.join(here, 'main.js')], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: process.env });
    child.on('exit', (code) => {
      if (quitting) process.exit(0);
      if (restarting) { restarting = false; start(); return; }
      if (code === 0 || code === 98) process.exit(code);                    // stopped on purpose / port already taken
      console.error(`[supervisor] 服务器异常退出（代码 ${code}）。修复或更新文件后会自动重新启动；按 Ctrl+C 结束。`);
      child = null;
    });
  };
  const restart = (what) => {
    if (quitting) return;
    if (!child) { console.log(`[supervisor] ${what} 已更新，重新启动服务器…`); start(); return; }
    if (restarting) return;
    restarting = true;
    console.log(`\n[supervisor] ${what} 已更新，正在重启服务器…（已连接的玩家会掉线，重新进入房间即可）`);
    const c = child;
    try { c.send('shutdown'); } catch { /* not connected any more */ }
    setTimeout(() => { if (c.exitCode === null) c.kill(); }, 2500);
  };
  // A watch event alone is not proof of an edit: on Windows it also fires when a file is merely READ (its last-access
  // time gets updated) — by a second `node server/index.js`, an antivirus scan, a backup tool… Restarting on that kicks
  // every player for nothing, so an event only makes us look, and we restart when a file's time or size really differs.
  const scan = () => {
    const m = new Map();
    for (const dir of WATCHED) {
      let names = [];
      try { names = fs.readdirSync(path.join(root, dir)); } catch { /* unreadable right now */ }
      for (const f of names) {
        if (!f.endsWith('.js')) continue;
        try { const st = fs.statSync(path.join(root, dir, f)); m.set(`${dir}/${f}`, `${st.mtimeMs}:${st.size}`); } catch { /* vanished mid-scan */ }
      }
    }
    return m;
  };
  let seen = scan();
  const changed = () => {
    const now = scan(), out = [];
    for (const [k, v] of now) if (seen.get(k) !== v) out.push(k);
    for (const k of seen.keys()) if (!now.has(k)) out.push(k);
    seen = now;
    return out;
  };
  for (const dir of WATCHED) {
    try {
      fs.watch(path.join(root, dir), (ev, file) => {
        if (file && !String(file).endsWith('.js')) return;
        clearTimeout(timer);
        timer = setTimeout(() => {                                          // wait for a batch of files to finish landing
          const what = changed();
          if (what.length) restart(what.length > 1 ? `${what[0]} 等 ${what.length} 个文件` : what[0]);
        }, 1500);
      });
    } catch (e) { console.warn(`[supervisor] 无法监视 ${dir}/（${e.message}），更新后请手动重启。`); }
  }
  const quit = () => { quitting = true; try { child && child.send('shutdown'); } catch { /* ignore */ } setTimeout(() => { try { child && child.kill(); } catch { /* ignore */ } process.exit(0); }, 600); };
  process.on('SIGINT', quit); process.on('SIGTERM', quit);
  process.on('exit', () => { try { child && child.kill(); } catch { /* ignore */ } });
  start();
}
