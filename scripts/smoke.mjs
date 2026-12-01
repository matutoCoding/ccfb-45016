// 端到端冒烟：构建产物 + 系统 Chrome/Edge + Playwright。
// 用法：npm run smoke  （会自动 npm run build 外的 preview；也可设 BASE_URL 指向已运行服务）
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SHOT_DIR = path.join(ROOT, 'scripts', 'shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });
const PORT = Number(process.env.SMOKE_PORT || 4217);
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;

const exeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const executablePath = exeCandidates.find((p) => p && fs.existsSync(p));
if (!executablePath) {
  console.error('未找到 Chrome/Edge，设置 CHROME_PATH 后重试');
  process.exit(2);
}
console.log('使用浏览器:', executablePath);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForServer(url, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 404) return;
    } catch {
      /* 未就绪 */
    }
    await sleep(500);
  }
  throw new Error('preview server 启动超时');
}

let server = null;
if (!process.env.BASE_URL) {
  server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'],
    { cwd: ROOT, stdio: 'ignore' },
  );
  await waitForServer(BASE + '/');
}

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const useSoftGL = process.env.SOFT_GL !== '0';
const launchArgs = ['--no-sandbox', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'];
if (useSoftGL) launchArgs.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: launchArgs,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

const glRenderer = await page.evaluate(() => {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return 'no-webgl';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  } catch (e) {
    return 'error:' + e.message;
  }
});
const softRenderer = /swiftshader|llvmpipe|software|basic render/i.test(glRenderer);
console.log('WebGL 渲染器:', glRenderer, softRenderer ? '（软件渲染，FPS 阈值放宽）' : '（硬件 GPU）');

