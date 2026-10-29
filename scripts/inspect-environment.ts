/**
 * Phase 0 · Step 0 — environment inspection.
 *
 * Answers, without installing anything or assuming a distribution:
 *   What is this machine, what tooling does it actually have, and could a browser
 *   plausibly run here?
 *
 * Design rules:
 *  - Never assume Debian/Ubuntu/apt. Everything is *detected* and reported, including
 *    explicit `null` / `unsupported` when a probe fails. Silent omission is a bug.
 *  - Read-only. This script must not install, upgrade or modify anything.
 *  - Output is a machine-readable artifact (consumed by later phases) plus a human summary.
 *
 * Usage: npm run inspect:env
 */

import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, readdirSync, statfsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir, release, totalmem, freemem, arch, platform, cpus } from 'node:os';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type ProbeValue = string | null;

interface CommandResult {
  available: boolean;
  path: ProbeValue;
  version: ProbeValue;
  error: ProbeValue;
}

interface MountInfo {
  path: string;
  exists: boolean;
  filesystem: ProbeValue;
  sizeBytes: number | null;
  freeBytes: number | null;
  isTmpfs: boolean | null;
  /** Small tmpfs mounts (notably a 64 MiB /dev/shm) are a known browser-crash cause. */
  smallTmpfsRisk: boolean | null;
}

interface OsIdentity {
  platform: ProbeValue;
  distroId: ProbeValue;
  distroName: ProbeValue;
  distroVersion: ProbeValue;
  distroLike: ProbeValue;
  kernelRelease: ProbeValue;
  etcOsReleasePresent: boolean;
  detectionNotes: string[];
}

interface RuntimeIndicators {
  /** A non-zero TracerPid means syscalls are being mediated (ptrace-based sandboxes, PRoot). */
  tracerPid: ProbeValue;
  seccompMode: ProbeValue;
  seccompFilters: ProbeValue;
  /** Unprivileged user namespaces are required by Chromium's own sandbox logic. */
  userNamespacesMax: ProbeValue;
  prootMarker: boolean;
  termuxMarker: boolean;
  dockerMarker: boolean;
  inContainerHints: string[];
}

interface BrowserCacheEntry {
  name: string;
  path: string;
}

interface BrowserImage {
  browser: string;
  /** Headless shell images are separate downloads from the full headed browser. */
  headlessShell: boolean;
  versionDir: ProbeValue;
  launchable: ProbeValue;
  notes: string[];
}

interface PackageManagerProbe {
  id: string;
  families: string[];
  result: CommandResult;
}

interface DiskReport {
  projectRoot: string;
  totalBytes: number;
  freeBytes: number;
  usedPercent: number;
}

