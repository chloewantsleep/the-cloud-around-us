/**
 * The Cloud Around Me — Local System Bridge v2
 * HTTP  :3001  — status, set, temps
 * WS    :3002  — real-time IMU push (~30fps)
 *
 * Dependencies (run once):
 *   npm install node-hid ws
 *
 * Mac permissions needed:
 *   • Accessibility  → System Preferences > Privacy > Accessibility > Terminal
 *   • brew install brightness   (display control)
 *   • brew install osx-cpu-temp (CPU temp)
 */

'use strict';
const http   = require('http');
const fs     = require('fs');
const path   = require('path');
const { exec } = require('child_process');
const { WebSocketServer } = require('ws');

let HID;
try { HID = require('node-hid'); } catch { HID = null; }

// ── ESP32 Serial ─────────────────────────────────────────────────────
let esp32PortPath = null;
let lastHwLevel   = null;

function findESP32Port(cb) {
  exec('ls /dev/cu.usb* /dev/cu.SLAB* /dev/cu.wchusbserial* 2>/dev/null | head -1', (err, stdout) => {
    cb(stdout.trim().split('\n')[0] || null);
  });
}

function initESP32() {
  findESP32Port(port => {
    if (!port) { console.log('  ⚠  ESP32 not found (connect USB and restart server)'); return; }
    esp32PortPath = port;
    console.log(`  ✓  ESP32 found: ${port}`);
  });
}

// 用 Python pyserial 写串口 — 比 stty+printf 可靠
function sendToESP32(value) {
  const port = esp32PortPath;
  if (!port) { console.log('  ⚠  ESP32 port not set'); return; }
  const cmd = `python3 -c "import serial,sys; s=serial.Serial('${port}',115200,timeout=1); s.write(b'${value}\\n'); s.flush(); s.close()"`;
  exec(cmd, (err) => {
    if (err) { console.log('  ⚠  Serial write failed:', err.message); }
    else      { console.log(`  → ESP32: ${value}`); }
  });
}

const HTTP_PORT = 3001;
const WS_PORT   = 3002;

// ── Util ─────────────────────────────────────────────────────────────

function run(script) {
  return new Promise((resolve, reject) => {
    exec(`osascript -e '${script.replace(/'/g, "'\\''")}'`,
      (err, stdout) => err ? reject(err) : resolve(stdout.trim()));
  });
}

function json(res, data, status = 200) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise(resolve => {
    let b = '';
    req.on('data', c => b += c);
    req.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve({}); } });
  });
}

// ── System controls ──────────────────────────────────────────────────

async function getVolume() {
  const o = await run('output volume of (get volume settings)');
  return parseInt(o, 10);
}
async function setVolume(pct) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  await run(`set volume output volume ${v}`);
  return v;
}

async function getBrightness() {
  return new Promise(resolve => {
    exec('brightness -l 2>/dev/null | grep "display 0" | awk \'{print $NF}\'', (e, o) => {
      resolve(!e && o.trim() ? Math.round(parseFloat(o.trim()) * 100) : null);
    });
  });
}
async function setBrightness(pct) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  await new Promise(r => exec(`brightness ${(v/100).toFixed(2)}`, () => r()));
  return v;
}

async function getCursorSpeed() {
  const o = await run('do shell script "defaults read -g com.apple.mouse.scaling"').catch(() => '2');
  return Math.round(Math.min(parseFloat(o) / 3, 1) * 100);
}
async function setCursorSpeed(pct) {
  const raw = ((Math.max(0, Math.min(100, pct)) / 100) * 3).toFixed(2);
  await run(`do shell script "defaults write -g com.apple.mouse.scaling ${raw}"`).catch(() => {});
  return Math.round(pct);
}

