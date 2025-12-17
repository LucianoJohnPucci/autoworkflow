// =============================================================================
// Schedule Controller
// =============================================================================
// Handles scheduling operations including time block management,
// availability queries, and task assignment to time slots.
// =============================================================================

const mongoService = require('../services/mongoService');
const calendarService = require('../services/calendarService');
const delegationService = require('../services/delegationService');
const logger = require('../utils/logger');
const { asyncHandler, NotFoundError, BadRequestError } = require('../middleware/errorHandler');

// -----------------------------------------------------------------------------
// Get Team Availability
// -----------------------------------------------------------------------------

/**
 * GET /api/schedule/availability
 * Gets availability for all or specific team members.
 * 
 * Query parameters:
 * - memberId: Specific member ID (optional)
 * - startDate: Range start (ISO date, default: now)
 * - endDate: Range end (ISO date, default: 7 days from now)
 * - duration: Required slot duration in minutes (optional)
 */
const getAvailability = asyncHandler(async (req, res) => {
  const { memberId, startDate, endDate, duration } = req.query;
  
  // Parse dates
  const start = startDate ? new Date(startDate) : new Date();
  const end = endDate ? new Date(endDate) : new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  
  // Validate dates
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new BadRequestError('Invalid date format');
  }
  
  if (end <= start) {
    throw new BadRequestError('End date must be after start date');
  }
  
  // Get members to check
  let members;
  if (memberId) {
    if (!mongoService.isValidObjectId(memberId)) {
      throw new BadRequestError('Invalid member ID format');
    }
    const member = await mongoService.getTeamMemberById(memberId);
    if (!member) {
      throw new NotFoundError('Team member not found');
    }
    members = [member];
  } else {
    members = await mongoService.listTeamMembers({ active: true });
  }
  
  // Get availability for each member
  const slotDuration = duration ? parseInt(duration) : null;
  
  const availabilityResults = await Promise.all(
    members.map(async (member) => {
      const result = {
        memberId: member._id.toString(),
        memberName: member.name,
        memberType: member.type,
        calendarConnected: !!member.calendarId,
        availability: []
      };
      
      // Try to get calendar slots if calendar is connected
      if (member.calendarId) {
        try {
          const slots = await calendarService.findAvailableSlots(
            member.calendarId,
            start,
            end,
            slotDuration || 60,
            member.workingHours
          );
          result.availability = slots;
          result.source = 'calendar';
        } catch (error) {
          logger.warn(`Could not get calendar availability for ${member.name}:`, error.message);
          result.calendarError = error.message;
        }
      }
      
      // Also get MongoDB time blocks
      const dbBlocks = await mongoService.getAvailableBlocks(
        member._id.toString(),
        start,
        end
      );
      
      if (dbBlocks.length > 0) {
        result.dbTimeBlocks = dbBlocks;
        // Merge if no calendar slots
        if (result.availability.length === 0) {
          result.availability = dbBlocks.map(b => ({
            startTime: b.startTime,
            endTime: b.endTime,
            source: 'database'
          }));
          result.source = 'database';
        }
      }
      
      return result;
    })
  );
  
  // Calculate summary
  const totalSlots = availabilityResults.reduce(
    (sum, r) => sum + r.availability.length, 0
  );
  
  res.json({
    success: true,
    dateRange: {
      start: start.toISOString(),
      end: end.toISOString()
    },
    slotDuration: slotDuration || 'varies',
    totalMembers: members.length,
    totalAvailableSlots: totalSlots,
    members: availabilityResults
  });
});

// -----------------------------------------------------------------------------
// Create Time Block
// -----------------------------------------------------------------------------

/**
 * POST /api/schedule/time-blocks
 * Creates a time block for a team member.
 * 
 * Request body:
 * - teamMemberId (required): Team member ID
 * - startTime (required): Block start time (ISO date)
 * - endTime (required): Block end time (ISO date)
 * - available: Whether block is available (default: true)
 * - source: How block was created (default: "manual")
 */
