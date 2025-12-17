// =============================================================================
// Webhooks Routes
// =============================================================================
// Defines webhook endpoints for external integrations (n8n, etc.).
// Uses optional authentication for flexibility.
// =============================================================================

const express = require('express');
const router = express.Router();
const mongoService = require('../services/mongoService');
const claudeService = require('../services/claudeService');
const delegationService = require('../services/delegationService');
const logger = require('../utils/logger');
const { asyncHandler, BadRequestError } = require('../middleware/errorHandler');

// -----------------------------------------------------------------------------
// Task Created Webhook
// -----------------------------------------------------------------------------

/**
 * POST /api/webhooks/task-created
 * Webhook triggered when a new task is created.
 * Automatically triggers AI processing.
 * 
 * Body: { taskId } or full task object
 */
router.post('/task-created', asyncHandler(async (req, res) => {
  const { taskId, task: taskData } = req.body;
  
  let task;
  
  // Get or create task
  if (taskId) {
    task = await mongoService.getTaskById(taskId);
    if (!task) {
      throw new BadRequestError('Task not found');
    }
  } else if (taskData && taskData.title) {
    // Create new task from webhook data
    task = await mongoService.createTask(taskData);
    logger.info(`Task created via webhook: ${task._id}`);
  } else {
    throw new BadRequestError('Either taskId or task object required');
  }
  
  // Process with AI if not already processed
  let analysis = null;
  if (!task.aiProcessed) {
    analysis = await claudeService.categorizeTask(task);
    
    // Update task with AI results
    const updates = {
      aiProcessed: true,
      aiAnalysis: analysis,
      status: 'categorized'
    };
    
    if (analysis.success) {
      if (analysis.category) updates.category = analysis.category;
      if (analysis.suggestedLabels?.length) {
        updates.labels = [...new Set([...(task.labels || []), ...analysis.suggestedLabels])];
      }
      if (analysis.estimatedTimeMinutes) updates.estimatedTime = analysis.estimatedTimeMinutes;
      if (analysis.requiredSkills) updates.requiredSkills = analysis.requiredSkills;
      if (analysis.priority) updates.priority = analysis.priority;
    }
    
    task = await mongoService.updateTask(task._id.toString(), updates);
  }
  
  // Log workflow
  await mongoService.logWorkflow({
    workflowName: 'task-created-webhook',
    status: 'completed',
    triggeredBy: 'webhook',
    inputData: { taskId: task._id },
    outputData: { aiProcessed: !!analysis, category: task.category }
  });
  
  res.json({
    success: true,
    message: 'Task webhook processed',
    taskId: task._id,
    aiProcessed: !!analysis,
    task
  });
}));

// -----------------------------------------------------------------------------
// n8n Integration Webhook
// -----------------------------------------------------------------------------

/**
 * POST /api/webhooks/n8n
 * Generic webhook endpoint for n8n workflows.
 * Supports multiple actions via the "action" parameter.
 * 
 * Body: { action, data }
 * 
 * Actions:
 * - "process_task": Process a task with AI
 * - "delegate_task": Delegate a task
 * - "generate_report": Generate risk report
 * - "sync_calendar": Sync calendar for a member
 * - "bulk_process": Process multiple tasks
 * - "bulk_delegate": Delegate multiple tasks
 */
router.post('/n8n', asyncHandler(async (req, res) => {
  const { action, data } = req.body;
  
  if (!action) {
    throw new BadRequestError('Action is required');
  }
  
  // Log workflow start
  const log = await mongoService.logWorkflow({
    workflowName: `n8n-${action}`,
    status: 'started',
    triggeredBy: 'n8n',
    inputData: { action, data }
  });
  
  let result;
  
  try {
    switch (action) {
      // Process a single task with AI
      case 'process_task': {
        const { taskId } = data || {};
        if (!taskId) {
          throw new BadRequestError('taskId required for process_task');
        }
        
        const task = await mongoService.getTaskById(taskId);
        if (!task) {
          throw new BadRequestError('Task not found');
        }
        
        const analysis = await claudeService.categorizeTask(task);
        
        const updates = {
          aiProcessed: true,
          aiAnalysis: analysis,
          status: 'categorized'
        };
        
        if (analysis.success && analysis.category) {
          updates.category = analysis.category;
        }
        
        await mongoService.updateTask(taskId, updates);
        
        result = { taskId, analysis };
        break;
      }
      
      // Delegate a task
      case 'delegate_task': {
        const { taskId, autoAssign = false } = data || {};
        if (!taskId) {
          throw new BadRequestError('taskId required for delegate_task');
        }
        
        result = await delegationService.delegateTask(taskId, {
          useAI: true,
          autoAssign
        });
        break;
      }
      
      // Generate risk report
      case 'generate_report': {
        const { daysAhead = 3 } = data || {};
        
        const atRiskTasks = await mongoService.getAtRiskTasks(daysAhead);
        const allTasks = (await mongoService.listTasks({ limit: 100 })).tasks;
        const teamMembers = await mongoService.listTeamMembers({ active: true });
        
        const analysis = await claudeService.analyzeRisks(allTasks, teamMembers, []);
        
        const report = await mongoService.createRiskReport({
          reportDate: new Date(),
          atRiskTasks: atRiskTasks.map(t => t._id),
          summary: analysis.summary,
          taskDetails: analysis.riskDetails,
          suggestedActions: analysis.suggestedActions,
          metrics: {
            overallRiskScore: analysis.overallRiskScore,
            atRiskCount: atRiskTasks.length
          }
        });
        
        result = { reportId: report._id, analysis };
        break;
      }
      
      // Sync calendar for a member
      case 'sync_calendar': {
        const { memberId, startDate, endDate } = data || {};
        if (!memberId) {
          throw new BadRequestError('memberId required for sync_calendar');
        }
        
        // This would use calendarService - simplified here
        result = { memberId, message: 'Calendar sync initiated' };
        break;
      }
      
      // Bulk process multiple tasks
      case 'bulk_process': {
        const { limit = 10 } = data || {};
        
        const unprocessed = await mongoService.getUnprocessedTasks(limit);
        const results = [];
        
        for (const task of unprocessed) {
          const analysis = await claudeService.categorizeTask(task);
          await mongoService.updateTask(task._id.toString(), {
            aiProcessed: true,
            aiAnalysis: analysis,
            status: 'categorized',
            category: analysis.category || 'complex'
          });
          
          results.push({ taskId: task._id, success: analysis.success });
        }
        
        result = {
          processed: unprocessed.length,
          results
        };
        break;
      }
      
      // Bulk delegate tasks
      case 'bulk_delegate': {
        const { limit = 10, autoAssign = false } = data || {};
        
        result = await delegationService.bulkDelegateUnassigned({
          limit,
          autoAssign
        });
        break;
      }
      
      default:
        throw new BadRequestError(`Unknown action: ${action}`);
    }
    
    // Update workflow log
    await mongoService.updateWorkflowLog(log._id.toString(), {
      status: 'completed',
      outputData: result,
      completedAt: new Date(),
      durationMs: Date.now() - new Date(log.startedAt).getTime()
    });
    
    res.json({
      success: true,
      action,
      result
    });
    
  } catch (error) {
    // Update workflow log with error
    await mongoService.updateWorkflowLog(log._id.toString(), {
      status: 'failed',
      errorMessage: error.message,
      completedAt: new Date()
    });
    
    throw error;
  }
}));

