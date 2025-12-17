// =============================================================================
// Team Routes
// =============================================================================
// Defines all team member related API endpoints.
// All routes require API key authentication.
// =============================================================================

const express = require('express');
const router = express.Router();
const teamController = require('../controllers/teamController');

// -----------------------------------------------------------------------------
// Route Definitions
// -----------------------------------------------------------------------------

/**
 * GET /api/team
 * Lists all team members with optional filtering.
 * 
 * Query params: type, department, active, skill
 */
router.get('/', teamController.listMembers);

/**
 * POST /api/team
 * Creates a new team member.
 * 
 * Body: { name, type, email, department, skills, calendarId, workingHours, maxTasksPerDay }
 */
router.post('/', teamController.createMember);

/**
 * GET /api/team/workload
 * Gets workload analysis for all team members.
 */
router.get('/workload', teamController.getWorkload);

/**
 * GET /api/team/search/skills
 * Searches team members by skills.
 * 
 * Query params: skills (required, comma-separated), activeOnly
 */
router.get('/search/skills', teamController.searchBySkills);

/**
 * GET /api/team/:id
 * Gets a single team member by ID.
 */
router.get('/:id', teamController.getMember);

/**
 * PUT /api/team/:id
 * Updates a team member.
 * 
 * Body: Any team member fields to update
 */
router.put('/:id', teamController.updateMember);

/**
 * DELETE /api/team/:id
 * Deactivates a team member (soft delete).
 */
router.delete('/:id', teamController.deleteMember);

/**
 * GET /api/team/:id/tasks
 * Gets tasks assigned to a team member.
 * 
 * Query params: status, limit
 */
router.get('/:id/tasks', teamController.getMemberTasks);

module.exports = router;

