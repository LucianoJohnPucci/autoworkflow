// =============================================================================
// Global Error Handler Middleware
// =============================================================================
// Catches all errors thrown in the application and returns appropriate responses.
// Logs errors for debugging while hiding sensitive details from clients.
// =============================================================================

const logger = require('../utils/logger');

// -----------------------------------------------------------------------------
// Custom Error Classes
// -----------------------------------------------------------------------------

/**
 * Base class for custom API errors.
 * Allows setting custom status codes and error types.
 */
class ApiError extends Error {
  constructor(statusCode, message, type = 'ApiError') {
    super(message);
    this.statusCode = statusCode;
    this.type = type;
    this.isOperational = true; // Distinguishes operational errors from programming errors
    
    // Capture stack trace
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * 400 Bad Request - Invalid input or request format
 */
class BadRequestError extends ApiError {
  constructor(message = 'Bad request') {
    super(400, message, 'BadRequest');
  }
}

/**
 * 401 Unauthorized - Authentication required
 */
class UnauthorizedError extends ApiError {
  constructor(message = 'Unauthorized') {
    super(401, message, 'Unauthorized');
  }
}

/**
 * 403 Forbidden - Access denied
 */
class ForbiddenError extends ApiError {
  constructor(message = 'Forbidden') {
    super(403, message, 'Forbidden');
  }
}

/**
 * 404 Not Found - Resource doesn't exist
 */
class NotFoundError extends ApiError {
  constructor(message = 'Resource not found') {
    super(404, message, 'NotFound');
  }
}

/**
 * 409 Conflict - Resource conflict (e.g., duplicate)
 */
class ConflictError extends ApiError {
  constructor(message = 'Resource conflict') {
    super(409, message, 'Conflict');
  }
}

/**
 * 422 Unprocessable Entity - Validation failed
 */
class ValidationError extends ApiError {
  constructor(message = 'Validation failed', details = null) {
    super(422, message, 'ValidationError');
    this.details = details;
  }
}

/**
 * 503 Service Unavailable - External service error
 */
class ServiceUnavailableError extends ApiError {
  constructor(message = 'Service temporarily unavailable') {
    super(503, message, 'ServiceUnavailable');
  }
}

// -----------------------------------------------------------------------------
// Error Handler Middleware
// -----------------------------------------------------------------------------

/**
 * Express error handling middleware.
 * Must be registered LAST in the middleware chain.
 * 
 * @param {Error} err - The error that was thrown
 * @param {Request} req - Express request object
 * @param {Response} res - Express response object
 * @param {Function} next - Express next function
 */
const errorHandler = (err, req, res, next) => {
  // Default error values
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let type = err.type || 'InternalError';
  let details = err.details || null;
  
  // Handle specific error types
  if (err.name === 'ValidationError' && err.errors) {
    // MongoDB validation error
    statusCode = 422;
    type = 'ValidationError';
    message = 'Validation failed';
    details = Object.values(err.errors).map(e => ({
      field: e.path,
      message: e.message
    }));
  } else if (err.name === 'CastError') {
    // MongoDB cast error (invalid ObjectId, etc.)
    statusCode = 400;
    type = 'BadRequest';
    message = `Invalid ${err.path}: ${err.value}`;
  } else if (err.code === 11000) {
    // MongoDB duplicate key error
    statusCode = 409;
    type = 'Conflict';
    const field = Object.keys(err.keyPattern)[0];
    message = `Duplicate value for field: ${field}`;
  } else if (err.name === 'JsonWebTokenError') {
    // JWT error
    statusCode = 401;
    type = 'Unauthorized';
    message = 'Invalid token';
  } else if (err.name === 'TokenExpiredError') {
    // JWT expired
    statusCode = 401;
    type = 'Unauthorized';
    message = 'Token expired';
  } else if (err.name === 'SyntaxError' && err.status === 400) {
    // JSON parsing error
    statusCode = 400;
    type = 'BadRequest';
    message = 'Invalid JSON in request body';
  }
  
  // Log the error
  if (statusCode >= 500) {
    // Server errors - log full details
    logger.error(`${type}: ${message}`, {
      path: req.originalUrl,
      method: req.method,
      statusCode,
      stack: err.stack
    });
  } else {
    // Client errors - log basic info
    logger.warn(`${type}: ${message}`, {
      path: req.originalUrl,
      method: req.method,
      statusCode
    });
  }
  
  // Build error response
  const errorResponse = {
    error: type,
    message: message,
    statusCode: statusCode
  };
  
  // Add validation details if present
  if (details) {
    errorResponse.details = details;
  }
  
  // Add stack trace in development mode only
  if (process.env.NODE_ENV === 'development' && err.stack) {
    errorResponse.stack = err.stack;
  }
  
  // Add request ID if present (for tracing)
  if (req.id) {
    errorResponse.requestId = req.id;
  }
  
  // Send error response
  res.status(statusCode).json(errorResponse);
};

// -----------------------------------------------------------------------------
// Async Handler Wrapper
// -----------------------------------------------------------------------------

/**
 * Wraps async route handlers to catch errors automatically.
 * Eliminates need for try-catch in every async route.
 * 
 * Usage: router.get('/route', asyncHandler(async (req, res) => { ... }));
 * 
 * @param {Function} fn - Async function to wrap
 * @returns {Function} - Wrapped function that catches errors
 */
const asyncHandler = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = errorHandler;

// Also export error classes and utilities
module.exports.ApiError = ApiError;
module.exports.BadRequestError = BadRequestError;
module.exports.UnauthorizedError = UnauthorizedError;
module.exports.ForbiddenError = ForbiddenError;
module.exports.NotFoundError = NotFoundError;
module.exports.ConflictError = ConflictError;
module.exports.ValidationError = ValidationError;
module.exports.ServiceUnavailableError = ServiceUnavailableError;
module.exports.asyncHandler = asyncHandler;

