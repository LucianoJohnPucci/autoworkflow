// =============================================================================
// MongoDB Initialization Script
// =============================================================================
// This script runs automatically when the MongoDB container starts for the first time.
// It creates the database, collections, indexes, and initial data.
// =============================================================================

// Switch to the task_manager database
db = db.getSiblingDB('task_manager');

// =============================================================================
// Create Collections with Validation Schemas
// =============================================================================

// -----------------------------------------------------------------------------
// Tasks Collection
// -----------------------------------------------------------------------------
// Stores all tasks with their metadata, AI processing results, and assignments.
db.createCollection('tasks', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['title', 'status', 'createdAt'],
      properties: {
        title: {
          bsonType: 'string',
          description: 'Task title - required'
        },
        description: {
          bsonType: 'string',
          description: 'Detailed task description'
        },
        status: {
          enum: ['uncategorized', 'categorized', 'assigned', 'in_progress', 'completed', 'at_risk', 'cancelled'],
          description: 'Current task status - required'
        },
        labels: {
          bsonType: 'array',
          items: { bsonType: 'string' },
          description: 'Array of labels for categorization'
        },
        hashtags: {
          bsonType: 'array',
          items: { bsonType: 'string' },
          description: 'Array of hashtags for quick filtering'
        },
        category: {
          enum: ['simple', 'complex', 'automated', null],
          description: 'AI-determined task complexity category'
        },
        assignedTo: {
          bsonType: ['objectId', 'null'],
          description: 'Reference to team_members collection'
        },
        estimatedTime: {
          bsonType: ['int', 'double', 'null'],
          minimum: 0,
          description: 'Estimated time in minutes'
        },
        financialCost: {
          bsonType: ['int', 'double', 'null'],
          minimum: 0,
          description: 'Estimated cost in dollars'
        },
        dueDate: {
          bsonType: ['date', 'null'],
          description: 'Task deadline'
        },
        priority: {
          enum: ['low', 'medium', 'high', 'urgent', null],
          description: 'Task priority level'
        },
        createdAt: {
          bsonType: 'date',
          description: 'Creation timestamp - required'
        },
        updatedAt: {
          bsonType: 'date',
          description: 'Last update timestamp'
        },
        aiProcessed: {
          bsonType: 'bool',
          description: 'Whether AI has processed this task'
        },
        aiAttemptResult: {
          bsonType: ['string', 'null'],
          description: 'Result of AI attempt to complete simple task'
        },
        aiAnalysis: {
          bsonType: ['object', 'null'],
          description: 'Full AI analysis results stored as object'
        },
        riskFlag: {
          bsonType: 'bool',
          description: 'Whether task is flagged as at-risk'
        },
        riskReason: {
          bsonType: ['string', 'null'],
          description: 'Reason for risk flag'
        },
        requiredSkills: {
          bsonType: 'array',
          items: { bsonType: 'string' },
          description: 'Skills needed to complete task'
        },
        suggestedDepartment: {
          bsonType: ['string', 'null'],
          description: 'AI-suggested department for task'
        }
      }
    }
  }
});

print('Created tasks collection with validation schema');

// -----------------------------------------------------------------------------
// Team Members Collection
// -----------------------------------------------------------------------------
// Stores team member profiles including humans and AI agents.
db.createCollection('team_members', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['name', 'type', 'active'],
      properties: {
        name: {
          bsonType: 'string',
          description: 'Team member name - required'
        },
        type: {
          enum: ['human', 'ai'],
          description: 'Member type - required'
        },
        email: {
          bsonType: ['string', 'null'],
          description: 'Email address for notifications'
        },
        department: {
          bsonType: ['string', 'null'],
          description: 'Department or team assignment'
        },
        skills: {
          bsonType: 'array',
          items: { bsonType: 'string' },
          description: 'Array of skills/capabilities'
        },
        calendarId: {
          bsonType: ['string', 'null'],
          description: 'Nextcloud calendar ID for availability'
        },
        workingHours: {
          bsonType: ['object', 'null'],
          description: 'Working hours configuration'
        },
        maxTasksPerDay: {
          bsonType: ['int', 'null'],
          minimum: 1,
          description: 'Maximum tasks assignable per day'
        },
        active: {
          bsonType: 'bool',
          description: 'Whether member is active - required'
        },
        createdAt: {
          bsonType: 'date',
          description: 'Creation timestamp'
        },
        updatedAt: {
          bsonType: 'date',
          description: 'Last update timestamp'
        }
      }
    }
  }
});

print('Created team_members collection with validation schema');

