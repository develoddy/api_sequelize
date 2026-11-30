import { Router } from "express";
import auth from '../../../../../middlewares/auth.js';
import { requirePrintfulAdmin } from '../../../../../middlewares/requirePrintfulAdmin.js';

import { 
    list,
    show,
    getDashboardStats,
} from "../controllers/productPrintful.controller.js";

import {
    getOrders,
    getOrderById,
    syncOrderStatus,
    cancelOrder,
    retryOrder,
    getOrderShipments,
    estimateOrderCosts
} from "../controllers/orderPrintful.controller.js";

import {
    getFinancialStats,
    getProductsRanking,
    getTimeline
} from "../controllers/analyticsPrintful.controller.js";

import {
    calculateShippingRates,
    getShippingCountries,
    getCountryStates
} from "../controllers/shippingPrintful.controller.js";

import {
    syncStock,
    getDiscontinuedProducts,
    getPriceChanges,
    updateProduct,
    getStockStats
} from "../controllers/stockSyncPrintful.controller.js";

import {
    handleWebhook,
    getWebhookLogs,
    getWebhookStats
} from "../controllers/webhookPrintful.controller.js";

import {
    syncOrderToPrintful
} from "../controllers/autoSyncPrintful.controller.js";

import {
    createTestReceipt,
    updateReceiptStatus
} from "../testing/testReceipt.controller.js";

import {
    createTestSale
} from "../testing/testSale.controller.js";

import {
    resetTestSale
} from "../testing/resetSale.controller.js";

import {
    runRetryQueueNow
} from "../../../../../cron/cronJobs.js";

import {
    testSendShippedEmail,
    testSimulatePackageShipped,
    testSendPrintingEmail,
    testSimulateOrderCreated,
    testSendSyncFailedAlert,
    testSimulateOrderFailed,
    testSendDeliveredEmail,
    testSendDailyReport
} from "../testing/testEmailNotifications.controller.js";

import {
    getFailedOrders,
    getRetryLogs,
    retryFailedOrder,
    cancelRetryJob,
    editAndRetry,
    getRetryStats
} from "../controllers/adminRetry.controller.js";

const router = Router();

// Test operations are available only in development.
router.use("/test", (req, res, next) => {
    res.set('Cache-Control', 'no-store');

    if (req.method === 'GET' && req.path === '/') {
        return next();
    }

    if (process.env.NODE_ENV !== 'development') {
        return res.status(404).json({
            success: false,
            message: 'Not found'
        });
    }

    return auth.verifyEcommerce(req, res, () =>
        requirePrintfulAdmin(req, res, next)
    );
});

// Test endpoint para el frontend
router.get("/test", (req, res) => {
    res.json({ 
        status: 'ok', 
        service: 'Printful', 
        timestamp: new Date().toISOString(),
        message: 'Printful service is operational' 
    });
});

// Product routes
router.get("/list", auth.verifyEcommerce, list);
router.get("/show/:id", auth.verifyEcommerce, show);
router.get("/dashboard-stats", auth.verifyEcommerce, requirePrintfulAdmin, getDashboardStats);

// Order routes
router.get("/orders", auth.verifyEcommerce, requirePrintfulAdmin, getOrders);
router.get("/orders/:id", auth.verifyEcommerce, requirePrintfulAdmin, getOrderById);
router.get("/orders/:id/sync", auth.verifyEcommerce, requirePrintfulAdmin, syncOrderStatus);
router.delete("/orders/:id", auth.verifyEcommerce, requirePrintfulAdmin, cancelOrder);
router.post("/orders/:id/retry", auth.verifyEcommerce, requirePrintfulAdmin, retryOrder);
router.get("/orders/:id/shipments", auth.verifyEcommerce, requirePrintfulAdmin, getOrderShipments);
router.post("/orders/estimate-costs", auth.verifyEcommerce, requirePrintfulAdmin, estimateOrderCosts);

// AUTO-SYNC: Receipt → Sale → Printful (admin only)
router.post("/sync-order", auth.verifyEcommerce, requirePrintfulAdmin, syncOrderToPrintful);

