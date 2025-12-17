// =============================================================================
// MongoDB Service
// =============================================================================
// Handles all MongoDB database operations including connection management,
// CRUD operations for all collections, and query utilities.
// =============================================================================

const { MongoClient, ObjectId } = require('mongodb');
const logger = require('../utils/logger');

// -----------------------------------------------------------------------------
// Connection State
// -----------------------------------------------------------------------------
let client = null;
let db = null;

// -----------------------------------------------------------------------------
// Connection Management
// -----------------------------------------------------------------------------

/**
 * Establishes connection to MongoDB.
 * Uses connection pooling for better performance.
 * 
 * @returns {Promise<Db>} - MongoDB database instance
 */
async function connect() {
  if (db) {
    logger.debug('Using existing MongoDB connection');
    return db;
  }
  
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not set');
  }
  
  try {
    // Create client with connection pool settings
    client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 2,
      maxIdleTimeMS: 30000,
      connectTimeoutMS: 10000,
      serverSelectionTimeoutMS: 10000
    });
    
    // Connect to MongoDB
    await client.connect();
    
    // Get database reference
    db = client.db('task_manager');
    
    // Verify connection with ping
    await db.admin().ping();
    logger.info('MongoDB connection established');
    
    return db;
  } catch (error) {
    logger.error('MongoDB connection failed:', error);
    throw error;
  }
}

/**
 * Closes MongoDB connection gracefully.
 * Call this during application shutdown.
 */
async function disconnect() {
  if (client) {
    await client.close();
    client = null;
    db = null;
    logger.info('MongoDB connection closed');
  }
}

/**
 * Gets the database instance.
 * Throws if not connected.
 * 
 * @returns {Db} - MongoDB database instance
 */
function getDb() {
  if (!db) {
    throw new Error('MongoDB not connected. Call connect() first.');
  }
  return db;
}

// -----------------------------------------------------------------------------
// Collection Helpers
// -----------------------------------------------------------------------------

const getCollection = (name) => getDb().collection(name);
const tasks = () => getCollection('tasks');
const teamMembers = () => getCollection('team_members');
const timeBlocks = () => getCollection('time_blocks');
const dailyRiskReports = () => getCollection('daily_risk_reports');
const workflowLogs = () => getCollection('workflow_logs');

// -----------------------------------------------------------------------------
// Task Operations
// -----------------------------------------------------------------------------

/**
 * Creates a new task.
 * 
 * @param {Object} taskData - Task data to insert
 * @returns {Promise<Object>} - Created task with _id
 */
async function createTask(taskData) {
  const now = new Date();
  const task = {
    ...taskData,
    status: taskData.status || 'uncategorized',
    labels: taskData.labels || [],
    hashtags: taskData.hashtags || [],
    category: taskData.category || null,
    assignedTo: taskData.assignedTo ? new ObjectId(taskData.assignedTo) : null,
    aiProcessed: false,
    riskFlag: false,
    createdAt: now,
    updatedAt: now
  };
  
  const result = await tasks().insertOne(task);
  logger.info(`Task created: ${result.insertedId}`);
  
  return { _id: result.insertedId, ...task };
}

/**
 * Gets a task by ID.
 * 
 * @param {string} id - Task ID
 * @returns {Promise<Object|null>} - Task or null if not found
 */
async function getTaskById(id) {
  return tasks().findOne({ _id: new ObjectId(id) });
}

/**
 * Lists tasks with optional filtering and pagination.
 * 
 * @param {Object} options - Query options
 * @param {Object} options.filter - MongoDB filter object
 * @param {number} options.skip - Number of documents to skip
 * @param {number} options.limit - Maximum documents to return
 * @param {Object} options.sort - Sort specification
 * @returns {Promise<Object>} - { tasks, total, page, totalPages }
 */
async function listTasks(options = {}) {
  const {
    filter = {},
    skip = 0,
    limit = 50,
    sort = { createdAt: -1 }
  } = options;
  
  // Convert string IDs to ObjectId in filter
  const processedFilter = { ...filter };
  if (processedFilter.assignedTo) {
    processedFilter.assignedTo = new ObjectId(processedFilter.assignedTo);
  }
  
  const [taskList, total] = await Promise.all([
    tasks().find(processedFilter).sort(sort).skip(skip).limit(limit).toArray(),
    tasks().countDocuments(processedFilter)
  ]);
  
  return {
    tasks: taskList,
    total,
    page: Math.floor(skip / limit) + 1,
    totalPages: Math.ceil(total / limit)
  };
}

/**
 * Updates a task.
 * 
 * @param {string} id - Task ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object|null>} - Updated task or null if not found
 */
