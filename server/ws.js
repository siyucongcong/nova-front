// Minimal RFC 6455 WebSocket server (no external dependencies).
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 1 << 18;

export class WSConn extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.frags = [];
    this.fragOp = 0;
    this.open = true;
    socket.setNoDelay(true);
    socket.on('data', (d) => this._onData(d));
    socket.on('close', () => this._closed());
    socket.on('error', () => this._closed());
  }

  _closed() {
    if (!this.open) return;
    this.open = false;
    this.emit('close');
  }

  _onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.open) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; if (b.readUInt32BE(2) !== 0) return this.close(1009); len = b.readUInt32BE(6); off = 10; }
      if (len > MAX_PAYLOAD) return this.close(1009);
      const need = off + (masked ? 4 : 0) + len;
      if (b.length < need) return;
      const payload = Buffer.from(b.subarray(need - len, need));
      if (masked) { const m = b.subarray(off, off + 4); for (let i = 0; i < len; i++) payload[i] ^= m[i & 3]; }
      this.buf = b.subarray(need);
      this._frame(fin, op, payload);
    }
  }

  _frame(fin, op, p) {
    if (op === 8) return this.close();
    if (op === 9) return this._send(10, p);
    if (op === 10) return;
    if (op === 0) {
      this.frags.push(p);
      if (this.frags.reduce((n, f) => n + f.length, 0) > MAX_PAYLOAD) return this.close(1009);
      if (fin) { const all = Buffer.concat(this.frags); this.frags = []; this._deliver(this.fragOp, all); }
      return;
    }
    if (!fin) { this.fragOp = op; this.frags = [p]; return; }
    this._deliver(op, p);
  }

  _deliver(op, p) {
    if (op === 1) this.emit('text', p.toString('utf8'));
    else if (op === 2) this.emit('binary', p);
  }

  _send(op, payload) {
    if (!this.open || this.socket.destroyed) return;
    const len = payload.length;
    let head;
    if (len < 126) { head = Buffer.allocUnsafe(2); head[1] = len; }
    else if (len < 65536) { head = Buffer.allocUnsafe(4); head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.allocUnsafe(10); head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(len, 6); }
    head[0] = 0x80 | op;
    try { this.socket.cork(); this.socket.write(head); this.socket.write(payload); this.socket.uncork(); } catch { this._closed(); }
  }

  sendText(s) { this._send(1, Buffer.from(s, 'utf8')); }
  sendBinary(u8) { this._send(2, Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength)); }
  get backlog() { return this.socket.writableLength; }

  close(code = 1000) {
    if (!this.open) return;
    try { const b = Buffer.alloc(2); b.writeUInt16BE(code); this._send(8, b); this.socket.end(); } catch { /* ignore */ }
    this._closed();
  }
}

export function upgrade(req, socket, head) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return null; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const conn = new WSConn(socket);
  if (head && head.length) conn._onData(head);
  return conn;
}
