// =============================================================================
// Delegation Service
// =============================================================================
// Handles intelligent task delegation by matching tasks to team members
// based on skills, availability, and workload. Integrates with Claude AI
// for smart recommendations.
// =============================================================================

const mongoService = require('./mongoService');
const claudeService = require('./claudeService');
const calendarService = require('./calendarService');
const logger = require('../utils/logger');

// -----------------------------------------------------------------------------
// Main Delegation Functions
// -----------------------------------------------------------------------------

/**
 * Automatically delegates a task to the best available team member.
 * Uses AI recommendations when available, falls back to rule-based matching.
 * 
 * @param {string} taskId - Task ID to delegate
 * @param {Object} options - Delegation options
 * @param {boolean} options.useAI - Whether to use AI for recommendation (default: true)
 * @param {boolean} options.autoAssign - Whether to auto-assign or just recommend (default: false)
 * @returns {Promise<Object>} - Delegation result
 */
async function delegateTask(taskId, options = {}) {
  const { useAI = true, autoAssign = false } = options;
  
  try {
    // Get the task
    const task = await mongoService.getTaskById(taskId);
    if (!task) {
      return {
        success: false,
        error: 'Task not found'
      };
    }
    
    // Check if already assigned
    if (task.assignedTo && !options.forceReassign) {
      return {
        success: false,
        error: 'Task already assigned',
        currentAssignee: task.assignedTo
      };
    }
    
    // Get available team members
    const teamMembers = await mongoService.listTeamMembers({ active: true });
    if (teamMembers.length === 0) {
      return {
        success: false,
        error: 'No active team members available'
      };
    }
    
    // Get time blocks for availability checking
    const now = new Date();
    const lookAheadDate = task.dueDate || new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    
    // Collect availability for each member
    const memberAvailability = await Promise.all(
      teamMembers.map(async (member) => {
        let availableBlocks = [];
        
        // Try to get calendar availability if member has calendar
        if (member.calendarId) {
          try {
            const slots = await calendarService.findAvailableSlots(
              member.calendarId,
              now,
              lookAheadDate,
              task.estimatedTime || 60,
              member.workingHours
            );
            availableBlocks = slots;
          } catch (error) {
            logger.warn(`Could not get calendar for ${member.name}:`, error.message);
          }
        }
        
        // Also check MongoDB time blocks
        const dbBlocks = await mongoService.getAvailableBlocks(
          member._id.toString(),
          now,
          lookAheadDate
        );
        
        return {
          member,
          availableBlocks: [...availableBlocks, ...dbBlocks]
        };
      })
    );
    
    // Filter to members with availability
    const availableMembers = memberAvailability.filter(
      ma => ma.availableBlocks.length > 0 || ma.member.type === 'ai'
    );
    
    let recommendation;
    
    // Get AI recommendation if enabled
    if (useAI) {
      recommendation = await claudeService.recommendDelegation(
        task,
        availableMembers.map(ma => ma.member),
        memberAvailability.flatMap(ma => ma.availableBlocks)
      );
    }
    
    // Fall back to rule-based matching if AI fails or not used
    if (!recommendation?.success || !recommendation?.recommendedMemberId) {
      recommendation = ruleBasedMatching(task, availableMembers);
    }
    
    // If no match found
    if (!recommendation.recommendedMemberId) {
      return {
        success: false,
        error: 'No suitable team member found',
        recommendation
      };
    }
    
    // Auto-assign if requested
    if (autoAssign) {
      const assignResult = await assignTask(
        taskId,
        recommendation.recommendedMemberId,
        recommendation
      );
      
      return {
        success: assignResult.success,
        assigned: true,
        recommendation,
        assignment: assignResult
      };
    }
    
    // Return recommendation without assignment
    return {
      success: true,
      assigned: false,
      recommendation
    };
    
  } catch (error) {
    logger.error('Delegation failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Assigns a task to a specific team member.
 * Updates task status and creates time block if needed.
 * 
 * @param {string} taskId - Task ID
 * @param {string} memberId - Team member ID
 * @param {Object} context - Assignment context (recommendation, etc.)
 * @returns {Promise<Object>} - Assignment result
 */
async function assignTask(taskId, memberId, context = {}) {
  try {
    // Verify task exists
    const task = await mongoService.getTaskById(taskId);
    if (!task) {
      return { success: false, error: 'Task not found' };
    }
    
    // Verify team member exists and is active
    const member = await mongoService.getTeamMemberById(memberId);
    if (!member) {
      return { success: false, error: 'Team member not found' };
    }
    if (!member.active) {
      return { success: false, error: 'Team member is not active' };
    }
    
    // Update the task
    const updatedTask = await mongoService.updateTask(taskId, {
      assignedTo: memberId,
      status: 'assigned',
      aiAnalysis: {
        ...(task.aiAnalysis || {}),
        delegationReasoning: context.reasoning,
        delegationConfidence: context.confidence,
        delegatedAt: new Date()
      }
    });
    
    // Try to create calendar event if member has calendar
    if (member.calendarId && task.estimatedTime) {
      try {
        // Find an available slot
        const now = new Date();
        const slots = await calendarService.findAvailableSlots(
          member.calendarId,
          now,
          task.dueDate || new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
          task.estimatedTime,
          member.workingHours
        );
        
        if (slots.length > 0) {
          // Create calendar event in first available slot
          await calendarService.createEvent({
            calendarId: member.calendarId,
            title: `Task: ${task.title}`,
            description: task.description || '',
            startTime: slots[0].startTime,
            endTime: slots[0].endTime,
            taskId: taskId
          });
          
          logger.info(`Calendar event created for task ${taskId}`);
        }
      } catch (calError) {
        logger.warn('Could not create calendar event:', calError.message);
        // Continue - calendar event is optional
      }
    }
    
    logger.info(`Task ${taskId} assigned to ${member.name}`);
    
    return {
      success: true,
      task: updatedTask,
      member: {
        id: member._id,
        name: member.name,
        type: member.type
      }
    };
    
  } catch (error) {
    logger.error('Task assignment failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Unassigns a task from its current assignee.
 * 
 * @param {string} taskId - Task ID to unassign
 * @param {string} reason - Reason for unassignment
 * @returns {Promise<Object>} - Unassignment result
 */
async function unassignTask(taskId, reason = '') {
  try {
    const task = await mongoService.getTaskById(taskId);
    if (!task) {
      return { success: false, error: 'Task not found' };
    }
    
    if (!task.assignedTo) {
      return { success: false, error: 'Task is not assigned' };
    }
    
    // Update task
    const updatedTask = await mongoService.updateTask(taskId, {
      assignedTo: null,
      status: task.category ? 'categorized' : 'uncategorized',
      aiAnalysis: {
        ...(task.aiAnalysis || {}),
        unassignedAt: new Date(),
        unassignReason: reason
      }
    });
    
    logger.info(`Task ${taskId} unassigned. Reason: ${reason}`);
    
    return {
      success: true,
      task: updatedTask
    };
    
  } catch (error) {
    logger.error('Task unassignment failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

// -----------------------------------------------------------------------------
// Rule-Based Matching (Fallback)
// -----------------------------------------------------------------------------

/**
 * Rule-based task-to-member matching when AI is unavailable.
 * Scores each member based on skill match and availability.
 * 
 * @param {Object} task - Task to match
 * @param {Array} memberAvailability - Array of {member, availableBlocks}
 * @returns {Object} - Matching recommendation
 */
function ruleBasedMatching(task, memberAvailability) {
  const scores = memberAvailability.map(({ member, availableBlocks }) => {
    let score = 0;
    const factors = [];
    
    // Skill matching (40% weight)
    const requiredSkills = task.requiredSkills || [];
    const memberSkills = member.skills || [];
    
    if (requiredSkills.length > 0) {
      const matchingSkills = requiredSkills.filter(s => 
        memberSkills.some(ms => ms.toLowerCase() === s.toLowerCase())
      );
      const skillScore = (matchingSkills.length / requiredSkills.length) * 40;
      score += skillScore;
      
      if (matchingSkills.length > 0) {
        factors.push(`Skill match: ${matchingSkills.join(', ')}`);
      }
    } else {
      // No specific skills required, give partial credit
      score += 20;
    }
    
    // Department matching (20% weight)
    if (task.suggestedDepartment && member.department) {
      if (member.department.toLowerCase() === task.suggestedDepartment.toLowerCase()) {
        score += 20;
        factors.push('Department match');
      }
    }
    
    // Availability scoring (30% weight)
    const availableMinutes = calculateTotalMinutes(availableBlocks);
    const requiredMinutes = task.estimatedTime || 60;
    
    if (availableMinutes >= requiredMinutes) {
      score += 30;
      factors.push('Sufficient availability');
    } else if (availableMinutes > 0) {
      const availScore = (availableMinutes / requiredMinutes) * 30;
      score += availScore;
      factors.push('Partial availability');
    }
    
    // AI members get bonus for simple/automated tasks (10% weight)
    if (member.type === 'ai' && (task.category === 'simple' || task.category === 'automated')) {
      score += 10;
      factors.push('AI suited for task type');
    }
    
    // Human members get bonus for complex tasks
    if (member.type === 'human' && task.category === 'complex') {
      score += 10;
      factors.push('Human expertise for complex task');
    }
    
    return {
      memberId: member._id.toString(),
      memberName: member.name,
      score,
      factors
    };
  });
  
  // Sort by score descending
  scores.sort((a, b) => b.score - a.score);
  
  // Get top recommendation
  const top = scores[0];
  
  if (!top || top.score < 20) {
    return {
      success: false,
      recommendedMemberId: null,
      confidence: 0,
      reasoning: 'No suitable match found',
      scores
    };
  }
  
  return {
    success: true,
    recommendedMemberId: top.memberId,
    confidence: Math.min(Math.round(top.score), 100),
    reasoning: top.factors.join('. '),
    alternativeMembers: scores.slice(1, 4).map(s => s.memberId),
    potentialIssues: top.score < 50 ? ['Low confidence match'] : [],
    scores
  };
}

/**
 * Calculates total available minutes from time blocks.
 * 
 * @param {Array} blocks - Array of time blocks
 * @returns {number} - Total available minutes
 */
function calculateTotalMinutes(blocks) {
  return blocks.reduce((total, block) => {
    const start = new Date(block.startTime);
    const end = new Date(block.endTime);
    return total + (end - start) / (1000 * 60);
  }, 0);
}

// -----------------------------------------------------------------------------
// Bulk Operations
// -----------------------------------------------------------------------------

/**
 * Delegates multiple unassigned tasks.
 * 
 * @param {Object} options - Bulk delegation options
 * @param {number} options.limit - Maximum tasks to process
 * @param {boolean} options.autoAssign - Whether to auto-assign
 * @returns {Promise<Object>} - Bulk delegation results
 */
async function bulkDelegateUnassigned(options = {}) {
  const { limit = 10, autoAssign = false } = options;
  
  try {
    // Get unassigned categorized tasks
    const result = await mongoService.listTasks({
      filter: {
        assignedTo: null,
        status: 'categorized',
        aiProcessed: true
      },
      limit
    });
    
    const results = {
      processed: 0,
      assigned: 0,
      failed: 0,
      details: []
    };
    
    for (const task of result.tasks) {
      const delegationResult = await delegateTask(task._id.toString(), {
        useAI: true,
        autoAssign
      });
      
      results.processed++;
      
      if (delegationResult.success && delegationResult.assigned) {
        results.assigned++;
      } else if (!delegationResult.success) {
        results.failed++;
      }
      
      results.details.push({
        taskId: task._id.toString(),
        taskTitle: task.title,
        ...delegationResult
      });
    }
    
    logger.info(`Bulk delegation: ${results.assigned}/${results.processed} assigned`);
    
    return results;
    
  } catch (error) {
    logger.error('Bulk delegation failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

// -----------------------------------------------------------------------------
// Workload Analysis
// -----------------------------------------------------------------------------

/**
 * Analyzes current workload across team members.
 * 
 * @returns {Promise<Object>} - Workload analysis
 */
async function analyzeWorkload() {
  try {
    const members = await mongoService.listTeamMembers({ active: true });
    
    const workloadPromises = members.map(async (member) => {
      // Count assigned tasks
      const tasksResult = await mongoService.listTasks({
        filter: {
          assignedTo: member._id,
          status: { $in: ['assigned', 'in_progress'] }
        }
      });
      
      // Calculate total estimated time
      const totalMinutes = tasksResult.tasks.reduce(
        (sum, t) => sum + (t.estimatedTime || 0),
        0
      );
      
      return {
        memberId: member._id.toString(),
        memberName: member.name,
        memberType: member.type,
        assignedTasks: tasksResult.total,
        estimatedWorkloadMinutes: totalMinutes,
        maxTasks: member.maxTasksPerDay || 10,
        utilizationPercent: member.maxTasksPerDay 
          ? Math.round((tasksResult.total / member.maxTasksPerDay) * 100)
          : null
      };
    });
    
    const workloads = await Promise.all(workloadPromises);
    
    // Calculate team-wide metrics
    const totalTasks = workloads.reduce((sum, w) => sum + w.assignedTasks, 0);
    const avgUtilization = workloads
      .filter(w => w.utilizationPercent !== null)
      .reduce((sum, w, _, arr) => sum + w.utilizationPercent / arr.length, 0);
    
    return {
      success: true,
      teamMembers: workloads,
      summary: {
        totalActiveMembers: members.length,
        totalAssignedTasks: totalTasks,
        averageUtilization: Math.round(avgUtilization),
        overloadedMembers: workloads.filter(w => (w.utilizationPercent || 0) > 100).length
      }
    };
    
  } catch (error) {
    logger.error('Workload analysis failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  delegateTask,
  assignTask,
  unassignTask,
  bulkDelegateUnassigned,
  analyzeWorkload,
  ruleBasedMatching
};