async function getCpuTemp() {
  return new Promise(resolve => {
    exec('osx-cpu-temp 2>/dev/null', (e, o) => {
      if (!e && o.trim()) { const m = o.match(/([\d.]+)/); if (m) { resolve(parseFloat(m[1])); return; } }
      exec('sudo powermetrics -n 1 -i 100 --samplers smc 2>/dev/null | grep "CPU die temperature" | head -1', (e2, o2) => {
        if (!e2 && o2.trim()) { const m2 = o2.match(/([\d.]+)/); if (m2) { resolve(parseFloat(m2[1])); return; } }
        resolve(null);
      });
    });
  });
}

async function getGpuTemp() {
  return new Promise(resolve => {
    exec('sudo powermetrics -n 1 -i 100 --samplers smc 2>/dev/null | grep -i "gpu die temperature" | head -1', (e, o) => {
      if (!e && o.trim()) { const m = o.match(/([\d.]+)/); if (m) { resolve(parseFloat(m[1])); return; } }
      exec('istats gpu 2>/dev/null | grep -i temp | head -1', (e2, o2) => {
        const m2 = o2 && o2.match(/([\d.]+)/); resolve(m2 ? parseFloat(m2[1]) : null);
      });
    });
  });
}

// ── IMU via node-hid ─────────────────────────────────────────────────
// MacBook SMC Motion Sensor — Apple vendorId 0x05ac
// Works on Intel Macs. Apple Silicon may need a different productId.

const APPLE_VENDOR = 0x05ac;
// Known SMC product IDs for motion sensor across MacBook generations
const SMC_PRODUCT_IDS = [0x8242, 0x8243, 0x8244, 0x8245, 0x0259, 0x025a];

let imuDevice   = null;
let lastImu     = { x: 0, y: 0, z: 0 };
let imuOk       = false;
const imuSubscribers = new Set(); // WebSocket clients

function findSMCDevice() {
  if (!HID) return null;
  try {
    const devices = HID.devices();
    // First try known product IDs
    for (const id of SMC_PRODUCT_IDS) {
      const d = devices.find(d => d.vendorId === APPLE_VENDOR && d.productId === id);
      if (d) return d;
    }
    // Fallback: any Apple HID with "motion" or "sensor" in usage
    const fallback = devices.find(d =>
      d.vendorId === APPLE_VENDOR &&
      d.usagePage === 0xff00  // Apple-specific HID usage page
    );
    return fallback || null;
  } catch { return null; }
}

function parseImuReport(data) {
  // SMC motion reports are typically 6 bytes: 2 bytes per axis, signed 16-bit LE
  // Scale factor varies: ~1000 counts per g on most models
  if (data.length < 6) return null;
  const view = Buffer.from(data);
  const x = view.readInt16LE(0) / 1000;
  const y = view.readInt16LE(2) / 1000;
  const z = view.readInt16LE(4) / 1000;
  return { x, y, z };
}

function initIMU() {
  if (!HID) {
    console.log('  ⚠  node-hid not available — IMU disabled');
    return;
  }
  const info = findSMCDevice();
  if (!info) {
    console.log('  ⚠  SMC motion sensor not found (Intel Mac required)');
    console.log('     Run: node -e "require(\'node-hid\').devices().forEach(d=>console.log(d))" to list devices');
    return;
  }

  try {
    imuDevice = new HID.HID(info.path);
    imuOk = true;
    console.log(`  ✓  IMU connected: ${info.product || 'SMC'} (${info.path})`);

    imuDevice.on('data', data => {
      const parsed = parseImuReport(data);
      if (!parsed) return;

      // Compute jolt magnitude vs last reading
      const dx = parsed.x - lastImu.x;
      const dy = parsed.y - lastImu.y;
      const dz = parsed.z - lastImu.z;
      const jolt = Math.sqrt(dx*dx + dy*dy + dz*dz);
      lastImu = parsed;

      const msg = JSON.stringify({ type: 'imu', ...parsed, jolt: +jolt.toFixed(4) });
      imuSubscribers.forEach(ws => {
        if (ws.readyState === 1) ws.send(msg);
      });
    });

    imuDevice.on('error', err => {
      console.error('  IMU error:', err.message);
      imuOk = false;
      imuDevice = null;
    });
  } catch (err) {
    console.log('  ⚠  Could not open IMU device:', err.message);
  }
}

