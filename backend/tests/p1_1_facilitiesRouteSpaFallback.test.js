'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { attachFrontendStatic } = require('../src/middlewares/staticFrontendMiddleware');

describe('[P1-1] SPA /facilities Route & Static /assets Directory Collision Guard', () => {
  let tmpDistDir;
  let app;
  let prevDistEnv;

  beforeAll(() => {
    prevDistEnv = process.env.FRONTEND_DIST_PATH;
    tmpDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kindexa-p1-1-dist-'));
    fs.mkdirSync(path.join(tmpDistDir, 'assets'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDistDir, 'index.html'),
      '<!doctype html><html><body><div id="root">Kindexa SPA</div></body></html>',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDistDir, 'assets', 'index-test123.js'),
      'console.log("bundle ok");',
      'utf8'
    );

    process.env.FRONTEND_DIST_PATH = tmpDistDir;
    app = express();
    app.get('/api/health', (_req, res) => res.json({ ok: true }));
    attachFrontendStatic(app);
  });

  afterAll(() => {
    if (prevDistEnv === undefined) {
      delete process.env.FRONTEND_DIST_PATH;
    } else {
      process.env.FRONTEND_DIST_PATH = prevDistEnv;
    }
    if (tmpDistDir && fs.existsSync(tmpDistDir)) {
      fs.rmSync(tmpDistDir, { recursive: true, force: true });
    }
  });

  test('1. Direct load / reload of /facilities returns index.html (200) for SPA router', async () => {
    const res = await request(app).get('/facilities');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('Kindexa SPA');
  });

  test('2. Legacy bookmark / notification link /assets no longer 301->404 JSON; returns index.html so SPA redirects cleanly to /facilities', async () => {
    const res = await request(app).get('/assets');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('Kindexa SPA');
  });

  test('3. Real Vite bundle files under /assets/* still load with 1y immutable cache, and missing bundle files still return 404 JSON', async () => {
    const validChunk = await request(app).get('/assets/index-test123.js');
    expect(validChunk.status).toBe(200);
    expect(validChunk.text).toContain('bundle ok');
    expect(validChunk.headers['cache-control']).toMatch(/immutable/);

    const missingChunk = await request(app).get('/assets/missing-old-chunk.js');
    expect(missingChunk.status).toBe(404);
    expect(missingChunk.body.success).toBe(false);
  });

  test('4. All other core SPA routes resolve cleanly to index.html on direct navigation / refresh', async () => {
    const spaRoutes = [
      '/dashboard',
      '/principal',
      '/students',
      '/classrooms',
      '/attendance',
      '/kitchen',
      '/nutrition',
      '/finance',
      '/accounting',
      '/hr',
      '/accounts',
      '/pickups',
      '/guard',
      '/multi-school'
    ];
    for (const route of spaRoutes) {
      const res = await request(app).get(route);
      expect(res.status).toBe(200);
      expect(res.text).toContain('Kindexa SPA');
    }
  });
});
