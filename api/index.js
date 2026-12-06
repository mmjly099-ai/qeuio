'use strict';

const mod = require('../dist/server.cjs');
const app = mod.default || mod;

module.exports = function handler(req, res) {
  return app(req, res);
};
