// =============================================================================
// Reports Routes
// =============================================================================
// Defines all reporting and analytics related API endpoints.
// All routes require API key authentication.
// =============================================================================

const express = require('express');
const router = express.Router();
const reportController = require('../controllers/reportController');

// -----------------------------------------------------------------------------
// Route Definitions
// -----------------------------------------------------------------------------

/**
 * GET /api/reports/dashboard
 * Gets combined dashboard summary with key metrics.
 */
router.get('/dashboard', reportController.getDashboard);

/**
 * GET /api/reports/daily-risk
 * Gets the most recent daily risk report.
 * 
 * Query params: expand (optional, "tasks" to include full task details)
 */
router.get('/daily-risk', reportController.getLatestRiskReport);

/**
 * POST /api/reports/daily-risk/generate
 * Generates a new daily risk report using AI.
 * 
 * Body: { daysAhead, saveReport }
 */
router.post('/daily-risk/generate', reportController.generateRiskReport);

/**
 * GET /api/reports/history
 * Gets historical risk reports.
 * 
 * Query params: page, limit
 */
router.get('/history', reportController.getReportHistory);

/**
 * GET /api/reports/stats/tasks
 * Gets aggregate task statistics.
 */
router.get('/stats/tasks', reportController.getTaskStats);

/**
 * GET /api/reports/stats/team
 * Gets team performance statistics.
 */
router.get('/stats/team', reportController.getTeamStats);

module.exports = router;