// ── WebSocket server (port 3002) ─────────────────────────────────────

const wss = new WebSocketServer({ port: WS_PORT });

wss.on('listening', () => {
  console.log(`  →  ws://localhost:${WS_PORT}  (IMU stream)`);
});

wss.on('connection', ws => {
  imuSubscribers.add(ws);
  // Send current IMU status immediately on connect
  ws.send(JSON.stringify({ type: 'status', imuOk, lastImu }));

  ws.on('close', () => imuSubscribers.delete(ws));
  ws.on('error', () => imuSubscribers.delete(ws));
});

// ── HTTP server (port 3001) ──────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  const url  = new URL(req.url, `http://localhost:${HTTP_PORT}`);
  const path = url.pathname;

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.writeHead(204); res.end(); return;
  }

  // GET /status
  if (req.method === 'GET' && path === '/status') {
    try {
      const [vol, bright, cursor, cpuTemp, gpuTemp] = await Promise.all([
        getVolume().catch(() => null),
        getBrightness().catch(() => null),
        getCursorSpeed().catch(() => null),
        getCpuTemp().catch(() => null),
        getGpuTemp().catch(() => null),
      ]);
      json(res, { volume: vol, brightness: bright, cursorSpeed: cursor,
                  cpu_temp: cpuTemp, gpu_temp: gpuTemp, imuOk, ok: true });
    } catch (e) { json(res, { error: e.message, ok: false }, 500); }
    return;
  }

  // POST /level  — hardware control { level: "1"|"2"|"3" }
  // 翻译成 ESP32 的 0-100：3→0, 2→50, 1→100
  if (req.method === 'POST' && path === '/level') {
    const body = await readBody(req);
    const level = String(body.level);
    console.log(`[level] received=${level} port=${esp32PortPath}`);
    const map = { '3': '0', '2': '50', '1': '100' };
    if (map[level]) sendToESP32(map[level]);
    json(res, { level, ok: true });
    return;
  }

  // POST /slider  — direct slider value { value: 0-100 }
  if (req.method === 'POST' && path === '/slider') {
    const body = await readBody(req);
    const val = Math.round(Math.max(0, Math.min(100, Number(body.value) || 0)));
    console.log(`[slider] value=${val} port=${esp32PortPath}`);
    sendToESP32(String(val));
    json(res, { value: val, ok: true });
    return;
  }

  // POST /set
  if (req.method === 'POST' && path === '/set') {
    const body = await readBody(req);
    const results = {};
    try {
      if (typeof body.volume      === 'number') results.volume      = await setVolume(body.volume);
      if (typeof body.brightness  === 'number') results.brightness  = await setBrightness(body.brightness);
      if (typeof body.cursorSpeed === 'number') results.cursorSpeed = await setCursorSpeed(body.cursorSpeed);
      json(res, { ...results, ok: true });
    } catch (e) { json(res, { error: e.message, ok: false }, 500); }
    return;
  }

  // Serve the HTML file at /
  if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
    const htmlPath = require('path').join(__dirname, 'index.html');
    fs.readFile(htmlPath, (err, data) => {
      if (err) { res.writeHead(404); res.end('HTML file not found'); return; }
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(data);
    });
    return;
  }

  json(res, { error: 'not found' }, 404);
});

server.listen(HTTP_PORT, '127.0.0.1', () => {
  console.log(`\n  ☁  The Cloud Around Me — system bridge v2\n`);
  console.log(`  →  http://localhost:${HTTP_PORT}/status`);
  initIMU();
  initESP32();
  console.log();
  console.log(`  Permissions needed:`);
  console.log(`  • System Preferences > Privacy > Accessibility > Terminal`);
  console.log(`  • brew install brightness`);
  console.log(`  • brew install osx-cpu-temp\n`);
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error(`  Port ${HTTP_PORT} in use.`);
  else console.error(e);
});
