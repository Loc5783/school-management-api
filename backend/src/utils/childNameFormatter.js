'use strict';

/**
 * @fileoverview Cầu nối tương thích Docker Production (`/app/src` + `/app/shared`)
 * và môi trường Local (`backend/src` + `shared`) cho `childNameFormatter`.
 */

const fs = require('fs');
const path = require('path');

const localSharedPath = path.resolve(__dirname, '../../../shared/childNameFormatter.js');
const dockerSharedPath = path.resolve(__dirname, '../../shared/childNameFormatter.js');

module.exports = fs.existsSync(localSharedPath)
  ? require(localSharedPath)
  : require(dockerSharedPath);
