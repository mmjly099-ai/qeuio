'use strict';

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
    const errCode =
      (primaryErr && typeof primaryErr.code === 'string' && /^[A-Z0-9_]+$/.test(primaryErr.code)
        ? primaryErr.code
        : null) || 'SERVER_LOAD_FAILED';
    app = (_req, res) => {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'تعذر تشغيل خادم API.',
          code: errCode,
        })
      );
    };
  }
}

module.exports = function handler(req, res) {
  return app(req, res);
};