async function updateTask(id, updates) {
  const { _id, createdAt, ...validUpdates } = updates;
  
  // Convert assignedTo to ObjectId if present
  if (validUpdates.assignedTo) {
    validUpdates.assignedTo = new ObjectId(validUpdates.assignedTo);
  }
  
  validUpdates.updatedAt = new Date();
  
  const result = await tasks().findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: validUpdates },
    { returnDocument: 'after' }
  );
  
  if (result) {
    logger.info(`Task updated: ${id}`);
  }
  
  return result;
}

/**
 * Deletes a task.
 * 
 * @param {string} id - Task ID
 * @returns {Promise<boolean>} - True if deleted, false if not found
 */
async function deleteTask(id) {
  const result = await tasks().deleteOne({ _id: new ObjectId(id) });
  
  if (result.deletedCount > 0) {
    logger.info(`Task deleted: ${id}`);
    return true;
  }
  
  return false;
}

/**
 * Gets tasks that need AI processing.
 * 
 * @param {number} limit - Maximum tasks to return
 * @returns {Promise<Array>} - Array of unprocessed tasks
 */
async function getUnprocessedTasks(limit = 10) {
  return tasks()
    .find({ aiProcessed: false, status: 'uncategorized' })
    .sort({ createdAt: 1 })
    .limit(limit)
    .toArray();
}

/**
 * Gets at-risk tasks (approaching due date without assignment).
 * 
 * @param {number} daysAhead - Look ahead period in days
 * @returns {Promise<Array>} - Array of at-risk tasks
 */
async function getAtRiskTasks(daysAhead = 3) {
  const now = new Date();
  const futureDate = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);
  
  return tasks().find({
    dueDate: { $lte: futureDate, $gte: now },
    status: { $nin: ['completed', 'cancelled'] },
    $or: [
      { assignedTo: null },
      { riskFlag: true }
    ]
  }).toArray();
}

// -----------------------------------------------------------------------------
// Team Member Operations
// -----------------------------------------------------------------------------

/**
 * Creates a new team member.
 * 
 * @param {Object} memberData - Team member data
 * @returns {Promise<Object>} - Created team member
 */
async function createTeamMember(memberData) {
  const now = new Date();
  const member = {
    ...memberData,
    skills: memberData.skills || [],
    active: memberData.active !== false,
    createdAt: now,
    updatedAt: now
  };
  
  const result = await teamMembers().insertOne(member);
  logger.info(`Team member created: ${result.insertedId}`);
  
  return { _id: result.insertedId, ...member };
}

/**
 * Gets a team member by ID.
 * 
 * @param {string} id - Team member ID
 * @returns {Promise<Object|null>} - Team member or null
 */
async function getTeamMemberById(id) {
  return teamMembers().findOne({ _id: new ObjectId(id) });
}

/**
 * Lists team members with optional filtering.
 * 
 * @param {Object} filter - MongoDB filter
 * @returns {Promise<Array>} - Array of team members
 */
async function listTeamMembers(filter = {}) {
  return teamMembers().find(filter).sort({ name: 1 }).toArray();
}

/**
 * Updates a team member.
 * 
 * @param {string} id - Team member ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object|null>} - Updated member or null
 */
async function updateTeamMember(id, updates) {
  const { _id, createdAt, ...validUpdates } = updates;
  validUpdates.updatedAt = new Date();
  
  const result = await teamMembers().findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: validUpdates },
    { returnDocument: 'after' }
  );
  
  if (result) {
    logger.info(`Team member updated: ${id}`);
  }
  
  return result;
}

/**
 * Deletes a team member (soft delete by setting active: false).
 * 
 * @param {string} id - Team member ID
 * @returns {Promise<boolean>} - True if deactivated
 */
async function deleteTeamMember(id) {
  const result = await teamMembers().updateOne(
    { _id: new ObjectId(id) },
    { $set: { active: false, updatedAt: new Date() } }
  );
  
  return result.modifiedCount > 0;
}

/**
 * Finds team members by skill.
 * 
 * @param {string|Array} skills - Skill(s) to search for
 * @param {boolean} activeOnly - Only return active members
 * @returns {Promise<Array>} - Matching team members
 */
async function findMembersBySkill(skills, activeOnly = true) {
  const skillArray = Array.isArray(skills) ? skills : [skills];
  const filter = {
    skills: { $in: skillArray }
  };
  
  if (activeOnly) {
    filter.active = true;
  }
  
  return teamMembers().find(filter).toArray();
}

// -----------------------------------------------------------------------------
// Time Block Operations
// -----------------------------------------------------------------------------

/**
 * Creates a time block.
 * 
 * @param {Object} blockData - Time block data
 * @returns {Promise<Object>} - Created time block
 */
