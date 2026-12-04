// "Is a NOVA FRONT server already answering on this port?" — asked before starting one (index.js) and when the port
// turns out to be taken (main.js). Starting the game twice (a second double-click on start.bat) is not an error: the
// second start just says the server is already up instead of failing with "port in use".
export async function novaServerAt(port) {
  for (const host of ['127.0.0.1', '[::1]']) {
    try {
      const r = await fetch(`http://${host}:${port}/api/rooms`, { signal: AbortSignal.timeout(1500) });
      const j = await r.json();
      if (j && Array.isArray(j.rooms) && typeof j.max === 'number') return true;
    } catch { /* nothing there, or not one of ours */ }
  }
  return false;
}

export const alreadyRunningText = (port) => `
  异能前线 NOVA FRONT 的服务器已经在运行了（在之前打开的那个服务器窗口里），不用再启动一次。
  直接用浏览器打开:  http://localhost:${port}

  更新文件后它会自己重启。想手动重启：先关掉之前那个服务器窗口，再重新启动。
  这个窗口可以关掉了。
`;

export const portTakenText = (port) => `
  端口 ${port} 被别的程序占用了（那边没有应答 NOVA FRONT 的请求——可能是别的软件，也可能是一个卡死的旧服务器）。
  关掉占用它的程序再重新启动，或者换一个端口:  set PORT=9000 && node server/index.js
`;