const createTimeBlock = asyncHandler(async (req, res) => {
  const { teamMemberId, startTime, endTime, available = true, source = 'manual' } = req.body;
  
  // Validate required fields
  if (!teamMemberId) {
    throw new BadRequestError('teamMemberId is required');
  }
  if (!startTime || !endTime) {
    throw new BadRequestError('startTime and endTime are required');
  }
  
  // Validate member exists
  if (!mongoService.isValidObjectId(teamMemberId)) {
    throw new BadRequestError('Invalid teamMemberId format');
  }
  
  const member = await mongoService.getTeamMemberById(teamMemberId);
  if (!member) {
    throw new NotFoundError('Team member not found');
  }
  
  // Parse and validate times
  const start = new Date(startTime);
  const end = new Date(endTime);
  
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new BadRequestError('Invalid date format');
  }
  
  if (end <= start) {
    throw new BadRequestError('End time must be after start time');
  }
  
  // Create the time block
  const block = await mongoService.createTimeBlock({
    teamMemberId,
    startTime: start,
    endTime: end,
    available,
    source
  });
  
  logger.info(`Time block created for ${member.name}: ${start.toISOString()} - ${end.toISOString()}`);
  
  res.status(201).json({
    success: true,
    message: 'Time block created successfully',
    timeBlock: block
  });
});

// -----------------------------------------------------------------------------
// Get Time Blocks for Member
// -----------------------------------------------------------------------------

/**
 * GET /api/schedule/time-blocks/:memberId
 * Gets time blocks for a specific team member.
 * 
 * Query parameters:
 * - startDate: Range start (ISO date, default: now)
 * - endDate: Range end (ISO date, default: 30 days from now)
 * - availableOnly: Only return available blocks (default: false)
 */
const getTimeBlocks = asyncHandler(async (req, res) => {
  const { memberId } = req.params;
  const { startDate, endDate, availableOnly = 'false' } = req.query;
  
  // Validate member ID
  if (!mongoService.isValidObjectId(memberId)) {
    throw new BadRequestError('Invalid member ID format');
  }
  
  const member = await mongoService.getTeamMemberById(memberId);
  if (!member) {
    throw new NotFoundError('Team member not found');
  }
  
  // Parse dates
  const start = startDate ? new Date(startDate) : new Date();
  const end = endDate ? new Date(endDate) : new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);
  
  // Get blocks from database
  let blocks;
  if (availableOnly === 'true') {
    blocks = await mongoService.getAvailableBlocks(memberId, start, end);
  } else {
    // Get all blocks (would need to add a method for this)
    blocks = await mongoService.getAvailableBlocks(memberId, start, end);
  }
  
  res.json({
    success: true,
    member: {
      id: member._id,
      name: member.name
    },
    dateRange: {
      start: start.toISOString(),
      end: end.toISOString()
    },
    total: blocks.length,
    timeBlocks: blocks
  });
});

// -----------------------------------------------------------------------------
// Assign Task to Time Block
// -----------------------------------------------------------------------------

/**
 * POST /api/schedule/assign
 * Assigns a task to a team member, optionally to a specific time block.
 * 
 * Request body:
 * - taskId (required): Task ID to assign
 * - memberId (required): Team member ID
 * - timeBlockId: Specific time block ID (optional)
 * - createCalendarEvent: Whether to create calendar event (default: true)
 */
const assignTaskToSchedule = asyncHandler(async (req, res) => {
  const { 
    taskId, 
    memberId, 
    timeBlockId, 
    createCalendarEvent = true 
  } = req.body;
  
  // Validate required fields
  if (!taskId || !memberId) {
    throw new BadRequestError('taskId and memberId are required');
  }
  
  // Validate IDs
  if (!mongoService.isValidObjectId(taskId)) {
    throw new BadRequestError('Invalid taskId format');
  }
  if (!mongoService.isValidObjectId(memberId)) {
    throw new BadRequestError('Invalid memberId format');
  }
  
  // Use delegation service to assign
  const result = await delegationService.assignTask(taskId, memberId, {
    timeBlockId,
    createCalendarEvent,
    source: 'manual_schedule'
  });
  
  if (!result.success) {
    throw new BadRequestError(result.error || 'Assignment failed');
  }
  
  // If time block specified, update it
  if (timeBlockId && mongoService.isValidObjectId(timeBlockId)) {
    await mongoService.assignTaskToBlock(timeBlockId, taskId);
  }
  
  res.json({
    success: true,
    message: 'Task assigned successfully',
    ...result
  });
});

