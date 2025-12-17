// =============================================================================
// Winston Logger Configuration
// =============================================================================
// Centralized logging utility for consistent log formatting and output.
// Supports different log levels and formats for development vs production.
// =============================================================================

const winston = require('winston');

// -----------------------------------------------------------------------------
// Log Levels
// -----------------------------------------------------------------------------
// error: 0 - Errors that need immediate attention
// warn:  1 - Warning conditions
// info:  2 - Informational messages
// http:  3 - HTTP request logs
// debug: 4 - Debug information
// -----------------------------------------------------------------------------

// Determine log level based on environment
const level = () => {
  const env = process.env.NODE_ENV || 'development';
  return env === 'development' ? 'debug' : 'info';
};

// -----------------------------------------------------------------------------
// Custom Log Format
// -----------------------------------------------------------------------------

/**
 * Custom format that includes timestamp, level, and message.
 * In development, includes colorized output for readability.
 */
const customFormat = winston.format.combine(
  // Add timestamp to all logs
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  
  // Add error stack traces
  winston.format.errors({ stack: true }),
  
  // Custom print format
  winston.format.printf(({ level, message, timestamp, stack, ...metadata }) => {
    // Base log message
    let log = `${timestamp} [${level.toUpperCase()}]: ${message}`;
    
    // Add stack trace for errors
    if (stack) {
      log += `\n${stack}`;
    }
    
    // Add any additional metadata
    if (Object.keys(metadata).length > 0) {
      log += ` ${JSON.stringify(metadata)}`;
    }
    
    return log;
  })
);

// -----------------------------------------------------------------------------
// Development Format (with colors)
// -----------------------------------------------------------------------------
const developmentFormat = winston.format.combine(
  winston.format.colorize({ all: true }),
  customFormat
);

// -----------------------------------------------------------------------------
// Production Format (JSON for log aggregation)
// -----------------------------------------------------------------------------
const productionFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  winston.format.json()
);

// -----------------------------------------------------------------------------
// Create Logger Instance
// -----------------------------------------------------------------------------
const logger = winston.createLogger({
  level: level(),
  format: process.env.NODE_ENV === 'production' ? productionFormat : customFormat,
  transports: [
    // Console output (always enabled)
    new winston.transports.Console({
      format: process.env.NODE_ENV === 'development' ? developmentFormat : productionFormat
    })
  ],
  // Don't exit on handled exceptions
  exitOnError: false
});

// -----------------------------------------------------------------------------
// Add File Transport in Production
// -----------------------------------------------------------------------------
if (process.env.NODE_ENV === 'production') {
  // Error logs go to separate file
  logger.add(new winston.transports.File({
    filename: 'logs/error.log',
    level: 'error',
    maxsize: 5242880, // 5MB
    maxFiles: 5
  }));
  
  // All logs go to combined file
  logger.add(new winston.transports.File({
    filename: 'logs/combined.log',
    maxsize: 5242880, // 5MB
    maxFiles: 5
  }));
}

// -----------------------------------------------------------------------------
// Stream for Morgan (HTTP request logging)
// -----------------------------------------------------------------------------
logger.stream = {
  write: (message) => {
    logger.http(message.trim());
  }
};

module.exports = logger;

