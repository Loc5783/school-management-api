'use strict';

/**
 * @fileoverview Khởi tạo & gắn Cổng Tài liệu Kỹ thuật OpenAPI 3.0.3 (Swagger UI v3.1) + Từ điển Cơ sở dữ liệu 7 Phân vùng.
 *
 * Đường dẫn truy cập:
 * - `GET /api-docs` hoặc `GET /api/docs`: Giao diện tương tác Swagger UI chuẩn thương hiệu Kindexa.
 * - `GET /api-docs.json`, `GET /api/openapi.json` hoặc `GET /api/v1/openapi.json`: Đặc tả JSON OpenAPI 3.0.3.
 * - `GET /api/docs/database`: Từ điển cấu trúc 7 Phân vùng Database, khóa ngoại (`ref`) và chỉ mục (`indexes`).
 */

const swaggerUi = require('swagger-ui-express');
const { introspectAllDatabaseModels } = require('./mongooseSchemaConverter');
const { isStrictProductionMode } = require('../config/productionSecurityGuard');
const { verifySaasToken } = require('../saas/utils/saasJwt');
const { CUSTOM_SWAGGER_JS, SWAGGER_UI_OPTIONS } = require('./swaggerUiTheme');
const {
  OPENAPI_TAGS,
  OPENAPI_SECURITY_SCHEMES,
  OPENAPI_SHARED_SCHEMAS,
  buildDeveloperOverviewMarkdown
} = require('./swaggerOverviewAndSchemas');
const { HTTP_METHODS, mergeOpenApiPaths } = require('./paths/swaggerHelpers');

const { swaggerPathsPart1 } = require('./swaggerPathsPart1');
const { swaggerPathsPart2 } = require('./swaggerPathsPart2');
const { swaggerPathsPart3 } = require('./swaggerPathsPart3');
const { swaggerAuthAndSuperAdminPaths } = require('./paths/swaggerAuthAndSuperAdminPaths');
const { swaggerWebhookPaths } = require('./paths/swaggerWebhookPaths');
const { swaggerRfidAndBiometricDevicePaths } = require('./paths/swaggerRfidAndBiometricDevicePaths');
const { swaggerSystemHrTimesheetPaths } = require('./paths/swaggerSystemHrTimesheetPaths');
const { swaggerFinancePaths } = require('./paths/swaggerFinancePaths');
const { swaggerNutritionPaths } = require('./paths/swaggerNutritionPaths');
const { swaggerSchoolOpsAndCommPaths } = require('./paths/swaggerSchoolOpsAndCommPaths');

let cachedSpec = null;
let cachedDbDictionary = null;
let cachedSwaggerUiMiddleware = null;

/**
 * Đếm tổng số thao tác HTTP (`get`, `post`, `put`, `patch`, `delete`) trong bản đồ `paths`.
 *
 * @param {Record<string, Object>} pathsObj - Đối tượng `paths` của OpenAPI.
 * @returns {number}
 */
const countDocumentedOperations = (pathsObj) =>
  Object.values(pathsObj || {}).reduce(
    (sum, pathItem) => sum + Object.keys(pathItem || {}).filter((k) => HTTP_METHODS.has(k)).length,
    0
  );

/**
 * Xóa bộ nhớ đệm đặc tả OpenAPI (phục vụ kiểm thử hoặc làm tươi nóng).
 */
const resetSwaggerCache = () => {
  cachedSpec = null;
  cachedDbDictionary = null;
  cachedSwaggerUiMiddleware = null;
};

/**
 * Xây dựng và lưu bộ nhớ đệm đặc tả OpenAPI 3.0.3 hoàn chỉnh cùng Từ điển 7 phân vùng Database.
 *
 * @returns {{ spec: Object, databaseDictionary: Array<Object> }}
 */
