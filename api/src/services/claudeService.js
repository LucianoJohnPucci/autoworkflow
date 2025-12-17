// =============================================================================
// Claude AI Service
// =============================================================================
// Integrates with Anthropic's Claude API for intelligent task processing.
// Handles task categorization, delegation recommendations, and risk analysis.
// =============================================================================

const Anthropic = require('@anthropic-ai/sdk');
const logger = require('../utils/logger');

// -----------------------------------------------------------------------------
// Initialize Anthropic Client
// -----------------------------------------------------------------------------
let anthropic = null;

/**
 * Gets or creates the Anthropic client.
 * Lazy initialization to avoid issues during module loading.
 * 
 * @returns {Anthropic} - Anthropic client instance
 */
function getClient() {
  if (!anthropic) {
    const apiKey = process.env.CLAUDE_API_KEY;
    if (!apiKey) {
      throw new Error('CLAUDE_API_KEY environment variable is not set');
    }
    anthropic = new Anthropic({ apiKey });
  }
  return anthropic;
}

// Default model to use
const DEFAULT_MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-20250514';

// -----------------------------------------------------------------------------
// Task Categorization
// -----------------------------------------------------------------------------

/**
 * Analyzes a task and provides categorization, labels, and estimates.
 * This is the primary AI processing function for new tasks.
 * 
 * @param {Object} task - Task object to analyze
 * @param {string} task.title - Task title
 * @param {string} task.description - Task description
 * @returns {Promise<Object>} - AI analysis result
 */
async function categorizeTask(task) {
  const prompt = `Analyze this task and provide structured output for a task management system.

Task Title: ${task.title}
Task Description: ${task.description || 'No description provided'}

Provide a JSON response with the following fields:
1. "category": One of "simple", "complex", or "automated"
   - "simple": Can be completed quickly by AI or junior team member (< 30 min)
   - "complex": Requires expertise, multiple steps, or significant time (> 30 min)
   - "automated": Can be fully automated without human intervention
   
2. "suggestedLabels": Array of relevant labels (e.g., ["development", "urgent", "documentation"])

3. "suggestedHashtags": Array of hashtags for filtering (e.g., ["#backend", "#priority"])

4. "estimatedTimeMinutes": Estimated time to complete in minutes (integer)

5. "estimatedCost": Estimated cost in dollars if applicable (number, 0 if no cost)

6. "requiredSkills": Array of skills needed (e.g., ["javascript", "debugging", "writing"])

7. "suggestedDepartment": Best department for this task (e.g., "Engineering", "Marketing", "Operations")

8. "priority": Suggested priority - one of "low", "medium", "high", "urgent"

9. "reasoning": Brief explanation of your categorization (1-2 sentences)

10. "canAIComplete": Boolean - whether this task can be completed by AI directly

11. "aiCompletionSuggestion": If canAIComplete is true, provide the completed output or next steps

Respond with ONLY valid JSON, no additional text.`;

  try {
    const response = await getClient().messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: prompt
        }
      ]
    });

    // Extract text content from response
    const textContent = response.content.find(c => c.type === 'text');
    if (!textContent) {
      throw new Error('No text content in Claude response');
    }

    // Parse JSON from response
    const result = parseJsonResponse(textContent.text);
    
    logger.info(`Task categorized: ${task.title} -> ${result.category}`);
    return {
      success: true,
      ...result,
      model: response.model,
      usage: response.usage
    };

  } catch (error) {
    logger.error('Claude categorization failed:', error);
    return {
      success: false,
      error: error.message,
      category: 'complex', // Default to complex when AI fails
      suggestedLabels: [],
      suggestedHashtags: [],
      estimatedTimeMinutes: 60,
      estimatedCost: 0,
      requiredSkills: [],
      suggestedDepartment: null,
      priority: 'medium',
      reasoning: 'AI categorization failed, defaulting to complex task',
      canAIComplete: false,
      aiCompletionSuggestion: null
    };
  }
}

// -----------------------------------------------------------------------------
// Delegation Recommendation
// -----------------------------------------------------------------------------

/**
 * Recommends the best team member for a task based on skills and availability.
 * 
 * @param {Object} task - Task to delegate
 * @param {Array} availableMembers - Array of available team members
 * @param {Array} timeBlocks - Available time blocks for each member
 * @returns {Promise<Object>} - Delegation recommendation
 */
