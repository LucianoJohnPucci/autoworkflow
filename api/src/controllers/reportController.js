// =============================================================================
// Report Controller
// =============================================================================
// Handles report generation and retrieval including daily risk reports,
// task analytics, and team performance summaries.
// =============================================================================

const mongoService = require('../services/mongoService');
const claudeService = require('../services/claudeService');
const delegationService = require('../services/delegationService');
const logger = require('../utils/logger');
const { asyncHandler, NotFoundError, BadRequestError } = require('../middleware/errorHandler');

// -----------------------------------------------------------------------------
// Get Latest Risk Report
// -----------------------------------------------------------------------------

/**
 * GET /api/reports/daily-risk
 * Gets the most recent daily risk report.
 */
const getLatestRiskReport = asyncHandler(async (req, res) => {
  const report = await mongoService.getLatestRiskReport();
  
  if (!report) {
    return res.json({
      success: true,
      message: 'No risk reports found',
      report: null
    });
  }
  
  // Optionally expand task details
  const { expand } = req.query;
  
  let expandedReport = { ...report };
  
  if (expand === 'tasks' && report.atRiskTasks?.length > 0) {
    // Get full task details for at-risk tasks
    const taskPromises = report.atRiskTasks.map(taskId => 
      mongoService.getTaskById(taskId.toString())
    );
    const tasks = await Promise.all(taskPromises);
    expandedReport.taskDetails = tasks.filter(t => t !== null);
  }
  
  res.json({
    success: true,
    report: expandedReport
  });
});

// -----------------------------------------------------------------------------
// Generate Risk Report
// -----------------------------------------------------------------------------

/**
 * POST /api/reports/daily-risk/generate
 * Generates a new daily risk report using AI analysis.
 * 
 * Request body:
 * - daysAhead: Look-ahead period in days (default: 3)
 * - saveReport: Whether to save the report (default: true)
 */
const generateRiskReport = asyncHandler(async (req, res) => {
  const { daysAhead = 3, saveReport = true } = req.body;
  
  const lookAhead = Math.max(1, Math.min(14, parseInt(daysAhead) || 3));
  
  // Get at-risk tasks
  const atRiskTasks = await mongoService.getAtRiskTasks(lookAhead);
  
  // Get all active tasks for context
  const allTasksResult = await mongoService.listTasks({
    filter: { status: { $nin: ['completed', 'cancelled'] } },
    limit: 100
  });
  
  // Get team members for capacity analysis
  const teamMembers = await mongoService.listTeamMembers({ active: true });
  
  // Run AI risk analysis
  const analysis = await claudeService.analyzeRisks(
    allTasksResult.tasks,
    teamMembers,
    [] // Time blocks would be added here
  );
  
  // Build report
  const report = {
    reportDate: new Date(),
    atRiskTasks: atRiskTasks.map(t => t._id),
    summary: analysis.summary,
    taskDetails: analysis.riskDetails,
    suggestedActions: analysis.suggestedActions,
    metrics: {
      totalActiveTasks: allTasksResult.total,
      atRiskCount: atRiskTasks.length,
      overallRiskScore: analysis.overallRiskScore,
      capacityWarning: analysis.capacityWarning,
      lookAheadDays: lookAhead
    }
  };
  
  // Save report if requested
  let savedReport = null;
  if (saveReport) {
    savedReport = await mongoService.createRiskReport(report);
    
    // Update at-risk tasks with risk flag
    for (const task of atRiskTasks) {
      const riskDetail = analysis.riskDetails?.find(
        r => r.taskId === task._id.toString()
      );
      
      await mongoService.updateTask(task._id.toString(), {
        riskFlag: true,
        riskReason: riskDetail?.riskFactors?.join('; ') || 'Approaching due date without assignment'
      });
    }
    
    logger.info(`Risk report generated: ${savedReport._id}`);
  }
  
  res.json({
    success: true,
    message: 'Risk report generated successfully',
    report: savedReport || report,
    analysis: {
      aiGenerated: analysis.success,
      overallRiskScore: analysis.overallRiskScore,
      atRiskTaskCount: atRiskTasks.length
    }
  });
});

// -----------------------------------------------------------------------------
// Get Report History
// -----------------------------------------------------------------------------

/**
 * GET /api/reports/history
 * Gets historical risk reports with pagination.
 * 
 * Query parameters:
 * - page: Page number (default: 1)
 * - limit: Items per page (default: 10)
 */
const getReportHistory = asyncHandler(async (req, res) => {
  const { page = 1, limit = 10 } = req.query;
  
  const pageNum = Math.max(1, parseInt(page) || 1);
  const limitNum = Math.min(50, Math.max(1, parseInt(limit) || 10));
  const skip = (pageNum - 1) * limitNum;
  
  const reports = await mongoService.listRiskReports({ skip, limit: limitNum });
  
  res.json({
    success: true,
    page: pageNum,
    limit: limitNum,
    total: reports.length, // Note: Would need total count for proper pagination
    reports
  });
});

// -----------------------------------------------------------------------------
// Get Task Statistics
// -----------------------------------------------------------------------------

/**
 * GET /api/reports/stats/tasks
 * Gets aggregate statistics about tasks.
 */
