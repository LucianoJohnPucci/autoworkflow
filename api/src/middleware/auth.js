// =============================================================================
// Authentication Middleware
// =============================================================================
// Handles API key authentication for securing endpoints.
// Supports both required and optional authentication modes.
// =============================================================================

const logger = require('../utils/logger');

// -----------------------------------------------------------------------------
// API Key Authentication (Required)
// -----------------------------------------------------------------------------

/**
 * Middleware that requires a valid API key.
 * Checks for API key in X-API-Key header.
 * Returns 401 if missing, 403 if invalid.
 * 
 * Usage: app.use('/api/protected', apiKeyAuth, protectedRoutes);
 */
const apiKeyAuth = (req, res, next) => {
  // Get API key from environment
  const validApiKey = process.env.API_KEY;
  
  // If no API key is configured, skip auth (development mode warning)
  if (!validApiKey) {
    logger.warn('API_KEY not configured - authentication disabled!');
    return next();
  }
  
  // Get API key from request header
  const providedKey = req.headers['x-api-key'];
  
  // Check if API key was provided
  if (!providedKey) {
    logger.warn(`Unauthorized request to ${req.originalUrl} - No API key provided`);
    return res.status(401).json({
      error: 'Unauthorized',
      message: 'API key required. Include X-API-Key header in your request.'
    });
  }
  
  // Validate the API key (constant-time comparison to prevent timing attacks)
  if (!secureCompare(providedKey, validApiKey)) {
    logger.warn(`Forbidden request to ${req.originalUrl} - Invalid API key`);
    return res.status(403).json({
      error: 'Forbidden',
      message: 'Invalid API key'
    });
  }
  
  // API key is valid, proceed to next middleware
  next();
};

// -----------------------------------------------------------------------------
// Optional API Key Authentication
// -----------------------------------------------------------------------------

/**
 * Middleware that accepts but doesn't require API key.
 * Useful for webhooks that may or may not be authenticated.
 * Sets req.authenticated = true/false based on valid key presence.
 * 
 * Usage: app.use('/api/webhooks', optionalApiKeyAuth, webhookRoutes);
 */
const optionalApiKeyAuth = (req, res, next) => {
  // Get API key from environment
  const validApiKey = process.env.API_KEY;
  
  // Get API key from request header
  const providedKey = req.headers['x-api-key'];
  
  // Default to not authenticated
  req.authenticated = false;
  
  // If API key provided and valid, mark as authenticated
  if (providedKey && validApiKey && secureCompare(providedKey, validApiKey)) {
    req.authenticated = true;
    logger.debug(`Authenticated webhook request to ${req.originalUrl}`);
  }
  
  // Always proceed to next middleware
  next();
};

// -----------------------------------------------------------------------------
// Utility: Secure String Comparison
// -----------------------------------------------------------------------------

/**
 * Performs constant-time string comparison to prevent timing attacks.
 * Returns true if strings are equal, false otherwise.
 * 
 * @param {string} a - First string to compare
 * @param {string} b - Second string to compare
 * @returns {boolean} - True if strings are equal
 */
function secureCompare(a, b) {
  // Ensure both are strings
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  
  // Use Buffer comparison for constant-time operation
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  
  // If lengths differ, still do comparison to maintain constant time
  if (bufA.length !== bufB.length) {
    // Compare against self to maintain timing
    Buffer.from(a).compare(Buffer.from(a));
    return false;
  }
  
  // Constant-time comparison
  return bufA.compare(bufB) === 0;
}

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------
module.exports = {
  apiKeyAuth,
  optionalApiKeyAuth
};