interface EnvReport {
  schemaVersion: 1;
  generatedAt: string;
  phase: 'phase-0-feasibility';
  host: {
    platform: ProbeValue;
    arch: ProbeValue;
    cpuCount: number;
    cpuModel: ProbeValue;
    kernelRelease: ProbeValue;
    libc: ProbeValue;
  };
  os: OsIdentity;
  runtime: {
    node: ProbeValue;
    npm: ProbeValue;
    /** Node's built-in TypeScript support mode; 'strip' means our scripts need no build step. */
    nodeTypeScriptSupport: ProbeValue;
    tsxAvailable: boolean;
    packageManagers: PackageManagerProbe[];
    versionControl: {
      git: CommandResult;
    };
  };
  resources: {
    memoryTotalBytes: number;
    memoryFreeBytes: number;
    memoryAvailableBytes: number | null;
    swapTotalBytes: number | null;
    swapFreeBytes: number | null;
    disk: DiskReport;
  };
  storage: {
    mounts: MountInfo[];
    pathSeparator: string;
    userNamespacesAvailable: ProbeValue;
  };
  indicators: RuntimeIndicators;
  playwright: {
    version: ProbeValue;
    browsersPath: ProbeValue;
    browsersPathExplicit: boolean;
    cacheEntries: BrowserCacheEntry[];
    images: BrowserImage[];
  };
  systemBrowsers: { name: string; path: ProbeValue }[];
  network: {
    playwrightCdn: { reachable: boolean; status: ProbeValue; error: ProbeValue };
    npmRegistry: { reachable: boolean; status: ProbeValue; error: ProbeValue };
    proxyEnvVars: Record<string, string>;
  };
  /** Anything this script could not determine. Explicitly surfaced, never swallowed. */
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Probes
// ---------------------------------------------------------------------------

const PROJECT_ROOT = process.cwd();
const ARTIFACTS_DIR = join(PROJECT_ROOT, 'artifacts', 'env');

function safeReadFile(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function findExecutable(name: string): string | null {
  const pathValue = process.env.PATH ?? '';
  for (const dir of pathValue.split(delimiter)) {
    if (dir === '') continue;
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Not here; keep looking.
    }
  }
  return null;
}

function probeCommand(name: string): CommandResult {
  const path = findExecutable(name);
  if (path === null) {
    return { available: false, path: null, version: null, error: null };
  }
  const result = spawnSync(name, ['--version'], { encoding: 'utf8', timeout: 15_000 });
  if (result.error) {
    return { available: true, path, version: null, error: String(result.error.message) };
  }
  const raw = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  const firstLine = raw.split('\n')[0]?.trim() ?? '';
  return {
    available: true,
    path,
    version: firstLine.length > 0 ? firstLine : null,
    error: firstLine.length > 0 ? null : 'command produced no version output',
  };
}

function probeOs(): OsIdentity {
  const notes: string[] = [];
  const osReleaseRaw = safeReadFile('/etc/os-release');
  if (osReleaseRaw === null) {
    notes.push('/etc/os-release not present or unreadable; distro identity unknown.');
  }
  const fields = new Map<string, string>();
  for (const line of (osReleaseRaw ?? '').split('\n')) {
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
    fields.set(key, value);
  }
  const get = (key: string): string | null => fields.get(key) ?? null;
  return {
    platform: platform(),
    distroId: get('ID'),
    distroName: get('NAME') ?? get('PRETTY_NAME'),
    distroVersion: get('VERSION_ID') ?? get('VERSION'),
    distroLike: get('ID_LIKE'),
    kernelRelease: release(),
    etcOsReleasePresent: osReleaseRaw !== null,
    detectionNotes: notes,
  };
}

function probeIndicators(): RuntimeIndicators {
  const status = safeReadFile('/proc/self/status');
  const readStatusField = (key: string): string | null => {
    if (status === null) return null;
    const match = new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(status);
    return match?.[1]?.trim() ?? null;
  };

  const kernelVersion = safeReadFile('/proc/version') ?? '';
  const inContainerHints: string[] = [];
  if (kernelVersion.toLowerCase().includes('proot')) inContainerHints.push('proot-in-kernel-version');
  if (existsSync('/.dockerenv')) inContainerHints.push('dockerenv');
  if (existsSync('/data/data/com.termux')) inContainerHints.push('termux-data-dir');
  const cgroup = safeReadFile('/proc/1/cgroup');
  if (cgroup !== null && /docker|kubepods|containerd/.test(cgroup)) inContainerHints.push('cgroup-container-id');

  return {
    tracerPid: readStatusField('TracerPid'),
    seccompMode: readStatusField('Seccomp'),
    seccompFilters: readStatusField('Seccomp_filters'),
    userNamespacesMax: safeReadFile('/proc/sys/user/max_user_namespaces')?.trim() ?? null,
    prootMarker: kernelVersion.toLowerCase().includes('proot'),
    termuxMarker: existsSync('/data/data/com.termux'),
    dockerMarker: existsSync('/.dockerenv'),
    inContainerHints,
  };
}

function probeMount(path: string): MountInfo {
  const base: MountInfo = {
    path,
    exists: existsSync(path),
    filesystem: null,
    sizeBytes: null,
    freeBytes: null,
    isTmpfs: null,
    smallTmpfsRisk: null,
  };
  if (!base.exists) return base;

  try {
    const stats = statfsSync(path);
    base.sizeBytes = stats.bsize * stats.blocks;
    base.freeBytes = stats.bsize * stats.bavail;
  } catch {
    // Leave sizes null.
  }

  const mounts = safeReadFile('/proc/mounts');
  if (mounts !== null) {
    const match = mounts
      .split('\n')
      .map((line) => line.split(' '))
      .find((parts) => parts[1] === path);
    if (match !== undefined) {
      base.filesystem = match[2] ?? null;
      base.isTmpfs = base.filesystem === 'tmpfs';
    }
  }

  if (base.isTmpfs === true && base.sizeBytes !== null) {
    // A browser writing into a tiny tmpfs is the classic silent Chromium crash.
    base.smallTmpfsRisk = base.sizeBytes < 128 * 1024 * 1024;
  }
  return base;
}

function probeMemory(): { total: number; free: number; available: number | null; swapTotal: number | null; swapFree: number | null } {
  const meminfo = safeReadFile('/proc/meminfo');
  const readKb = (key: string): number | null => {
    if (meminfo === null) return null;
    const match = new RegExp(`^${key}:\\s+(\\d+) kB$`, 'm').exec(meminfo);
    return match?.[1] === undefined ? null : Number(match[1]) * 1024;
  };
  return {
    total: totalmem(),
    free: freemem(),
    // MemAvailable reflects what the kernel thinks is genuinely obtainable.
    available: readKb('MemAvailable'),
    swapTotal: readKb('SwapTotal'),
    swapFree: readKb('SwapFree'),
  };
}

function probeDisk(path: string): DiskReport {
  const stats = statfsSync(path);
  const totalBytes = stats.bsize * stats.blocks;
  const freeBytes = stats.bsize * stats.bavail;
  return {
    projectRoot: path,
    totalBytes,
    freeBytes,
    usedPercent: totalBytes === 0 ? 0 : Math.round(((totalBytes - freeBytes) / totalBytes) * 1000) / 10,
  };
}

function listDir(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

function probePlaywright(): EnvReport['playwright'] {
  const explicit = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const browsersPath = explicit ?? join(homedir(), '.cache', 'ms-playwright');

  const testPkg = safeReadFile(join(PROJECT_ROOT, 'node_modules', '@playwright', 'test', 'package.json'));
  let version: string | null = null;
  if (testPkg !== null) {
    try {
      const parsed = JSON.parse(testPkg) as { version?: string };
      version = parsed.version ?? null;
    } catch {
      version = null;
    }
  }

  const cacheEntries: BrowserCacheEntry[] = listDir(browsersPath)
    .filter((name) => name !== '.links')
    .map((name) => ({ name, path: join(browsersPath, name) }));

  // Map cache directories (e.g. chromium_headless_shell-1200) to browsers.
  const images: BrowserImage[] = [];
  for (const entry of cacheEntries) {
    const browser = entry.name.startsWith('chromium')
      ? 'chromium'
      : entry.name.startsWith('firefox')
        ? 'firefox'
        : entry.name.startsWith('webkit')
          ? 'webkit'
          : entry.name;
    images.push({
      browser,
      headlessShell: entry.name.includes('headless_shell'),
      versionDir: entry.name,
      // Launch verdicts come from scripts/probe-browser-launch.ts, not from presence on disk.
      launchable: null,
      notes: ['Presence on disk does not imply launchability; see probe:browsers.'],
    });
  }

  return { version, browsersPath, browsersPathExplicit: explicit !== undefined, cacheEntries, images };
}

function probeSystemBrowsers(): { name: string; path: ProbeValue }[] {
  const candidates = [
    'chromium',
    'chromium-browser',
    'google-chrome',
    'google-chrome-stable',
    'chrome',
    'firefox',
    'firefox-esr',
    'webkit2gtk-driver',
  ];
  return candidates.map((name) => ({ name, path: findExecutable(name) }));
}

function probeNetworkSync(): EnvReport['network'] {
  const proxyEnvVars: Record<string, string> = {};
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'NO_PROXY', 'no_proxy', 'NODE_EXTRA_CA_CERTS']) {
    const value = process.env[key];
    if (value !== undefined && value !== '') proxyEnvVars[key] = value;
  }