const getTaskStats = asyncHandler(async (req, res) => {
  // Get all tasks grouped by status
  const statusGroups = {};
  const statuses = ['uncategorized', 'categorized', 'assigned', 'in_progress', 'completed', 'at_risk', 'cancelled'];
  
  for (const status of statuses) {
    const result = await mongoService.listTasks({
      filter: { status },
      limit: 0 // We only need the count
    });
    statusGroups[status] = result.total;
  }
  
  // Get tasks by category
  const categoryGroups = {};
  const categories = ['simple', 'complex', 'automated'];
  
  for (const category of categories) {
    const result = await mongoService.listTasks({
      filter: { category },
      limit: 0
    });
    categoryGroups[category] = result.total;
  }
  
  // Get unprocessed count
  const unprocessed = await mongoService.getUnprocessedTasks(1000);
  
  // Get at-risk count
  const atRisk = await mongoService.getAtRiskTasks(7);
  
  // Calculate totals
  const totalTasks = Object.values(statusGroups).reduce((a, b) => a + b, 0);
  const completedTasks = statusGroups.completed || 0;
  const activeTasks = totalTasks - completedTasks - (statusGroups.cancelled || 0);
  
  res.json({
    success: true,
    generatedAt: new Date().toISOString(),
    summary: {
      totalTasks,
      activeTasks,
      completedTasks,
      completionRate: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
      atRiskCount: atRisk.length,
      unprocessedCount: unprocessed.length
    },
    byStatus: statusGroups,
    byCategory: categoryGroups
  });
});

// -----------------------------------------------------------------------------
// Get Team Performance Summary
// -----------------------------------------------------------------------------

/**
 * GET /api/reports/stats/team
 * Gets performance statistics for team members.
 */
const getTeamStats = asyncHandler(async (req, res) => {
  const workload = await delegationService.analyzeWorkload();
  
  if (!workload.success) {
    throw new BadRequestError(workload.error || 'Could not analyze team');
  }
  
  // Calculate additional stats
  const teamMembers = workload.teamMembers;
  
  // Tasks completed per member (would need to track this)
  // For now, return current assignments
  
  const stats = {
    totalMembers: teamMembers.length,
    humanMembers: teamMembers.filter(m => m.memberType === 'human').length,
    aiMembers: teamMembers.filter(m => m.memberType === 'ai').length,
    averageTasksPerMember: teamMembers.length > 0 
      ? Math.round(teamMembers.reduce((sum, m) => sum + m.assignedTasks, 0) / teamMembers.length * 10) / 10
      : 0,
    memberStats: teamMembers.map(m => ({
      id: m.memberId,
      name: m.memberName,
      type: m.memberType,
      currentTasks: m.assignedTasks,
      estimatedWorkloadHours: Math.round(m.estimatedWorkloadMinutes / 60 * 10) / 10,
      utilization: m.utilizationPercent
    }))
  };
  
  res.json({
    success: true,
    generatedAt: new Date().toISOString(),
    ...stats
  });
});

// -----------------------------------------------------------------------------
// Get Dashboard Summary
// -----------------------------------------------------------------------------

/**
 * GET /api/reports/dashboard
 * Gets a combined dashboard summary with key metrics.
 */
const getDashboard = asyncHandler(async (req, res) => {
  // Parallel fetch of all dashboard data
  const [
    latestRiskReport,
    atRiskTasks,
    unprocessedTasks,
    workload
  ] = await Promise.all([
    mongoService.getLatestRiskReport(),
    mongoService.getAtRiskTasks(3),
    mongoService.getUnprocessedTasks(100),
    delegationService.analyzeWorkload()
  ]);
  
  // Get task counts by status
  const [totalResult, completedResult, inProgressResult] = await Promise.all([
    mongoService.listTasks({ filter: {}, limit: 0 }),
    mongoService.listTasks({ filter: { status: 'completed' }, limit: 0 }),
    mongoService.listTasks({ filter: { status: 'in_progress' }, limit: 0 })
  ]);
  
  const dashboard = {
    overview: {
      totalTasks: totalResult.total,
      completedTasks: completedResult.total,
      inProgressTasks: inProgressResult.total,
      atRiskTasks: atRiskTasks.length,
      unprocessedTasks: unprocessedTasks.length
    },
    team: {
      totalMembers: workload.summary?.totalActiveMembers || 0,
      averageUtilization: workload.summary?.averageUtilization || 0,
      overloadedMembers: workload.summary?.overloadedMembers || 0
    },
    risk: {
      latestReportDate: latestRiskReport?.generatedAt || null,
      overallRiskScore: latestRiskReport?.metrics?.overallRiskScore || 0,
      topRisks: atRiskTasks.slice(0, 5).map(t => ({
        id: t._id,
        title: t.title,
        dueDate: t.dueDate,
        assignedTo: t.assignedTo
      }))
    },
    pendingActions: {
      needsCategorization: unprocessedTasks.length,
      needsAssignment: await getUnassignedCount(),
      atRiskReview: atRiskTasks.length
    }
  };
  
  res.json({
    success: true,
    generatedAt: new Date().toISOString(),
    dashboard
  });
});

/**
 * Helper: Gets count of categorized but unassigned tasks.
 */
async function getUnassignedCount() {
  const result = await mongoService.listTasks({
    filter: { 
      status: 'categorized',
      assignedTo: null 
    },
    limit: 0
  });
  return result.total;
}

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  getLatestRiskReport,
  generateRiskReport,
  getReportHistory,
  getTaskStats,
  getTeamStats,
  getDashboard
};

