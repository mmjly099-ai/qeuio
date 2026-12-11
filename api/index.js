'use strict';

// Ensure Vercel Node File Tracer bundles runtime external packages required by _server.cjs
if (false) {
  require('dotenv/config');
  require('express');
  require('firebase-admin/app');
  require('firebase-admin/auth');
  require('@google/genai');
  require('drizzle-orm');
  require('drizzle-orm/node-postgres');
  require('drizzle-orm/pg-core');
  require('pg');
}

let app;
try {
  const mod = require('./_server.cjs');
  app = mod.default || mod;
} catch (primaryErr) {
  try {
    const fallbackMod = require('../dist/server.cjs');
    app = fallbackMod.default || fallbackMod;
  } catch (fallbackErr) {
    console.error('Failed to load bundled Express app:', primaryErr, fallbackErr);
    app = (_req, res) => {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'تعذر تشغيل خادم API.',
        })
      );
    };
  }
}

module.exports = function handler(req, res) {
  return app(req, res);
};
