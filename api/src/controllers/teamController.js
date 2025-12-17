// =============================================================================
// Team Controller
// =============================================================================
// Handles team member management including CRUD operations,
// skill searches, and workload queries.
// =============================================================================

const mongoService = require('../services/mongoService');
const delegationService = require('../services/delegationService');
const logger = require('../utils/logger');
const { asyncHandler, NotFoundError, BadRequestError } = require('../middleware/errorHandler');

// -----------------------------------------------------------------------------
// Create Team Member
// -----------------------------------------------------------------------------

/**
 * POST /api/team
 * Creates a new team member.
 * 
 * Request body:
 * - name (required): Member name
 * - type (required): "human" or "ai"
 * - email: Email address
 * - department: Department name
 * - skills: Array of skills
 * - calendarId: Nextcloud calendar ID
 * - workingHours: { start: "09:00", end: "17:00", timezone: "America/New_York" }
 * - maxTasksPerDay: Maximum tasks per day
 */
const createMember = asyncHandler(async (req, res) => {
  const { 
    name, 
    type, 
    email, 
    department, 
    skills, 
    calendarId, 
    workingHours,
    maxTasksPerDay 
  } = req.body;
  
  // Validate required fields
  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    throw new BadRequestError('Name is required');
  }
  
  if (!type || !['human', 'ai'].includes(type)) {
    throw new BadRequestError('Type must be "human" or "ai"');
  }
  
  // Build member data
  const memberData = {
    name: name.trim(),
    type,
    email: email?.trim() || null,
    department: department?.trim() || null,
    skills: Array.isArray(skills) ? skills.map(s => s.toLowerCase().trim()) : [],
    calendarId: calendarId || null,
    workingHours: workingHours || null,
    maxTasksPerDay: maxTasksPerDay ? parseInt(maxTasksPerDay) : null,
    active: true
  };
  
  // Validate email format if provided
  if (memberData.email && !isValidEmail(memberData.email)) {
    throw new BadRequestError('Invalid email format');
  }
  
  // Create the team member
  const member = await mongoService.createTeamMember(memberData);
  
  logger.info(`Team member created: ${member._id} (${member.name})`);
  
  res.status(201).json({
    success: true,
    message: 'Team member created successfully',
    member
  });
});

// -----------------------------------------------------------------------------
// Get Team Member by ID
// -----------------------------------------------------------------------------

/**
 * GET /api/team/:id
 * Retrieves a single team member by ID.
 */
const getMember = asyncHandler(async (req, res) => {
  const { id } = req.params;
  
  // Validate ObjectId format
  if (!mongoService.isValidObjectId(id)) {
    throw new BadRequestError('Invalid team member ID format');
  }
  
  const member = await mongoService.getTeamMemberById(id);
  
  if (!member) {
    throw new NotFoundError('Team member not found');
  }
  
  res.json({
    success: true,
    member
  });
});

// -----------------------------------------------------------------------------
// List Team Members
// -----------------------------------------------------------------------------

/**
 * GET /api/team
 * Lists team members with optional filtering.
 * 
 * Query parameters:
 * - type: Filter by type ("human" or "ai")
 * - department: Filter by department
 * - active: Filter by active status (true/false)
 * - skill: Filter by skill (can be repeated)
 */
const listMembers = asyncHandler(async (req, res) => {
  const { type, department, active, skill } = req.query;
  
  // Build filter
  const filter = {};
  
  if (type) {
    if (!['human', 'ai'].includes(type)) {
      throw new BadRequestError('Type must be "human" or "ai"');
    }
    filter.type = type;
  }
  
  if (department) {
    filter.department = department;
  }
  
  if (active !== undefined) {
    filter.active = active === 'true';
  }
  
  if (skill) {
    const skills = Array.isArray(skill) ? skill : [skill];
    filter.skills = { $in: skills.map(s => s.toLowerCase()) };
  }
  
  const members = await mongoService.listTeamMembers(filter);
  
  res.json({
    success: true,
    total: members.length,
    members
  });
});

// -----------------------------------------------------------------------------
// Update Team Member
// -----------------------------------------------------------------------------

/**
 * PUT /api/team/:id
 * Updates a team member.
 */