const consoleErrors = [];
const pageErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__CAM_PLAN__), { timeout: 15000 });
  check('调试 API 已挂载 window.__CAM_PLAN__', true);

  // 等待 Worker 全量分析
  const analysis = await page.evaluate(async () => {
    const t0 = Date.now();
    const r = await window.__CAM_PLAN__.waitForAnalysis(120000);
    return { durationMs: r.durationMs, totalBasket: r.totalBasketEvents, total: r.totalEvents, waited: Date.now() - t0 };
  });
  check('Worker 全量分析完成', analysis.totalBasket > 0, JSON.stringify(analysis));

  // 三段编排回合事件校验
  const episodes = await page.evaluate(() => {
    const ev = window.__CAM_PLAN__.getEvents();
    const find = (cam, player, t0, t1, blocker) =>
      ev.some((e) => e.cameraId === cam && e.playerId === player && e.startT >= t0 && e.endT <= t1 && e.occluderId === blocker);
    return {
      e1: find('RIG-CAM03', 'A33', 108, 133, 'BASKET-PLUS-POLE'),
      e2: find('RIG-CAM04', 'B55', 300, 341, 'BASKET-MINUS-POLE'),
      e3: find('RIG-CAM06', 'B14', 430, 471, 'STAND-E-R5-CROWD-1'),
      basketCount: window.__CAM_PLAN__.getBasketEvents().length,
    };
  });
  check('E1 东端篮架立柱遮挡事件可检出', episodes.e1);
  check('E2 西端篮架立柱遮挡事件可检出', episodes.e2);
  check('E3 东侧看台观众遮挡事件可检出', episodes.e3);
  check('全部篮架遮挡事件数量合理(>=60)', episodes.basketCount >= 60, `basketEvents=${episodes.basketCount}`);

  // 自检 API
  const selfCheck = await page.evaluate(() => window.__CAM_PLAN__.runSelfCheck());
  check('浏览器内遮挡自检全部通过', selfCheck.every((i) => i.pass), `${selfCheck.filter((i) => i.pass).length}/${selfCheck.length}`);

  // 逐页截图 + 基础渲染检查
  const routes = ['venue', 'placement', 'preview', 'coverage', 'switcher', 'library', 'plans'];
  for (const route of routes) {
    await page.evaluate((r) => window.__CAM_PLAN__.navigate(r), route);
    await page.waitForTimeout(2200);
    await page.screenshot({ path: path.join(SHOT_DIR, `${route}.png`), timeout: 60000 });
    const canvasCount = await page.locator('canvas').count();
    check(`页面 ${route} 渲染（canvas=${canvasCount}）`, canvasCount >= (route === 'library' || route === 'plans' ? 0 : 1));
  }

  // 覆盖页事件行
  await page.evaluate(() => window.__CAM_PLAN__.navigate('coverage'));
  await page.waitForTimeout(1200);
  const eventRows = await page.locator('.event-row').count();
  check('覆盖页事件清单渲染', eventRows > 0, `eventRows=${eventRows}`);
  const mapCanvas = await page.locator('.coverage-map-canvas').evaluate((c) => ({ w: c.width, h: c.height }));
  check('覆盖地图画布已绘制', mapCanvas.w > 100 && mapCanvas.h > 100, JSON.stringify(mapCanvas));

  // 切换台六机位帧率采样
  await page.evaluate(() => window.__CAM_PLAN__.navigate('switcher'));
  await page.waitForTimeout(3500);
  const fpsSamples = [];
  for (let i = 0; i < 10; i++) {
    const f = await page.evaluate(() => window.__CAM_PLAN__.fps());
    if (f.fps > 0) fpsSamples.push(f.fps);
    await sleep(600);
  }
  const avgFps = fpsSamples.reduce((a, b) => a + b, 0) / Math.max(1, fpsSamples.length);
  const minFps = Math.min(...fpsSamples);
  console.log(`六机位帧率采样: ${fpsSamples.join(', ')}  avg=${avgFps.toFixed(1)} min=${minFps}`);
  if (softRenderer) {
    check('六机位同屏在软件渲染下保持可用帧率(avg>=12)', avgFps >= 12, `avg=${avgFps.toFixed(1)} min=${minFps} renderer=${glRenderer}`);
  } else {
    check('六机位同屏平均 FPS >= 30（硬件 GPU）', avgFps >= 30, `avg=${avgFps.toFixed(1)} min=${minFps} renderer=${glRenderer}`);
  }
  const swFrames = await page.locator('.sw-frame').count();
  check('切换台 6 个机位覆盖框', swFrames === 6, `swFrames=${swFrames}`);

  // 交互：点击第一个源按钮 + CUT
  await page.locator('.source-btn').nth(2).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('c');
  await page.waitForTimeout(500);
  const logRows = await page.locator('.log-row').count();
  check('切换台 CUT 产生切换记录', logRows >= 1, `logRows=${logRows}`);

  // 方案保存到 IndexedDB
  await page.evaluate(() => window.__CAM_PLAN__.navigate('plans'));
  await page.waitForTimeout(1000);
  await page.click('button:has-text("保存方案")');
  await page.waitForTimeout(1500);
  const planCards = await page.locator('.plan-card').count();
  check('方案保存到 IndexedDB 并列出', planCards >= 1, `planCards=${planCards}`);
  const sheetRows = await page.locator('.sheet-table tbody tr').count();
  check('机位表输出 6 行', sheetRows === 6, `rows=${sheetRows}`);

  // 回放驱动：跳到 E1 时刻并播放一小段
  await page.evaluate(() => { window.__CAM_PLAN__.seek(124); });
  await page.waitForTimeout(300);
  const t = await page.evaluate(() => window.__CAM_PLAN__.store.time);
  check('回放 seek 到 124s', Math.abs(t - 124) < 0.2, `t=${t}`);

  // 控制台错误（过滤 Babylon/浏览器无害警告）
  const meaningfulErrors = [...new Set([...consoleErrors, ...pageErrors])].filter(
    (e) => !/Failed to load resource|favicon|WebGL|swiftshader|GPU|ANGLE|ContextResult/i.test(e),
  );
  check('无未捕获页面错误/控制台 error', meaningfulErrors.length === 0, meaningfulErrors.slice(0, 5).join(' || '));
  if (consoleErrors.length) console.log('--- 全部 console.error（含过滤） ---\n' + [...new Set(consoleErrors)].slice(0, 15).join('\n'));
  if (pageErrors.length) console.log('--- pageerror ---\n' + pageErrors.slice(0, 10).join('\n'));
} catch (e) {
  check('冒烟执行异常', false, e?.stack || String(e));
  await page.screenshot({ path: path.join(SHOT_DIR, 'error.png'), fullPage: true, timeout: 60000 }).catch(() => {});
} finally {
  await browser.close();
  if (server) {
    try {
      spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      server.kill();
    }
  }
}

const failed = results.filter((r) => !r.pass);
fs.writeFileSync(path.join(SHOT_DIR, 'smoke-result.json'), JSON.stringify({ results, at: new Date().toISOString() }, null, 2));
console.log(`\n冒烟结果: ${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
