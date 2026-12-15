'use strict';

const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const {
  rejectVicePrincipalFinance,
  rejectKitchenHelperManagement
} = require('../../middlewares/subRoleAccessMiddleware');
const {
  createItem,
  getItems,
  updateItem,
  deleteItem,
  createProcurementRequest,
  getProcurementRequests,
  approveProcurementRequest,
  createPurchaseOrder,
  getPurchaseOrders,
  updatePurchaseOrderStatus,
  updatePurchaseOrderDetails,
  getProcurementSuppliers,
  createAsset,
  getAssets,
  updateAsset,
  deleteAsset,
  addMaintenance,
  liquidateAsset
} = require('../../controllers/procurementController');
const { getRequestSaasMode, isProcurementAllowed } = require('../utils/saasMode');

// Defense-in-depth: Procurement module gating
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isProcurementAllowed(saasMode)) {
    return next('router');
  }
  next();
});

router.use(schoolAuthMiddleware);

// Items Master
router.post('/items', roleCheck(['admin', 'principal']), createItem);
router.get('/items', roleCheck(['admin', 'principal', 'accountant', 'teacher', 'chef', 'hr']), getItems);
router.put('/items/:id', roleCheck(['admin', 'principal']), updateItem);
router.delete('/items/:id', roleCheck(['admin']), deleteItem);

// Procurement Requests
router.post('/requests', roleCheck(['admin', 'principal', 'teacher', 'chef', 'accountant', 'hr']), rejectKitchenHelperManagement, createProcurementRequest);
router.get('/requests', roleCheck(['admin', 'principal', 'teacher', 'chef', 'accountant', 'hr']), getProcurementRequests);
router.put('/requests/:id/approve', roleCheck(['admin', 'principal']), approveProcurementRequest);

// Purchase Orders & Suppliers
router.get('/suppliers', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, getProcurementSuppliers);
router.post('/orders', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, createPurchaseOrder);
router.get('/orders', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, getPurchaseOrders);
router.put('/orders/:id/status', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, updatePurchaseOrderStatus);
router.put('/orders/:id/details', roleCheck(['admin', 'principal', 'accountant']), rejectVicePrincipalFinance, updatePurchaseOrderDetails);

// Assets
router.post('/assets', roleCheck(['admin', 'principal', 'accountant']), createAsset);
router.get('/assets', roleCheck(['admin', 'principal', 'accountant', 'teacher']), getAssets);
router.put('/assets/:id', roleCheck(['admin', 'principal']), updateAsset);
router.delete('/assets/:id', roleCheck(['admin']), deleteAsset);
router.post('/assets/:id/maintenance', roleCheck(['admin', 'principal']), addMaintenance);
router.post('/assets/:id/liquidate', roleCheck(['admin', 'principal']), rejectVicePrincipalFinance, liquidateAsset);

module.exports = router;
