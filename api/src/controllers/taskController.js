// =============================================================================
// Task Controller
// =============================================================================
// Handles all task-related HTTP requests including CRUD operations
// and AI processing triggers.
// =============================================================================

const mongoService = require('../services/mongoService');
const claudeService = require('../services/claudeService');
const logger = require('../utils/logger');
const { asyncHandler, NotFoundError, BadRequestError, ValidationError } = require('../middleware/errorHandler');

// -----------------------------------------------------------------------------
// Create Task
// -----------------------------------------------------------------------------

/**
 * POST /api/tasks
 * Creates a new task.
 * 
 * Request body:
 * - title (required): Task title
 * - description: Task description
 * - dueDate: ISO date string
 * - priority: "low" | "medium" | "high" | "urgent"
 * - labels: Array of labels
 * - hashtags: Array of hashtags
 */
const createTask = asyncHandler(async (req, res) => {
  const { title, description, dueDate, priority, labels, hashtags } = req.body;
  
  // Validate required fields
  if (!title || typeof title !== 'string' || title.trim().length === 0) {
    throw new BadRequestError('Title is required');
  }
  
  // Build task data
  const taskData = {
    title: title.trim(),
    description: description?.trim() || null,
    dueDate: dueDate ? new Date(dueDate) : null,
    priority: priority || null,
    labels: Array.isArray(labels) ? labels : [],
    hashtags: Array.isArray(hashtags) ? hashtags : []
  };
  
  // Validate due date if provided
  if (taskData.dueDate && isNaN(taskData.dueDate.getTime())) {
    throw new BadRequestError('Invalid due date format');
  }
  
  // Validate priority if provided
  const validPriorities = ['low', 'medium', 'high', 'urgent'];
  if (taskData.priority && !validPriorities.includes(taskData.priority)) {
    throw new BadRequestError(`Priority must be one of: ${validPriorities.join(', ')}`);
  }
  
  // Create the task
  const task = await mongoService.createTask(taskData);
  
  logger.info(`Task created: ${task._id}`);
  
  res.status(201).json({
    success: true,
    message: 'Task created successfully',
    task
  });
});

// -----------------------------------------------------------------------------
// Get Task by ID
// -----------------------------------------------------------------------------

/**
 * GET /api/tasks/:id
 * Retrieves a single task by ID.
 */
const getTask = asyncHandler(async (req, res) => {
  const { id } = req.params;
  
  // Validate ObjectId format
  if (!mongoService.isValidObjectId(id)) {
    throw new BadRequestError('Invalid task ID format');
  }
  
  const task = await mongoService.getTaskById(id);
  
  if (!task) {
    throw new NotFoundError('Task not found');
  }
  
  res.json({
    success: true,
    task
  });
});

// -----------------------------------------------------------------------------
// List Tasks
// -----------------------------------------------------------------------------

/**
 * GET /api/tasks
 * Lists tasks with optional filtering and pagination.
 * 
 * Query parameters:
 * - status: Filter by status
 * - category: Filter by category
 * - assignedTo: Filter by assignee ID
 * - priority: Filter by priority
 * - aiProcessed: Filter by AI processing status (true/false)
 * - riskFlag: Filter by risk flag (true/false)
 * - label: Filter by label (can be repeated)
 * - hashtag: Filter by hashtag (can be repeated)
 * - page: Page number (default: 1)
 * - limit: Items per page (default: 50, max: 100)
 * - sort: Sort field (default: -createdAt)
 */
const listTasks = asyncHandler(async (req, res) => {
  const {
    status,
    category,
    assignedTo,
    priority,
    aiProcessed,
    riskFlag,
    label,
    hashtag,
    page = 1,
    limit = 50,
    sort = '-createdAt'
  } = req.query;
  
  // Build filter
  const filter = {};
  
  if (status) filter.status = status;
  if (category) filter.category = category;
  if (priority) filter.priority = priority;
  
  // Handle assignedTo special case for unassigned
  if (assignedTo === 'null' || assignedTo === 'unassigned') {
    filter.assignedTo = null;
  } else if (assignedTo) {
    filter.assignedTo = assignedTo;
  }
  
  // Handle boolean filters
  if (aiProcessed !== undefined) {
    filter.aiProcessed = aiProcessed === 'true';
  }
  if (riskFlag !== undefined) {
    filter.riskFlag = riskFlag === 'true';
  }
  
  // Handle array filters
  if (label) {
    const labels = Array.isArray(label) ? label : [label];
    filter.labels = { $in: labels };
  }
  if (hashtag) {
    const hashtags = Array.isArray(hashtag) ? hashtag : [hashtag];
    filter.hashtags = { $in: hashtags };
  }
  
  // Parse pagination
  const pageNum = Math.max(1, parseInt(page) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 50));
  const skip = (pageNum - 1) * limitNum;
  
  // Parse sort
  const sortObj = {};
  const sortField = sort.startsWith('-') ? sort.slice(1) : sort;
  const sortDir = sort.startsWith('-') ? -1 : 1;
  sortObj[sortField] = sortDir;
  
  // Execute query
  const result = await mongoService.listTasks({
    filter,
    skip,
    limit: limitNum,
    sort: sortObj
  });
  
  res.json({
    success: true,
    ...result,
    page: pageNum,
    limit: limitNum
  });
});

