'use strict';
// Where local data lives. DATA_DIR overrides it (used by the tests).
const path = require('path');
module.exports = () => process.env.DATA_DIR || path.join(__dirname, '..', '.data');