const getOpenApiSpecAndDictionary = () => {
  if (cachedSpec && cachedDbDictionary) {
    return { spec: cachedSpec, databaseDictionary: cachedDbDictionary };
  }

  const { dbSchemas, databaseDictionary } = introspectAllDatabaseModels();
  cachedDbDictionary = databaseDictionary;

  // Hợp nhất sâu theo từng HTTP method để các bản cập nhật v3.1 (Auth 1 bước, Webhook, RFID, Timesheet, Purge...)
  // bổ sung và nâng cấp chính xác mà không làm mất method anh em trên cùng đường dẫn
  const mergedPaths = mergeOpenApiPaths(
    swaggerPathsPart1,
    swaggerPathsPart2,
    swaggerPathsPart3,
    swaggerAuthAndSuperAdminPaths,
    swaggerWebhookPaths,
    swaggerRfidAndBiometricDevicePaths,
    swaggerSystemHrTimesheetPaths,
    swaggerFinancePaths,
    swaggerNutritionPaths,
    swaggerSchoolOpsAndCommPaths
  );

  const totalOperations = countDocumentedOperations(mergedPaths);

  cachedSpec = {
    openapi: '3.0.3',
    info: {
      title: 'Tài liệu API, Webhook/RFID & Cơ sở dữ liệu — Hệ thống Quản lý Trường Mầm non Kindexa',
      version: '3.1.0',
      description: buildDeveloperOverviewMarkdown(databaseDictionary, totalOperations),
      contact: {
        name: 'Đội ngũ Phát triển Hệ thống Quản lý Mầm non Kindexa'
      }
    },
    servers: [
      {
        url: '/',
        description: 'Máy chủ hiện tại (Tự động theo Domain HTTPS / IP LAN / Localhost đang mở)'
      },
      {
        url: 'https://chaosin3d.io.vn',
        description: 'Máy chủ Production Kindexa SaaS (HTTPS)'
      },
      {
        url: 'http://localhost:5001',
        description: 'Máy chủ Localhost phát triển (Cổng 5001)'
      }
    ],
    tags: OPENAPI_TAGS,
    security: [{ BearerAuth: [] }],
    components: {
      securitySchemes: OPENAPI_SECURITY_SCHEMES,
      schemas: {
        ...OPENAPI_SHARED_SCHEMAS,
        ...dbSchemas
      }
    },
    paths: mergedPaths
  };

  return { spec: cachedSpec, databaseDictionary: cachedDbDictionary };
};

/**
 * Cổng bảo vệ tài liệu kỹ thuật Swagger & Từ điển CSDL trên môi trường Production:
 * - Ở Dev / Test hoặc khi bật tường minh `ENABLE_SWAGGER_DOCS=true`: cho phép truy cập trực tiếp.
 * - Ở Production mặc định: chỉ cho phép truy cập khi đính kèm Bearer Token hợp lệ của `PlatformAdmin`,
 *   ngược lại trả về 404 kín đáo để bảo vệ sơ đồ CSDL nội bộ.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const swaggerProductionGateMiddleware = (req, res, next) => {
  if (!isStrictProductionMode() || process.env.ENABLE_SWAGGER_DOCS === 'true') {
    return next();
  }

  const authHeader = String(req.header('Authorization') || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (bearerToken) {
    try {
      verifySaasToken(bearerToken, 'PLATFORM_ADMIN_ACCESS');
      return next();
    } catch {
      // Trả 404 đồng nhất bên dưới để không làm lộ endpoint tài liệu nội bộ khi chưa cấp quyền
    }
  }

  return res.status(404).json({
    success: false,
    message: 'Không tìm thấy đường dẫn API'
  });
};

/**
 * Gắn các endpoint tài liệu OpenAPI / Swagger UI và Từ điển Database vào ứng dụng Express.
 * NOTE: Phải được gọi TRƯỚC `tenantFeatureGate` và `attachFrontendStatic` để không bị nuốt route.
 *
 * @param {import('express').Application} app
 */
const attachSwaggerDocs = (app) => {
  const sendOpenApiJson = (req, res) => {
    const { spec } = getOpenApiSpecAndDictionary();
    res.setHeader('Cache-Control', 'no-cache');
    return res.status(200).json(spec);
  };

  const sendDatabaseDictionary = (req, res) => {
    const { databaseDictionary } = getOpenApiSpecAndDictionary();
    const totalCollections = databaseDictionary.reduce((sum, z) => sum + z.collectionCount, 0);
    return res.status(200).json({
      success: true,
      totalZones: databaseDictionary.length,
      totalCollections,
      zones: databaseDictionary
    });
  };

  const sendCustomSwaggerJs = (req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    return res.status(200).send(CUSTOM_SWAGGER_JS);
  };

  app.get('/api-docs.json', swaggerProductionGateMiddleware, sendOpenApiJson);
  app.get('/api/openapi.json', swaggerProductionGateMiddleware, sendOpenApiJson);
  app.get('/api/v1/openapi.json', swaggerProductionGateMiddleware, sendOpenApiJson);
  app.get('/api/docs/database', swaggerProductionGateMiddleware, sendDatabaseDictionary);
  app.get('/api-docs/kindexa-swagger-enhancer.js', swaggerProductionGateMiddleware, sendCustomSwaggerJs);
  app.get('/api/docs/kindexa-swagger-enhancer.js', swaggerProductionGateMiddleware, sendCustomSwaggerJs);

  const setupMiddleware = (req, res, next) => {
    if (!cachedSwaggerUiMiddleware) {
      const { spec } = getOpenApiSpecAndDictionary();
      cachedSwaggerUiMiddleware = swaggerUi.setup(spec, SWAGGER_UI_OPTIONS);
    }
    return cachedSwaggerUiMiddleware(req, res, next);
  };

  app.use('/api-docs', swaggerProductionGateMiddleware, swaggerUi.serve, setupMiddleware);
  app.use('/api/docs', swaggerProductionGateMiddleware, swaggerUi.serve, setupMiddleware);
};

module.exports = {
  countDocumentedOperations,
  resetSwaggerCache,
  getOpenApiSpecAndDictionary,
  attachSwaggerDocs
};