  const check = (url: string): { reachable: boolean; status: ProbeValue; error: ProbeValue } => {
    const attempt = spawnSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '20', url], {
      encoding: 'utf8',
      timeout: 30_000,
    });
    if (attempt.error || attempt.status !== 0) {
      return { reachable: false, status: null, error: attempt.error?.message ?? `curl exited ${String(attempt.status)}` };
    }
    const status = (attempt.stdout ?? '').trim();
    // Any HTTP response means the host is reachable; a 4xx is not a connectivity failure.
    return { reachable: status.length === 3 && status !== '000', status, error: null };
  };

  return {
    playwrightCdn: check('https://cdn.playwright.dev/'),
    npmRegistry: check('https://registry.npmjs.org/'),
    proxyEnvVars,
  };
}

// ---------------------------------------------------------------------------
// Report assembly
// ---------------------------------------------------------------------------

function humanBytes(bytes: number | null): string {
  if (bytes === null) return 'unknown';
  const gb = bytes / 1024 ** 3;
  return `${gb.toFixed(2)} GiB`;
}

function collectWarnings(report: EnvReport): string[] {
  const warnings: string[] = [];
  if (!report.os.etcOsReleasePresent) warnings.push('distro identity could not be read from /etc/os-release');
  if (report.playwright.version === null) warnings.push('@playwright/test is not installed; Playwright version unknown');
  if (report.indicators.userNamespacesMax === null) warnings.push('user-namespace limit could not be read');
  if (report.resources.memoryAvailableBytes === null) warnings.push('MemAvailable could not be read from /proc/meminfo');
  if (report.indicators.tracerPid !== null && report.indicators.tracerPid !== '0') {
    warnings.push(`process is traced (TracerPid=${report.indicators.tracerPid}); syscalls are mediated, expect browser-launch risk and lower throughput`);
  }
  if (report.indicators.seccompMode === '2') warnings.push('seccomp filter is active; some browser sandbox operations may be blocked');
  for (const mount of report.storage.mounts) {
    if (mount.smallTmpfsRisk === true) {
      warnings.push(`${mount.path} is a small tmpfs (${humanBytes(mount.sizeBytes)}); browsers should be started with --disable-dev-shm-usage`);
    }
  }
  if (report.network.playwrightCdn.reachable === false) warnings.push('Playwright CDN unreachable; browser downloads may fail');
  return warnings;
}