const updateMember = asyncHandler(async (req, res) => {
  const { id } = req.params;
  
  // Validate ObjectId format
  if (!mongoService.isValidObjectId(id)) {
    throw new BadRequestError('Invalid team member ID format');
  }
  
  // Check member exists
  const existing = await mongoService.getTeamMemberById(id);
  if (!existing) {
    throw new NotFoundError('Team member not found');
  }
  
  // Build updates
  const allowedFields = [
    'name', 'type', 'email', 'department', 'skills',
    'calendarId', 'workingHours', 'maxTasksPerDay', 'active'
  ];
  
  const updates = {};
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }
  
  // Validate type if provided
  if (updates.type && !['human', 'ai'].includes(updates.type)) {
    throw new BadRequestError('Type must be "human" or "ai"');
  }
  
  // Validate email if provided
  if (updates.email && !isValidEmail(updates.email)) {
    throw new BadRequestError('Invalid email format');
  }
  
  // Normalize skills
  if (updates.skills && Array.isArray(updates.skills)) {
    updates.skills = updates.skills.map(s => s.toLowerCase().trim());
  }
  
  // Update member
  const member = await mongoService.updateTeamMember(id, updates);
  
  logger.info(`Team member updated: ${id}`);
  
  res.json({
    success: true,
    message: 'Team member updated successfully',
    member
  });
});

// -----------------------------------------------------------------------------
// Delete (Deactivate) Team Member
// -----------------------------------------------------------------------------

/**
 * DELETE /api/team/:id
 * Deactivates a team member (soft delete).
 */
const deleteMember = asyncHandler(async (req, res) => {
  const { id } = req.params;
  
  // Validate ObjectId format
  if (!mongoService.isValidObjectId(id)) {
    throw new BadRequestError('Invalid team member ID format');
  }
  
  const deleted = await mongoService.deleteTeamMember(id);
  
  if (!deleted) {
    throw new NotFoundError('Team member not found');
  }
  
  logger.info(`Team member deactivated: ${id}`);
  
  res.json({
    success: true,
    message: 'Team member deactivated successfully'
  });
});

// -----------------------------------------------------------------------------
// Get Team Member's Tasks
// -----------------------------------------------------------------------------

/**
 * GET /api/team/:id/tasks
 * Gets tasks assigned to a team member.
 * 
 * Query parameters:
 * - status: Filter by task status
 * - limit: Maximum tasks to return (default: 50)
 */
const getMemberTasks = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, limit = 50 } = req.query;
  
  // Validate ObjectId format
  if (!mongoService.isValidObjectId(id)) {
    throw new BadRequestError('Invalid team member ID format');
  }
  
  // Check member exists
  const member = await mongoService.getTeamMemberById(id);
  if (!member) {
    throw new NotFoundError('Team member not found');
  }
  
  // Build filter
  const filter = { assignedTo: id };
  if (status) {
    filter.status = status;
  }
  
  const result = await mongoService.listTasks({
    filter,
    limit: Math.min(100, parseInt(limit) || 50)
  });
  
  res.json({
    success: true,
    member: {
      id: member._id,
      name: member.name
    },
    ...result
  });
});

// -----------------------------------------------------------------------------
// Get Team Workload
// -----------------------------------------------------------------------------

/**
 * GET /api/team/workload
 * Gets workload analysis for all team members.
 */
const getWorkload = asyncHandler(async (req, res) => {
  const analysis = await delegationService.analyzeWorkload();
  
  res.json({
    success: true,
    ...analysis
  });
});

// -----------------------------------------------------------------------------
// Search Members by Skills
// -----------------------------------------------------------------------------

/**
 * GET /api/team/search/skills
 * Searches for team members with specific skills.
 * 
 * Query parameters:
 * - skills (required): Comma-separated list of skills
 * - activeOnly: Only return active members (default: true)
 */
const searchBySkills = asyncHandler(async (req, res) => {
  const { skills, activeOnly = 'true' } = req.query;
  
  if (!skills) {
    throw new BadRequestError('Skills parameter is required');
  }
  
  const skillList = skills.split(',').map(s => s.trim().toLowerCase());
  const members = await mongoService.findMembersBySkill(skillList, activeOnly === 'true');
  
  res.json({
    success: true,
    searchedSkills: skillList,
    total: members.length,
    members
  });
});

// -----------------------------------------------------------------------------
// Utility Functions
// -----------------------------------------------------------------------------

/**
 * Validates email format.
 * 
 * @param {string} email - Email to validate
 * @returns {boolean} - True if valid
 */
function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  createMember,
  getMember,
  listMembers,
  updateMember,
  deleteMember,
  getMemberTasks,
  getWorkload,
  searchBySkills
};