// -----------------------------------------------------------------------------
// Scheduled Trigger Webhook
// -----------------------------------------------------------------------------

/**
 * POST /api/webhooks/scheduled
 * Endpoint for scheduled n8n triggers.
 * 
 * Body: { trigger, schedule }
 * 
 * Triggers:
 * - "daily_report": Generate daily risk report
 * - "process_queue": Process unprocessed tasks
 * - "delegate_queue": Delegate unassigned tasks
 */
router.post('/scheduled', asyncHandler(async (req, res) => {
  const { trigger, schedule } = req.body;
  
  if (!trigger) {
    throw new BadRequestError('Trigger is required');
  }
  
  logger.info(`Scheduled trigger received: ${trigger}`);
  
  let result;
  
  switch (trigger) {
    case 'daily_report': {
      // Generate daily risk report
      const atRiskTasks = await mongoService.getAtRiskTasks(3);
      const allTasks = (await mongoService.listTasks({ limit: 100 })).tasks;
      const teamMembers = await mongoService.listTeamMembers({ active: true });
      
      const analysis = await claudeService.analyzeRisks(allTasks, teamMembers, []);
      
      const report = await mongoService.createRiskReport({
        reportDate: new Date(),
        atRiskTasks: atRiskTasks.map(t => t._id),
        summary: analysis.summary,
        taskDetails: analysis.riskDetails,
        suggestedActions: analysis.suggestedActions,
        metrics: {
          overallRiskScore: analysis.overallRiskScore,
          atRiskCount: atRiskTasks.length
        }
      });
      
      // Flag at-risk tasks
      for (const task of atRiskTasks) {
        await mongoService.updateTask(task._id.toString(), {
          riskFlag: true,
          status: 'at_risk'
        });
      }
      
      result = {
        reportId: report._id,
        atRiskCount: atRiskTasks.length,
        riskScore: analysis.overallRiskScore
      };
      break;
    }
    
    case 'process_queue': {
      // Process up to 20 unprocessed tasks
      const unprocessed = await mongoService.getUnprocessedTasks(20);
      let processed = 0;
      
      for (const task of unprocessed) {
        try {
          const analysis = await claudeService.categorizeTask(task);
          await mongoService.updateTask(task._id.toString(), {
            aiProcessed: true,
            aiAnalysis: analysis,
            status: 'categorized',
            category: analysis.category || 'complex'
          });
          processed++;
        } catch (e) {
          logger.warn(`Failed to process task ${task._id}:`, e.message);
        }
      }
      
      result = {
        queued: unprocessed.length,
        processed
      };
      break;
    }
    
    case 'delegate_queue': {
      // Delegate unassigned tasks
      result = await delegationService.bulkDelegateUnassigned({
        limit: 10,
        autoAssign: true
      });
      break;
    }
    
    default:
      throw new BadRequestError(`Unknown trigger: ${trigger}`);
  }
  
  // Log the scheduled execution
  await mongoService.logWorkflow({
    workflowName: `scheduled-${trigger}`,
    status: 'completed',
    triggeredBy: schedule || 'manual',
    outputData: result,
    startedAt: new Date(),
    completedAt: new Date()
  });
  
  res.json({
    success: true,
    trigger,
    result
  });
}));

// -----------------------------------------------------------------------------
// Health Check Webhook
// -----------------------------------------------------------------------------

/**
 * GET /api/webhooks/health
 * Health check for webhook endpoint.
 */
router.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Webhook endpoint healthy',
    timestamp: new Date().toISOString()
  });
});

module.exports = router;

