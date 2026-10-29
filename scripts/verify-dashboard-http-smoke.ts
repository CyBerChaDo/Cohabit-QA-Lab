import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';

interface AssetCheck {
  path: string;
  status: number;
  length: number;
  type: string | null;
  body: string;
  error?: string;
}

const ASSETS_TO_CHECK = [
  '/',
  '/app.css',
  '/app.js',
  '/launch-space.js',
  '/arrival-assembly.js',
  '/three.module.js',
  '/three.core.js',
];

function fetchAsset(port: number, path: string): Promise<AssetCheck> {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}${path}`, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        resolve({
          path,
          status: res.statusCode || 0,
          length: body.length,
          type: res.headers['content-type'] || null,
          body,
        });
      });
    });
    req.on('error', (err) => {
      resolve({
        path,
        status: 0,
        length: 0,
        type: null,
        body: '',
        error: err.message,
      });
    });
    req.setTimeout(5000, () => {
      req.destroy();
      resolve({
        path,
        status: 0,
        length: 0,
        type: null,
        body: '',
        error: 'timeout',
      });
    });
  });
}

function waitForServer(port: number, timeout = 20000): Promise<boolean> {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const check = () => {
      if (Date.now() - startTime > timeout) {
        resolve(false);
        return;
      }
      const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on('error', () => {
        setTimeout(check, 200);
      });
      req.setTimeout(2000, () => {
        req.destroy();
        setTimeout(check, 200);
      });
    };
    check();
  });
}

async function startDashboardServer(port: number): Promise<{ cleanup: () => void; proc: ChildProcess }> {
  const tmpDir = mkdtempSync(join(tmpdir(), 'dashboard-smoke-'));
  
  const proc = spawn('npx', ['tsx', 'dashboard/server.ts'], {
    cwd: '/workspace',
    env: { ...process.env, DASHBOARD_PORT: String(port), NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  
  proc.stdout?.on('data', () => {});
  proc.stderr?.on('data', () => {});
  
  const ready = await waitForServer(port);
  if (!ready) {
    proc.kill('SIGTERM');
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
    throw new Error(`Dashboard server failed to start on port ${port}`);
  }
  
  const cleanup = () => {
    try {
      proc.kill('SIGTERM');
    } catch {}
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  };
  
  return { cleanup, proc };
}

async function main(): Promise<void> {
  const port = 48100 + Math.floor(Math.random() * 100);
  let cleanup: (() => void) | null = null;
  let hasErrors = false;
  
  try {
    console.log('=== Dashboard HTTP Smoke Test ===');
    console.log(`Starting server on port ${port}...`);
    
    const server = await startDashboardServer(port);
    cleanup = server.cleanup;
    
    console.log(`Server ready. Testing ${ASSETS_TO_CHECK.length} endpoints...\n`);
    
    for (const asset of ASSETS_TO_CHECK) {
      const result = await fetchAsset(port, asset);
      if (result.status === 200 && result.length > 0) {
        console.log(`OK ${asset} - ${result.status} (${result.length} bytes, ${result.type})`);
      } else {
        console.log(`FAIL ${asset} - ${result.status} (${result.length} bytes, ${result.type}) ${result.error || ''}`);
        hasErrors = true;
      }
    }
    
    console.log('\n--- Three.js dependency check ---');
    const threeModule = await fetchAsset(port, '/three.module.js');
    if (threeModule.status === 200 && threeModule.body.includes('./three.core.js')) {
      console.log('OK /three.module.js contains reference to ./three.core.js');
    } else {
      console.log('FAIL /three.module.js dependency check');
      hasErrors = true;
    }
    
    const threeCore = await fetchAsset(port, '/three.core.js');
    if (threeCore.status === 200 && threeCore.length > 100000) {
      console.log(`OK /three.core.js served successfully (${threeCore.length} bytes)`);
    } else {
      console.log('FAIL /three.core.js check');
      hasErrors = true;
    }
    
    if (hasErrors) {
      console.log('\nSome checks failed');
      process.exit(1);
    } else {
      console.log('\nAll HTTP smoke tests passed');
      process.exit(0);
    }
  } catch (error) {
    console.error('Error:', error);
    hasErrors = true;
    process.exit(1);
  } finally {
    if (cleanup) {
      cleanup();
    }
  }
}

main();