async function recommendDelegation(task, availableMembers, timeBlocks) {
  // Format team members for prompt
  const membersInfo = availableMembers.map(m => ({
    id: m._id.toString(),
    name: m.name,
    type: m.type,
    department: m.department,
    skills: m.skills,
    availableHours: calculateAvailableHours(m._id, timeBlocks)
  }));

  const prompt = `You are a task delegation assistant. Match this task to the best team member.

Task Details:
- Title: ${task.title}
- Description: ${task.description || 'No description'}
- Category: ${task.category || 'Not categorized'}
- Required Skills: ${(task.requiredSkills || []).join(', ') || 'Not specified'}
- Estimated Time: ${task.estimatedTime || 'Unknown'} minutes
- Due Date: ${task.dueDate ? new Date(task.dueDate).toISOString() : 'Not specified'}
- Priority: ${task.priority || 'Not specified'}

Available Team Members:
${JSON.stringify(membersInfo, null, 2)}

Provide a JSON response with:
1. "recommendedMemberId": ID of the best match (string)
2. "confidence": Your confidence in this match (0-100)
3. "alternativeMembers": Array of backup member IDs in order of preference
4. "reasoning": Why this member is the best fit (1-2 sentences)
5. "potentialIssues": Array of concerns or risks with this assignment
6. "suggestedDeadline": If the current deadline seems unrealistic, suggest a new one (ISO date string or null)

Consider:
- Skill match (most important)
- Available time before due date
- Current workload
- Team member type (human vs AI)

Respond with ONLY valid JSON.`;

  try {
    const response = await getClient().messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: prompt
        }
      ]
    });

    const textContent = response.content.find(c => c.type === 'text');
    if (!textContent) {
      throw new Error('No text content in Claude response');
    }

    const result = parseJsonResponse(textContent.text);
    
    logger.info(`Delegation recommended for task: ${task.title} -> ${result.recommendedMemberId}`);
    return {
      success: true,
      ...result,
      model: response.model
    };

  } catch (error) {
    logger.error('Claude delegation recommendation failed:', error);
    return {
      success: false,
      error: error.message,
      recommendedMemberId: null,
      confidence: 0,
      alternativeMembers: [],
      reasoning: 'AI delegation failed',
      potentialIssues: ['AI service unavailable']
    };
  }
}

// -----------------------------------------------------------------------------
// Risk Analysis
// -----------------------------------------------------------------------------

/**
 * Analyzes tasks for potential risks and generates a risk report.
 * 
 * @param {Array} tasks - Array of tasks to analyze
 * @param {Array} teamMembers - All team members
 * @param {Array} timeBlocks - Scheduled time blocks
 * @returns {Promise<Object>} - Risk analysis report
 */
async function analyzeRisks(tasks, teamMembers, timeBlocks) {
  // Prepare task summaries
  const taskSummaries = tasks.map(t => ({
    id: t._id.toString(),
    title: t.title,
    status: t.status,
    assignedTo: t.assignedTo?.toString() || 'Unassigned',
    dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
    estimatedTime: t.estimatedTime,
    priority: t.priority
  }));

  const prompt = `You are a project risk analyst. Analyze these tasks and identify risks.

Tasks to Analyze:
${JSON.stringify(taskSummaries, null, 2)}

Team Capacity:
- Total team members: ${teamMembers.length}
- Active members: ${teamMembers.filter(m => m.active).length}
- AI agents: ${teamMembers.filter(m => m.type === 'ai').length}

Current Date: ${new Date().toISOString()}

Provide a JSON response with:
1. "atRiskTaskIds": Array of task IDs that are at risk
2. "riskDetails": Array of objects with:
   - "taskId": Task ID
   - "riskLevel": "low", "medium", "high", "critical"
   - "riskFactors": Array of specific risk factors
   - "suggestedAction": What should be done to mitigate
3. "summary": Brief overall summary (2-3 sentences)
4. "suggestedActions": Array of general recommended actions
5. "capacityWarning": Boolean - true if team appears overloaded
6. "overallRiskScore": Number 0-100 (100 = highest risk)

Risk factors to consider:
- Tasks past due or approaching due date
- Unassigned tasks with due dates
- Skill gaps in team
- Resource constraints
- Task dependencies

Respond with ONLY valid JSON.`;

  try {
    const response = await getClient().messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 2048,
      messages: [
        {
          role: 'user',
          content: prompt
        }
      ]
    });

    const textContent = response.content.find(c => c.type === 'text');
    if (!textContent) {
      throw new Error('No text content in Claude response');
    }

    const result = parseJsonResponse(textContent.text);
    
    logger.info(`Risk analysis completed. Score: ${result.overallRiskScore}`);
    return {
      success: true,
      ...result,
      analyzedAt: new Date(),
      model: response.model
    };

  } catch (error) {
    logger.error('Claude risk analysis failed:', error);
    return {
      success: false,
      error: error.message,
      atRiskTaskIds: [],
      riskDetails: [],
      summary: 'Risk analysis failed due to AI service error',
      suggestedActions: ['Manual review recommended'],
      capacityWarning: false,
      overallRiskScore: 50,
      analyzedAt: new Date()
    };
  }
}