// -----------------------------------------------------------------------------
// Delegate Task (AI-Powered)
// -----------------------------------------------------------------------------

/**
 * POST /api/schedule/delegate
 * Uses AI to find the best team member for a task.
 * 
 * Request body:
 * - taskId (required): Task ID to delegate
 * - autoAssign: Whether to auto-assign (default: false)
 * - useAI: Whether to use AI for recommendation (default: true)
 */
const delegateTask = asyncHandler(async (req, res) => {
  const { taskId, autoAssign = false, useAI = true } = req.body;
  
  if (!taskId) {
    throw new BadRequestError('taskId is required');
  }
  
  if (!mongoService.isValidObjectId(taskId)) {
    throw new BadRequestError('Invalid taskId format');
  }
  
  const result = await delegationService.delegateTask(taskId, {
    useAI,
    autoAssign
  });
  
  if (!result.success) {
    // Return the error but with 200 status (it's a valid response)
    return res.json({
      success: false,
      error: result.error,
      recommendation: result.recommendation
    });
  }
  
  res.json({
    success: true,
    message: autoAssign ? 'Task delegated and assigned' : 'Delegation recommendation generated',
    ...result
  });
});

// -----------------------------------------------------------------------------
// Bulk Delegate Unassigned Tasks
// -----------------------------------------------------------------------------

/**
 * POST /api/schedule/delegate-batch
 * Delegates multiple unassigned tasks.
 * 
 * Request body:
 * - limit: Maximum tasks to process (default: 10)
 * - autoAssign: Whether to auto-assign (default: false)
 */
const delegateBatch = asyncHandler(async (req, res) => {
  const { limit = 10, autoAssign = false } = req.body;
  
  const result = await delegationService.bulkDelegateUnassigned({
    limit: Math.min(50, parseInt(limit) || 10),
    autoAssign
  });
  
  res.json({
    success: true,
    message: `Processed ${result.processed} tasks`,
    ...result
  });
});

// -----------------------------------------------------------------------------
// Sync Calendar
// -----------------------------------------------------------------------------

/**
 * POST /api/schedule/sync-calendar/:memberId
 * Syncs time blocks from a member's calendar.
 */
const syncCalendar = asyncHandler(async (req, res) => {
  const { memberId } = req.params;
  const { startDate, endDate } = req.body;
  
  // Validate member
  if (!mongoService.isValidObjectId(memberId)) {
    throw new BadRequestError('Invalid member ID format');
  }
  
  const member = await mongoService.getTeamMemberById(memberId);
  if (!member) {
    throw new NotFoundError('Team member not found');
  }
  
  if (!member.calendarId) {
    throw new BadRequestError('Team member has no calendar configured');
  }
  
  // Parse dates
  const start = startDate ? new Date(startDate) : new Date();
  const end = endDate ? new Date(endDate) : new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);
  
  try {
    // Get events from calendar
    const events = await calendarService.getEvents(member.calendarId, start, end);
    
    // Find available slots based on events
    const slots = await calendarService.findAvailableSlots(
      member.calendarId,
      start,
      end,
      60, // 1-hour slots
      member.workingHours
    );
    
    // Create time blocks for available slots
    let created = 0;
    for (const slot of slots) {
      try {
        await mongoService.createTimeBlock({
          teamMemberId: memberId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          available: true,
          source: 'calendar_sync'
        });
        created++;
      } catch (e) {
        // Ignore duplicates
      }
    }
    
    logger.info(`Calendar synced for ${member.name}: ${created} blocks created`);
    
    res.json({
      success: true,
      message: 'Calendar synced successfully',
      member: {
        id: member._id,
        name: member.name
      },
      eventsFound: events.length,
      availableSlotsFound: slots.length,
      timeBlocksCreated: created
    });
    
  } catch (error) {
    logger.error('Calendar sync failed:', error);
    throw new BadRequestError(`Calendar sync failed: ${error.message}`);
  }
});

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  getAvailability,
  createTimeBlock,
  getTimeBlocks,
  assignTaskToSchedule,
  delegateTask,
  delegateBatch,
  syncCalendar
};

