'use strict';

const fs = require('fs');
const path = require('path');

const localSharedPath = path.resolve(__dirname, '../../../shared/allergenFormatter.js');
const dockerSharedPath = path.resolve(__dirname, '../../shared/allergenFormatter.js');

module.exports = fs.existsSync(localSharedPath)
  ? require(localSharedPath)
  : require(dockerSharedPath);