// Analytics routes
router.get("/analytics/financial", auth.verifyEcommerce, requirePrintfulAdmin, getFinancialStats);
router.get("/analytics/products", auth.verifyEcommerce, requirePrintfulAdmin, getProductsRanking);
router.get("/analytics/timeline", auth.verifyEcommerce, requirePrintfulAdmin, getTimeline);

// Shipping routes
router.post("/shipping/rates", auth.verifyEcommerce, calculateShippingRates);
router.get("/shipping/countries", auth.verifyEcommerce, getShippingCountries);
router.get("/shipping/countries/:code/states", auth.verifyEcommerce, getCountryStates);

// Stock Sync routes
router.get("/stock/sync", auth.verifyEcommerce, requirePrintfulAdmin, syncStock);
router.get("/stock/discontinued", auth.verifyEcommerce, requirePrintfulAdmin, getDiscontinuedProducts);
router.get("/stock/price-changes", auth.verifyEcommerce, requirePrintfulAdmin, getPriceChanges);
router.post("/stock/update/:id", auth.verifyEcommerce, requirePrintfulAdmin, updateProduct);
router.get("/stock/stats", auth.verifyEcommerce, requirePrintfulAdmin, getStockStats);

// 🧪 TEST ENDPOINTS (temporales - eliminar en producción)
router.post("/test/create-sale", createTestSale);
router.post("/test/create-receipt", createTestReceipt);
router.put("/test/receipt/:id/status", updateReceiptStatus);
router.post("/test/reset-sale", resetTestSale);

// 🧪 TEST EMAIL NOTIFICATIONS (Sprint 6B)
router.post("/test/send-shipped-email", testSendShippedEmail);
router.post("/test/simulate-package-shipped", testSimulatePackageShipped);
router.post("/test/send-printing-email", testSendPrintingEmail);
router.post("/test/simulate-order-created", testSimulateOrderCreated);
router.post("/test/send-sync-failed-alert", testSendSyncFailedAlert);
router.post("/test/simulate-order-failed", testSimulateOrderFailed);
router.post("/test/send-delivered-email", testSendDeliveredEmail);
router.post("/test/send-daily-report", testSendDailyReport);

// 🧪 TEST RETRY QUEUE (Sprint 6D)
router.post("/test/run-retry-queue", async (req, res) => {
  try {
    const result = await runRetryQueueNow();
    res.json({
      success: true,
      message: 'Retry queue ejecutado manualmente',
      result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error ejecutando retry queue',
      error: error.message
    });
  }
});

router.get("/test/retry-stats", async (req, res) => {
  try {
    const { getRetryStats } = await import("../controllers/adminRetry.controller.js");
    await getRetryStats(req, res);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error obteniendo stats',
      error: error.message
    });
  }
});

router.get("/test/failed-orders", async (req, res) => {
  try {
    const { getFailedOrders } = await import("../controllers/adminRetry.controller.js");
    await getFailedOrders(req, res);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error obteniendo failed orders',
      error: error.message
    });
  }
});

// Webhook routes (⚠️ Sin autenticación - Printful necesita acceso público)
router.post("/webhook", handleWebhook);
router.get("/webhook/logs", auth.verifyEcommerce, requirePrintfulAdmin, getWebhookLogs);
router.get("/webhook/stats", auth.verifyEcommerce, requirePrintfulAdmin, getWebhookStats);

// 🆕 ADMIN RETRY MANAGEMENT (Sprint 6D)
router.get("/admin/failed-orders", auth.verifyEcommerce, requirePrintfulAdmin, getFailedOrders);
router.get("/admin/retry-logs/:jobId", auth.verifyEcommerce, requirePrintfulAdmin, getRetryLogs);
router.post("/admin/retry/:saleId", auth.verifyEcommerce, requirePrintfulAdmin, retryFailedOrder);
router.post("/admin/cancel-job/:jobId", auth.verifyEcommerce, requirePrintfulAdmin, cancelRetryJob);
router.patch("/admin/edit-and-retry/:saleId", auth.verifyEcommerce, requirePrintfulAdmin, editAndRetry);
router.get("/admin/retry-stats", auth.verifyEcommerce, requirePrintfulAdmin, getRetryStats);

export default router;