// -----------------------------------------------------------------------------
// Update Task
// -----------------------------------------------------------------------------

/**
 * PUT /api/tasks/:id
 * Updates a task.
 * 
 * Request body can include any task field except _id and createdAt.
 */
const updateTask = asyncHandler(async (req, res) => {
  const { id } = req.params;
  
  // Validate ObjectId format
  if (!mongoService.isValidObjectId(id)) {
    throw new BadRequestError('Invalid task ID format');
  }
  
  // Check task exists
  const existing = await mongoService.getTaskById(id);
  if (!existing) {
    throw new NotFoundError('Task not found');
  }
  
  // Build updates (exclude system fields)
  const allowedFields = [
    'title', 'description', 'status', 'labels', 'hashtags',
    'category', 'assignedTo', 'estimatedTime', 'financialCost',
    'dueDate', 'priority', 'aiProcessed', 'aiAttemptResult',
    'aiAnalysis', 'riskFlag', 'riskReason', 'requiredSkills',
    'suggestedDepartment'
  ];
  
  const updates = {};
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }
  
  // Validate status if provided
  const validStatuses = ['uncategorized', 'categorized', 'assigned', 'in_progress', 'completed', 'at_risk', 'cancelled'];
  if (updates.status && !validStatuses.includes(updates.status)) {
    throw new BadRequestError(`Status must be one of: ${validStatuses.join(', ')}`);
  }
  
  // Parse dueDate if provided
  if (updates.dueDate) {
    updates.dueDate = new Date(updates.dueDate);
    if (isNaN(updates.dueDate.getTime())) {
      throw new BadRequestError('Invalid due date format');
    }
  }
  
  // Update task
  const task = await mongoService.updateTask(id, updates);
  
  logger.info(`Task updated: ${id}`);
  
  res.json({
    success: true,
    message: 'Task updated successfully',
    task
  });
});

// -----------------------------------------------------------------------------
// Delete Task
// -----------------------------------------------------------------------------

/**
 * DELETE /api/tasks/:id
 * Deletes a task.
 */
const deleteTask = asyncHandler(async (req, res) => {
  const { id } = req.params;
  
  // Validate ObjectId format
  if (!mongoService.isValidObjectId(id)) {
    throw new BadRequestError('Invalid task ID format');
  }
  
  const deleted = await mongoService.deleteTask(id);
  
  if (!deleted) {
    throw new NotFoundError('Task not found');
  }
  
  logger.info(`Task deleted: ${id}`);
  
  res.json({
    success: true,
    message: 'Task deleted successfully'
  });
});

// -----------------------------------------------------------------------------
// Process Task with AI
// -----------------------------------------------------------------------------

/**
 * POST /api/tasks/:id/process
 * Triggers AI processing for a task (categorization, labeling, estimation).
 */