// -----------------------------------------------------------------------------
// Simple Task Completion
// -----------------------------------------------------------------------------

/**
 * Attempts to complete a simple task using AI.
 * Only works for tasks marked as "simple" category.
 * 
 * @param {Object} task - Task to attempt completion
 * @returns {Promise<Object>} - Completion result
 */
async function attemptTaskCompletion(task) {
  if (task.category !== 'simple' && task.category !== 'automated') {
    return {
      success: false,
      error: 'Only simple or automated tasks can be completed by AI',
      completed: false
    };
  }

  const prompt = `You are a helpful AI assistant completing a task.

Task Title: ${task.title}
Task Description: ${task.description || 'No description provided'}
Task Category: ${task.category}

Please complete this task to the best of your ability. Provide:

1. "completed": Boolean - whether you were able to fully complete the task
2. "result": The actual output/result of completing the task
3. "notes": Any relevant notes or caveats
4. "followUpNeeded": Boolean - whether human follow-up is recommended
5. "followUpReason": If follow-up needed, explain why

If the task requires actions you cannot perform (like making API calls, accessing external systems, etc.), explain what would need to be done.

Respond with ONLY valid JSON.`;

  try {
    const response = await getClient().messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 2048,
      messages: [
        {
          role: 'user',
          content: prompt
        }
      ]
    });

    const textContent = response.content.find(c => c.type === 'text');
    if (!textContent) {
      throw new Error('No text content in Claude response');
    }

    const result = parseJsonResponse(textContent.text);
    
    logger.info(`Task completion attempted: ${task.title} - Success: ${result.completed}`);
    return {
      success: true,
      ...result,
      model: response.model,
      completedAt: new Date()
    };

  } catch (error) {
    logger.error('Claude task completion failed:', error);
    return {
      success: false,
      error: error.message,
      completed: false,
      result: null,
      notes: 'AI task completion failed',
      followUpNeeded: true,
      followUpReason: 'AI service error'
    };
  }
}

// -----------------------------------------------------------------------------
// Utility Functions
// -----------------------------------------------------------------------------

/**
 * Parses JSON from Claude response, handling potential formatting issues.
 * 
 * @param {string} text - Raw text from Claude response
 * @returns {Object} - Parsed JSON object
 */
function parseJsonResponse(text) {
  // Try direct parsing first
  try {
    return JSON.parse(text);
  } catch (e) {
    // Try to extract JSON from code blocks
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[1]);
    }
    
    // Try to find JSON object in text
    const objectMatch = text.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      return JSON.parse(objectMatch[0]);
    }
    
    throw new Error('Could not parse JSON from response');
  }
}

/**
 * Calculates available hours for a team member from time blocks.
 * 
 * @param {ObjectId} memberId - Team member ID
 * @param {Array} timeBlocks - Array of time blocks
 * @returns {number} - Available hours
 */
function calculateAvailableHours(memberId, timeBlocks) {
  const memberBlocks = timeBlocks.filter(
    b => b.teamMemberId.toString() === memberId.toString() && b.available
  );
  
  let totalMinutes = 0;
  for (const block of memberBlocks) {
    const start = new Date(block.startTime);
    const end = new Date(block.endTime);
    totalMinutes += (end - start) / (1000 * 60);
  }
  
  return Math.round(totalMinutes / 60 * 10) / 10; // Round to 1 decimal
}

// -----------------------------------------------------------------------------
// Health Check
// -----------------------------------------------------------------------------

/**
 * Tests the Claude API connection.
 * 
 * @returns {Promise<Object>} - Health check result
 */
async function healthCheck() {
  try {
    const response = await getClient().messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 10,
      messages: [
        {
          role: 'user',
          content: 'Respond with just "ok"'
        }
      ]
    });
    
    return {
      healthy: true,
      model: response.model,
      latency: 'ok'
    };
  } catch (error) {
    return {
      healthy: false,
      error: error.message
    };
  }
}

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  categorizeTask,
  recommendDelegation,
  analyzeRisks,
  attemptTaskCompletion,
  healthCheck
};