// -----------------------------------------------------------------------------
// Time Blocks Collection
// -----------------------------------------------------------------------------
// Stores time block assignments for team members.
db.createCollection('time_blocks', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['teamMemberId', 'startTime', 'endTime', 'available'],
      properties: {
        teamMemberId: {
          bsonType: 'objectId',
          description: 'Reference to team_members - required'
        },
        startTime: {
          bsonType: 'date',
          description: 'Block start time - required'
        },
        endTime: {
          bsonType: 'date',
          description: 'Block end time - required'
        },
        available: {
          bsonType: 'bool',
          description: 'Whether this block is available - required'
        },
        taskId: {
          bsonType: ['objectId', 'null'],
          description: 'Reference to assigned task if booked'
        },
        source: {
          enum: ['manual', 'calendar_sync', 'auto_generated', null],
          description: 'How this block was created'
        },
        createdAt: {
          bsonType: 'date',
          description: 'Creation timestamp'
        },
        updatedAt: {
          bsonType: 'date',
          description: 'Last update timestamp'
        }
      }
    }
  }
});

print('Created time_blocks collection with validation schema');

// -----------------------------------------------------------------------------
// Daily Risk Reports Collection
// -----------------------------------------------------------------------------
// Stores generated risk reports for monitoring and auditing.
db.createCollection('daily_risk_reports', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['reportDate', 'generatedAt'],
      properties: {
        reportDate: {
          bsonType: 'date',
          description: 'Date this report covers - required'
        },
        atRiskTasks: {
          bsonType: 'array',
          items: { bsonType: 'objectId' },
          description: 'Array of at-risk task IDs'
        },
        summary: {
          bsonType: ['string', 'null'],
          description: 'AI-generated summary of risks'
        },
        taskDetails: {
          bsonType: 'array',
          description: 'Detailed information about each at-risk task'
        },
        suggestedActions: {
          bsonType: 'array',
          items: { bsonType: 'string' },
          description: 'Recommended actions to address risks'
        },
        metrics: {
          bsonType: ['object', 'null'],
          description: 'Report metrics and statistics'
        },
        generatedAt: {
          bsonType: 'date',
          description: 'Timestamp when report was generated - required'
        }
      }
    }
  }
});

print('Created daily_risk_reports collection with validation schema');

// -----------------------------------------------------------------------------
// Workflow Logs Collection
// -----------------------------------------------------------------------------
// Stores logs of automated workflow executions for debugging and auditing.
db.createCollection('workflow_logs', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['workflowName', 'status', 'startedAt'],
      properties: {
        workflowName: {
          bsonType: 'string',
          description: 'Name of the workflow - required'
        },
        status: {
          enum: ['started', 'completed', 'failed', 'cancelled'],
          description: 'Workflow execution status - required'
        },
        triggeredBy: {
          bsonType: ['string', 'null'],
          description: 'What triggered this workflow execution'
        },
        inputData: {
          bsonType: ['object', 'null'],
          description: 'Input data provided to workflow'
        },
        outputData: {
          bsonType: ['object', 'null'],
          description: 'Output data from workflow'
        },
        errorMessage: {
          bsonType: ['string', 'null'],
          description: 'Error message if workflow failed'
        },
        startedAt: {
          bsonType: 'date',
          description: 'Workflow start timestamp - required'
        },
        completedAt: {
          bsonType: ['date', 'null'],
          description: 'Workflow completion timestamp'
        },
        durationMs: {
          bsonType: ['int', 'double', 'null'],
          description: 'Workflow duration in milliseconds'
        }
      }
    }
  }
});

print('Created workflow_logs collection with validation schema');

// =============================================================================
// Create Indexes for Performance
// =============================================================================

// Tasks indexes
db.tasks.createIndex({ status: 1 }, { name: 'idx_tasks_status' });
db.tasks.createIndex({ assignedTo: 1 }, { name: 'idx_tasks_assignedTo' });
db.tasks.createIndex({ dueDate: 1 }, { name: 'idx_tasks_dueDate' });
db.tasks.createIndex({ category: 1 }, { name: 'idx_tasks_category' });
db.tasks.createIndex({ createdAt: -1 }, { name: 'idx_tasks_createdAt' });
db.tasks.createIndex({ riskFlag: 1 }, { name: 'idx_tasks_riskFlag' });
db.tasks.createIndex({ aiProcessed: 1 }, { name: 'idx_tasks_aiProcessed' });
db.tasks.createIndex({ labels: 1 }, { name: 'idx_tasks_labels' });
db.tasks.createIndex({ hashtags: 1 }, { name: 'idx_tasks_hashtags' });
// Compound index for common query: unprocessed tasks that need AI processing
db.tasks.createIndex(
  { aiProcessed: 1, status: 1, createdAt: 1 },
  { name: 'idx_tasks_ai_processing_queue' }
);

print('Created indexes for tasks collection');