function main(): void {
  const osIdentity = probeOs();
  const memory = probeMemory();

  const packageManagers: PackageManagerProbe[] = [
    { id: 'apt-get', families: ['debian', 'ubuntu'], result: probeCommand('apt-get') },
    { id: 'dnf', families: ['fedora', 'rhel'], result: probeCommand('dnf') },
    { id: 'yum', families: ['rhel', 'centos'], result: probeCommand('yum') },
    { id: 'pacman', families: ['arch'], result: probeCommand('pacman') },
    { id: 'zypper', families: ['suse'], result: probeCommand('zypper') },
    { id: 'apk', families: ['alpine'], result: probeCommand('apk') },
    { id: 'nix', families: ['nix'], result: probeCommand('nix') },
    { id: 'brew', families: ['macos', 'linuxbrew'], result: probeCommand('brew') },
  ];

  const runtimeIndicators = probeIndicators();
  const nodeReport = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined;

  const cpusList = cpus();
  const report: EnvReport = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    phase: 'phase-0-feasibility',
    host: {
      platform: platform(),
      arch: arch(),
      cpuCount: cpusList.length,
      cpuModel: cpusList[0]?.model ?? null,
      kernelRelease: osIdentity.kernelRelease,
      libc: nodeReport?.header?.glibcVersionRuntime ?? null,
    },
    os: osIdentity,
    runtime: {
      node: process.version,
      npm: probeCommand('npm').version,
      nodeTypeScriptSupport: String(process.features.typescript),
      tsxAvailable: existsSync(join(PROJECT_ROOT, 'node_modules', '.bin', 'tsx')),
      packageManagers,
      versionControl: { git: probeCommand('git') },
    },
    resources: {
      memoryTotalBytes: memory.total,
      memoryFreeBytes: memory.free,
      memoryAvailableBytes: memory.available,
      swapTotalBytes: memory.swapTotal,
      swapFreeBytes: memory.swapFree,
      disk: probeDisk(PROJECT_ROOT),
    },
    storage: {
      mounts: [probeMount('/dev/shm'), probeMount('/tmp')],
      pathSeparator: delimiter,
      userNamespacesAvailable: runtimeIndicators.userNamespacesMax,
    },
    indicators: runtimeIndicators,
    playwright: probePlaywright(),
    systemBrowsers: probeSystemBrowsers(),
    network: probeNetworkSync(),
    warnings: [],
  };

  report.warnings = collectWarnings(report);

  mkdirSync(ARTIFACTS_DIR, { recursive: true });
  const reportPath = join(ARTIFACTS_DIR, 'env-report.json');
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const pmAvailable = packageManagers.filter((pm) => pm.result.available).map((pm) => pm.id);
  const hostsFound = report.systemBrowsers.filter((b) => b.path !== null).map((b) => `${b.name} (${String(b.path)})`);

  process.stdout.write(
    [
      '',
      '=== ENVIRONMENT REPORT (Phase 0 · Step 0) ===',
      `operating system : ${osIdentity.distroName ?? 'unknown'} [id=${osIdentity.distroId ?? 'unknown'}] ` +
        `(detected via /etc/os-release: ${String(osIdentity.etcOsReleasePresent)})`,
      `kernel / arch    : ${osIdentity.kernelRelease} / ${arch()}`,
      `libc             : ${report.host.libc ?? 'unknown'}`,
      `cpu / cores      : ${report.host.cpuModel ?? 'unknown'} × ${cpusList.length}`,
      `node / npm       : ${process.version} (native TS support: ${String(process.features.typescript)}) / ${report.runtime.npm ?? 'unknown'}`,
      `tsx runner       : ${report.runtime.tsxAvailable ? 'available (node_modules/.bin/tsx)' : 'NOT AVAILABLE'}`,
      `package managers : ${pmAvailable.length > 0 ? pmAvailable.join(', ') : 'NONE DETECTED'}`,
      `memory           : total ${humanBytes(memory.total)} · free ${humanBytes(memory.free)} · available ${humanBytes(memory.available)}`,
      `swap             : total ${humanBytes(memory.swapTotal)} · free ${humanBytes(memory.swapFree)}`,
      `disk (project)   : ${humanBytes(report.resources.disk.freeBytes)} free of ${humanBytes(report.resources.disk.totalBytes)} (${report.resources.disk.usedPercent}% used)`,
      ...report.storage.mounts.map(
        (m) => `${m.path.padEnd(16)}: exists=${String(m.exists)} fs=${m.filesystem ?? 'unknown'} size=${humanBytes(m.sizeBytes)} free=${humanBytes(m.freeBytes)} smallTmpfsRisk=${String(m.smallTmpfsRisk)}`,
      ),
      `isolation hints  : ${runtimeIndicators.inContainerHints.length > 0 ? runtimeIndicators.inContainerHints.join(', ') : 'none detected'}`,
      `  TracerPid=${runtimeIndicators.tracerPid ?? 'unknown'} Seccomp=${runtimeIndicators.seccompMode ?? 'unknown'} userNamespacesMax=${runtimeIndicators.userNamespacesMax ?? 'unknown'}`,
      `playwright       : ${report.playwright.version ?? 'not installed'} · cache ${report.playwright.browsersPath}`,
      `  cached images  : ${report.playwright.cacheEntries.length > 0 ? report.playwright.cacheEntries.map((e) => e.name).join(', ') : 'none'}`,
      `system browsers  : ${hostsFound.length > 0 ? hostsFound.join(', ') : 'none found on PATH'}`,
      `network          : playwright CDN=${report.network.playwrightCdn.reachable ? `reachable (${String(report.network.playwrightCdn.status)})` : `unreachable (${String(report.network.playwrightCdn.error)})`}` +
        ` · npm registry=${report.network.npmRegistry.reachable ? `reachable (${String(report.network.npmRegistry.status)})` : `unreachable (${String(report.network.npmRegistry.error)})`}`,
      '',
      `warnings (${report.warnings.length}):`,
      ...(report.warnings.length > 0 ? report.warnings.map((w) => `  ! ${w}`) : ['  none']),
      '',
      `report written to ${reportPath}`,
      '=== END ENVIRONMENT REPORT ===',
      '',
    ].join('\n'),
  );
}

await main();
