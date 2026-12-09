'use strict';

/**
 * @fileoverview Router dự phòng cho nhánh `/api/webhooks/timekeeping` (tương thích song song với `/api/attendance/webhook`).
 * Các API xem lịch sử gói tin (`/logs`) bắt buộc xác thực JWT quản trị trường để bảo vệ dữ liệu sinh trắc học đa trường.
 */

const express = require('express');
const webhookTestAuth = require('../middlewares/webhookTestAuthMiddleware');
const schoolAuthMiddleware = require('../saas/middlewares/schoolAuthMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const { deviceIngestLimiter } = require('../saas/middlewares/rateLimiterMiddleware');
const {
  pingWebhook,
  handleWebhook,
  getWebhookLogs,
  getWebhookLogById
} = require('../controllers/timekeepingWebhookController');

const router = express.Router();
const rawWebhookBody = express.raw({ type: '*/*', limit: '10mb' });

router.get('/', deviceIngestLimiter, webhookTestAuth, pingWebhook);
router.get('/ping', deviceIngestLimiter, webhookTestAuth, pingWebhook);
router.get('/hikvision', deviceIngestLimiter, webhookTestAuth, pingWebhook);
router.get('/hikvision/:schoolCode', deviceIngestLimiter, webhookTestAuth, pingWebhook);
router.get('/logs', schoolAuthMiddleware, roleCheck(['admin', 'principal', 'hr']), getWebhookLogs);
router.get('/logs/:id', schoolAuthMiddleware, roleCheck(['admin', 'principal', 'hr']), getWebhookLogById);
router.get('/:schoolCode', deviceIngestLimiter, webhookTestAuth, pingWebhook);

router.post('/', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/hikvision', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/hikvision/:schoolCode', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/token/:token/hikvision', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/token/:token/hikvision/:schoolCode', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);
router.post('/:schoolCode', deviceIngestLimiter, rawWebhookBody, webhookTestAuth, handleWebhook);

module.exports = router;