const processTask = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { attemptCompletion = false } = req.body;
  
  // Validate ObjectId format
  if (!mongoService.isValidObjectId(id)) {
    throw new BadRequestError('Invalid task ID format');
  }
  
  // Get the task
  const task = await mongoService.getTaskById(id);
  if (!task) {
    throw new NotFoundError('Task not found');
  }
  
  // Run AI categorization
  const analysis = await claudeService.categorizeTask(task);
  
  // Build updates from AI analysis
  const updates = {
    aiProcessed: true,
    aiAnalysis: analysis,
    status: 'categorized'
  };
  
  // Apply AI suggestions if analysis succeeded
  if (analysis.success) {
    if (analysis.category) updates.category = analysis.category;
    if (analysis.suggestedLabels?.length) {
      updates.labels = [...new Set([...task.labels, ...analysis.suggestedLabels])];
    }
    if (analysis.suggestedHashtags?.length) {
      updates.hashtags = [...new Set([...task.hashtags, ...analysis.suggestedHashtags])];
    }
    if (analysis.estimatedTimeMinutes) updates.estimatedTime = analysis.estimatedTimeMinutes;
    if (analysis.estimatedCost) updates.financialCost = analysis.estimatedCost;
    if (analysis.requiredSkills) updates.requiredSkills = analysis.requiredSkills;
    if (analysis.suggestedDepartment) updates.suggestedDepartment = analysis.suggestedDepartment;
    if (analysis.priority) updates.priority = analysis.priority;
  }
  
  // Attempt completion if requested and task is simple
  let completionResult = null;
  if (attemptCompletion && analysis.canAIComplete) {
    completionResult = await claudeService.attemptTaskCompletion(task);
    
    if (completionResult.completed) {
      updates.status = 'completed';
      updates.aiAttemptResult = completionResult.result;
    } else {
      updates.aiAttemptResult = `Attempted but not completed: ${completionResult.notes}`;
    }
  }
  
  // Update task with AI results
  const updatedTask = await mongoService.updateTask(id, updates);
  
  logger.info(`Task processed by AI: ${id} -> ${updates.category}`);
  
  res.json({
    success: true,
    message: 'Task processed by AI',
    task: updatedTask,
    analysis,
    completionResult
  });
});

// -----------------------------------------------------------------------------
// Batch Process Unprocessed Tasks
// -----------------------------------------------------------------------------

/**
 * POST /api/tasks/process-batch
 * Processes multiple unprocessed tasks with AI.
 * 
 * Request body:
 * - limit: Maximum tasks to process (default: 10, max: 50)
 * - attemptCompletion: Try to complete simple tasks (default: false)
 */
const processBatch = asyncHandler(async (req, res) => {
  const { limit = 10, attemptCompletion = false } = req.body;
  
  const maxLimit = Math.min(50, Math.max(1, parseInt(limit) || 10));
  
  // Get unprocessed tasks
  const tasks = await mongoService.getUnprocessedTasks(maxLimit);
  
  if (tasks.length === 0) {
    return res.json({
      success: true,
      message: 'No unprocessed tasks found',
      processed: 0,
      results: []
    });
  }
  
  // Process each task
  const results = [];
  
  for (const task of tasks) {
    try {
      const analysis = await claudeService.categorizeTask(task);
      
      const updates = {
        aiProcessed: true,
        aiAnalysis: analysis,
        status: 'categorized'
      };
      
      if (analysis.success) {
        if (analysis.category) updates.category = analysis.category;
        if (analysis.suggestedLabels?.length) {
          updates.labels = [...new Set([...task.labels, ...analysis.suggestedLabels])];
        }
        if (analysis.suggestedHashtags?.length) {
          updates.hashtags = [...new Set([...task.hashtags, ...analysis.suggestedHashtags])];
        }
        if (analysis.estimatedTimeMinutes) updates.estimatedTime = analysis.estimatedTimeMinutes;
        if (analysis.requiredSkills) updates.requiredSkills = analysis.requiredSkills;
        if (analysis.priority) updates.priority = analysis.priority;
      }
      
      // Attempt completion for simple tasks
      if (attemptCompletion && analysis.canAIComplete) {
        const completion = await claudeService.attemptTaskCompletion(task);
        if (completion.completed) {
          updates.status = 'completed';
          updates.aiAttemptResult = completion.result;
        }
      }
      
      await mongoService.updateTask(task._id.toString(), updates);
      
      results.push({
        taskId: task._id.toString(),
        title: task.title,
        success: true,
        category: updates.category,
        status: updates.status
      });
      
    } catch (error) {
      results.push({
        taskId: task._id.toString(),
        title: task.title,
        success: false,
        error: error.message
      });
    }
  }
  
  const successCount = results.filter(r => r.success).length;
  
  logger.info(`Batch processed: ${successCount}/${tasks.length} tasks`);
  
  res.json({
    success: true,
    message: `Processed ${successCount} of ${tasks.length} tasks`,
    processed: tasks.length,
    successful: successCount,
    results
  });
});

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  createTask,
  getTask,
  listTasks,
  updateTask,
  deleteTask,
  processTask,
  processBatch
};