// Team members indexes
db.team_members.createIndex({ type: 1 }, { name: 'idx_team_type' });
db.team_members.createIndex({ active: 1 }, { name: 'idx_team_active' });
db.team_members.createIndex({ department: 1 }, { name: 'idx_team_department' });
db.team_members.createIndex({ skills: 1 }, { name: 'idx_team_skills' });
// Compound index for finding active members by type
db.team_members.createIndex(
  { active: 1, type: 1 },
  { name: 'idx_team_active_type' }
);

print('Created indexes for team_members collection');

// Time blocks indexes
db.time_blocks.createIndex({ teamMemberId: 1 }, { name: 'idx_timeblocks_member' });
db.time_blocks.createIndex({ startTime: 1 }, { name: 'idx_timeblocks_start' });
db.time_blocks.createIndex({ endTime: 1 }, { name: 'idx_timeblocks_end' });
db.time_blocks.createIndex({ available: 1 }, { name: 'idx_timeblocks_available' });
db.time_blocks.createIndex({ taskId: 1 }, { name: 'idx_timeblocks_task' });
// Compound index for finding available blocks for a team member
db.time_blocks.createIndex(
  { teamMemberId: 1, available: 1, startTime: 1 },
  { name: 'idx_timeblocks_member_availability' }
);

print('Created indexes for time_blocks collection');

// Daily risk reports indexes
db.daily_risk_reports.createIndex({ reportDate: -1 }, { name: 'idx_reports_date' });
db.daily_risk_reports.createIndex({ generatedAt: -1 }, { name: 'idx_reports_generated' });

print('Created indexes for daily_risk_reports collection');

// Workflow logs indexes
db.workflow_logs.createIndex({ workflowName: 1 }, { name: 'idx_logs_workflow' });
db.workflow_logs.createIndex({ status: 1 }, { name: 'idx_logs_status' });
db.workflow_logs.createIndex({ startedAt: -1 }, { name: 'idx_logs_started' });

print('Created indexes for workflow_logs collection');

// =============================================================================
// Insert Sample Data for Testing
// =============================================================================

// Insert sample team members
const sampleTeamMembers = [
  {
    name: 'AI Assistant',
    type: 'ai',
    email: null,
    department: 'Automation',
    skills: ['data_entry', 'research', 'summarization', 'categorization', 'scheduling'],
    calendarId: null,
    workingHours: { start: '00:00', end: '23:59', timezone: 'UTC' },
    maxTasksPerDay: 100,
    active: true,
    createdAt: new Date(),
    updatedAt: new Date()
  },
  {
    name: 'Sample Human',
    type: 'human',
    email: 'sample@example.com',
    department: 'Engineering',
    skills: ['development', 'code_review', 'architecture', 'debugging'],
    calendarId: 'sample-calendar-id',
    workingHours: { start: '09:00', end: '17:00', timezone: 'America/New_York' },
    maxTasksPerDay: 5,
    active: true,
    createdAt: new Date(),
    updatedAt: new Date()
  }
];

db.team_members.insertMany(sampleTeamMembers);
print('Inserted sample team members');

// Insert sample tasks
const sampleTasks = [
  {
    title: 'Sample Uncategorized Task',
    description: 'This is a sample task that needs AI categorization.',
    status: 'uncategorized',
    labels: [],
    hashtags: [],
    category: null,
    assignedTo: null,
    estimatedTime: null,
    financialCost: null,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days from now
    priority: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    aiProcessed: false,
    aiAttemptResult: null,
    aiAnalysis: null,
    riskFlag: false,
    riskReason: null,
    requiredSkills: [],
    suggestedDepartment: null
  },
  {
    title: 'Sample Categorized Task',
    description: 'This task has been processed by AI and categorized as complex.',
    status: 'categorized',
    labels: ['development', 'backend'],
    hashtags: ['#feature', '#priority'],
    category: 'complex',
    assignedTo: null,
    estimatedTime: 120,
    financialCost: 50,
    dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000), // 3 days from now
    priority: 'high',
    createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000), // Created yesterday
    updatedAt: new Date(),
    aiProcessed: true,
    aiAttemptResult: null,
    aiAnalysis: {
      confidence: 0.85,
      reasoning: 'Task requires technical expertise and multiple steps'
    },
    riskFlag: false,
    riskReason: null,
    requiredSkills: ['development', 'debugging'],
    suggestedDepartment: 'Engineering'
  }
];

db.tasks.insertMany(sampleTasks);
print('Inserted sample tasks');

// =============================================================================
// Print Summary
// =============================================================================

print('');
print('=============================================================================');
print('MongoDB Initialization Complete!');
print('=============================================================================');
print('Collections created:');
print('  - tasks');
print('  - team_members');
print('  - time_blocks');
print('  - daily_risk_reports');
print('  - workflow_logs');
print('');
print('Sample data inserted:');
print('  - ' + db.team_members.countDocuments() + ' team members');
print('  - ' + db.tasks.countDocuments() + ' tasks');
print('=============================================================================');

