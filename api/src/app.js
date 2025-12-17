// =============================================================================
// Express Application Configuration
// =============================================================================
// This file sets up Express with all middleware, routes, and error handling.
// Separated from server.js for better testability.
// =============================================================================

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const logger = require('./utils/logger');

// Import routes
const taskRoutes = require('./routes/tasks');
const teamRoutes = require('./routes/team');
const scheduleRoutes = require('./routes/schedule');
const reportRoutes = require('./routes/reports');
const webhookRoutes = require('./routes/webhooks');

// Import middleware
const { apiKeyAuth, optionalApiKeyAuth } = require('./middleware/auth');
const errorHandler = require('./middleware/errorHandler');

// -----------------------------------------------------------------------------
// Initialize Express App
// -----------------------------------------------------------------------------
const app = express();

// -----------------------------------------------------------------------------
// Security Middleware
// -----------------------------------------------------------------------------

// Helmet: Sets various HTTP headers for security
app.use(helmet());

// CORS: Configure cross-origin resource sharing
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key']
}));

// Rate limiting: Prevent abuse
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100, // 100 requests per window
  message: {
    error: 'Too many requests',
    message: 'Please try again later'
  },
  standardHeaders: true,
  legacyHeaders: false
});
app.use(limiter);

// -----------------------------------------------------------------------------
// Body Parsing Middleware
// -----------------------------------------------------------------------------

// Parse JSON request bodies
app.use(express.json({ limit: '10mb' }));

// Parse URL-encoded request bodies
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// -----------------------------------------------------------------------------
// Request Logging Middleware
// -----------------------------------------------------------------------------

/**
 * Logs incoming requests for debugging and monitoring.
 */
app.use((req, res, next) => {
  const start = Date.now();
  
  // Log when response finishes
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.http(`${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
  });
  
  next();
});

// -----------------------------------------------------------------------------
// Health Check Endpoint (No Auth Required)
// -----------------------------------------------------------------------------

/**
 * GET /health
 * Health check endpoint for load balancers and monitoring.
 * Returns basic system status without requiring authentication.
 */
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: process.env.npm_package_version || '1.0.0'
  });
});

// -----------------------------------------------------------------------------
// API Information Endpoint (No Auth Required)
// -----------------------------------------------------------------------------

/**
 * GET /api
 * Returns API documentation and available endpoints.
 */
app.get('/api', (req, res) => {
  res.json({
    name: 'Task Manager API',
    version: '1.0.0',
    description: 'AI-powered task management system with intelligent delegation',
    endpoints: {
      tasks: {
        'GET /api/tasks': 'List all tasks with filtering',
        'POST /api/tasks': 'Create a new task',
        'GET /api/tasks/:id': 'Get a specific task',
        'PUT /api/tasks/:id': 'Update a task',
        'DELETE /api/tasks/:id': 'Delete a task',
        'POST /api/tasks/:id/process': 'Trigger AI processing for a task'
      },
      team: {
        'GET /api/team': 'List all team members',
        'POST /api/team': 'Add a team member',
        'GET /api/team/:id': 'Get a team member',
        'PUT /api/team/:id': 'Update a team member',
        'DELETE /api/team/:id': 'Remove a team member'
      },
      schedule: {
        'GET /api/schedule/availability': 'Get team availability',
        'POST /api/schedule/time-blocks': 'Create a time block',
        'GET /api/schedule/time-blocks/:id': 'Get time blocks for a member',
        'POST /api/schedule/assign': 'Assign a task to a time block'
      },
      reports: {
        'GET /api/reports/daily-risk': 'Get latest risk report',
        'POST /api/reports/daily-risk/generate': 'Generate new risk report',
        'GET /api/reports/history': 'Get report history'
      },
      webhooks: {
        'POST /api/webhooks/task-created': 'Webhook for new task creation',
        'POST /api/webhooks/n8n': 'Webhook for n8n workflow triggers'
      }
    },
    authentication: 'API key required in X-API-Key header'
  });
});

// -----------------------------------------------------------------------------
// API Routes (Auth Required)
// -----------------------------------------------------------------------------

// All /api/* routes require API key authentication
app.use('/api/tasks', apiKeyAuth, taskRoutes);
app.use('/api/team', apiKeyAuth, teamRoutes);
app.use('/api/schedule', apiKeyAuth, scheduleRoutes);
app.use('/api/reports', apiKeyAuth, reportRoutes);

// Webhooks use optional auth (can be configured per webhook)
app.use('/api/webhooks', optionalApiKeyAuth, webhookRoutes);

// -----------------------------------------------------------------------------
// 404 Handler
// -----------------------------------------------------------------------------

/**
 * Catch-all handler for undefined routes.
 */
app.use((req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Route ${req.method} ${req.originalUrl} not found`,
    availableEndpoints: '/api'
  });
});

// -----------------------------------------------------------------------------
// Error Handler (Must be last)
// -----------------------------------------------------------------------------
app.use(errorHandler);

module.exports = app;

