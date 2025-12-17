// =============================================================================
// Schedule Routes
// =============================================================================
// Defines all scheduling and time-blocking related API endpoints.
// All routes require API key authentication.
// =============================================================================

const express = require('express');
const router = express.Router();
const scheduleController = require('../controllers/scheduleController');

// -----------------------------------------------------------------------------
// Route Definitions
// -----------------------------------------------------------------------------

/**
 * GET /api/schedule/availability
 * Gets availability for team members.
 * 
 * Query params: memberId, startDate, endDate, duration
 */
router.get('/availability', scheduleController.getAvailability);

/**
 * POST /api/schedule/time-blocks
 * Creates a new time block.
 * 
 * Body: { teamMemberId, startTime, endTime, available, source }
 */
router.post('/time-blocks', scheduleController.createTimeBlock);

/**
 * GET /api/schedule/time-blocks/:memberId
 * Gets time blocks for a team member.
 * 
 * Query params: startDate, endDate, availableOnly
 */
router.get('/time-blocks/:memberId', scheduleController.getTimeBlocks);

/**
 * POST /api/schedule/assign
 * Assigns a task to a team member.
 * 
 * Body: { taskId, memberId, timeBlockId, createCalendarEvent }
 */
router.post('/assign', scheduleController.assignTaskToSchedule);

/**
 * POST /api/schedule/delegate
 * AI-powered task delegation.
 * 
 * Body: { taskId, autoAssign, useAI }
 */
router.post('/delegate', scheduleController.delegateTask);

/**
 * POST /api/schedule/delegate-batch
 * Batch delegate unassigned tasks.
 * 
 * Body: { limit, autoAssign }
 */
router.post('/delegate-batch', scheduleController.delegateBatch);

/**
 * POST /api/schedule/sync-calendar/:memberId
 * Syncs time blocks from a member's calendar.
 * 
 * Body: { startDate, endDate }
 */
router.post('/sync-calendar/:memberId', scheduleController.syncCalendar);

module.exports = router;

