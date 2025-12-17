// =============================================================================
// Task Routes
// =============================================================================
// Defines all task-related API endpoints.
// All routes require API key authentication (handled by middleware in app.js).
// =============================================================================

const express = require('express');
const router = express.Router();
const taskController = require('../controllers/taskController');

// -----------------------------------------------------------------------------
// Route Definitions
// -----------------------------------------------------------------------------

/**
 * GET /api/tasks
 * Lists all tasks with optional filtering and pagination.
 * 
 * Query params: status, category, assignedTo, priority, aiProcessed,
 *               riskFlag, label, hashtag, page, limit, sort
 */
router.get('/', taskController.listTasks);

/**
 * POST /api/tasks
 * Creates a new task.
 * 
 * Body: { title, description, dueDate, priority, labels, hashtags }
 */
router.post('/', taskController.createTask);

/**
 * POST /api/tasks/process-batch
 * Batch processes unprocessed tasks with AI.
 * 
 * Body: { limit, attemptCompletion }
 */
router.post('/process-batch', taskController.processBatch);

/**
 * GET /api/tasks/:id
 * Gets a single task by ID.
 */
router.get('/:id', taskController.getTask);

/**
 * PUT /api/tasks/:id
 * Updates a task.
 * 
 * Body: Any task fields to update
 */
router.put('/:id', taskController.updateTask);

/**
 * DELETE /api/tasks/:id
 * Deletes a task.
 */
router.delete('/:id', taskController.deleteTask);

/**
 * POST /api/tasks/:id/process
 * Triggers AI processing for a specific task.
 * 
 * Body: { attemptCompletion }
 */
router.post('/:id/process', taskController.processTask);

module.exports = router;