async function createTimeBlock(blockData) {
  const now = new Date();
  const block = {
    ...blockData,
    teamMemberId: new ObjectId(blockData.teamMemberId),
    startTime: new Date(blockData.startTime),
    endTime: new Date(blockData.endTime),
    available: blockData.available !== false,
    taskId: blockData.taskId ? new ObjectId(blockData.taskId) : null,
    createdAt: now,
    updatedAt: now
  };
  
  const result = await timeBlocks().insertOne(block);
  return { _id: result.insertedId, ...block };
}

/**
 * Gets available time blocks for a team member.
 * 
 * @param {string} memberId - Team member ID
 * @param {Date} startDate - Start of date range
 * @param {Date} endDate - End of date range
 * @returns {Promise<Array>} - Available time blocks
 */
async function getAvailableBlocks(memberId, startDate, endDate) {
  return timeBlocks().find({
    teamMemberId: new ObjectId(memberId),
    available: true,
    startTime: { $gte: startDate },
    endTime: { $lte: endDate }
  }).sort({ startTime: 1 }).toArray();
}

/**
 * Assigns a task to a time block.
 * 
 * @param {string} blockId - Time block ID
 * @param {string} taskId - Task ID to assign
 * @returns {Promise<Object|null>} - Updated time block
 */
async function assignTaskToBlock(blockId, taskId) {
  const result = await timeBlocks().findOneAndUpdate(
    { _id: new ObjectId(blockId), available: true },
    { 
      $set: { 
        taskId: new ObjectId(taskId),
        available: false,
        updatedAt: new Date()
      }
    },
    { returnDocument: 'after' }
  );
  
  return result;
}

// -----------------------------------------------------------------------------
// Risk Report Operations
// -----------------------------------------------------------------------------

/**
 * Creates a daily risk report.
 * 
 * @param {Object} reportData - Report data
 * @returns {Promise<Object>} - Created report
 */
async function createRiskReport(reportData) {
  const report = {
    ...reportData,
    reportDate: new Date(reportData.reportDate),
    atRiskTasks: (reportData.atRiskTasks || []).map(id => new ObjectId(id)),
    generatedAt: new Date()
  };
  
  const result = await dailyRiskReports().insertOne(report);
  logger.info(`Risk report created: ${result.insertedId}`);
  
  return { _id: result.insertedId, ...report };
}

/**
 * Gets the latest risk report.
 * 
 * @returns {Promise<Object|null>} - Latest report or null
 */
async function getLatestRiskReport() {
  return dailyRiskReports()
    .findOne({}, { sort: { generatedAt: -1 } });
}

/**
 * Lists risk reports with pagination.
 * 
 * @param {Object} options - Query options
 * @returns {Promise<Array>} - Array of reports
 */
async function listRiskReports(options = {}) {
  const { skip = 0, limit = 10 } = options;
  
  return dailyRiskReports()
    .find({})
    .sort({ generatedAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();
}

// -----------------------------------------------------------------------------
// Workflow Log Operations
// -----------------------------------------------------------------------------

/**
 * Logs a workflow execution.
 * 
 * @param {Object} logData - Workflow log data
 * @returns {Promise<Object>} - Created log entry
 */
async function logWorkflow(logData) {
  const log = {
    ...logData,
    startedAt: new Date()
  };
  
  const result = await workflowLogs().insertOne(log);
  return { _id: result.insertedId, ...log };
}

/**
 * Updates a workflow log (e.g., when completed).
 * 
 * @param {string} logId - Log entry ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object|null>} - Updated log
 */
async function updateWorkflowLog(logId, updates) {
  const result = await workflowLogs().findOneAndUpdate(
    { _id: new ObjectId(logId) },
    { $set: updates },
    { returnDocument: 'after' }
  );
  
  return result;
}

// -----------------------------------------------------------------------------
// Utility Functions
// -----------------------------------------------------------------------------

/**
 * Validates if a string is a valid ObjectId.
 * 
 * @param {string} id - String to validate
 * @returns {boolean} - True if valid ObjectId
 */
function isValidObjectId(id) {
  return ObjectId.isValid(id) && String(new ObjectId(id)) === id;
}

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  // Connection
  connect,
  disconnect,
  getDb,
  
  // Tasks
  createTask,
  getTaskById,
  listTasks,
  updateTask,
  deleteTask,
  getUnprocessedTasks,
  getAtRiskTasks,
  
  // Team Members
  createTeamMember,
  getTeamMemberById,
  listTeamMembers,
  updateTeamMember,
  deleteTeamMember,
  findMembersBySkill,
  
  // Time Blocks
  createTimeBlock,
  getAvailableBlocks,
  assignTaskToBlock,
  
  // Risk Reports
  createRiskReport,
  getLatestRiskReport,
  listRiskReports,
  
  // Workflow Logs
  logWorkflow,
  updateWorkflowLog,
  
  // Utilities
  isValidObjectId,
  ObjectId
};

