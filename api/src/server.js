// =============================================================================
// Server Entry Point
// =============================================================================
// This file initializes the server and handles graceful shutdown.
// All Express configuration is in app.js for better testability.
// =============================================================================

const app = require('./app');
const logger = require('./utils/logger');
const mongoService = require('./services/mongoService');

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------
const PORT = process.env.PORT || 3000;

// -----------------------------------------------------------------------------
// Server Startup
// -----------------------------------------------------------------------------

/**
 * Starts the server after connecting to required services.
 * Ensures MongoDB is connected before accepting requests.
 */
async function startServer() {
  try {
    // Connect to MongoDB first
    logger.info('Connecting to MongoDB...');
    await mongoService.connect();
    logger.info('MongoDB connected successfully');

    // Start Express server
    const server = app.listen(PORT, () => {
      logger.info(`API Gateway running on port ${PORT}`);
      logger.info(`Health check: http://localhost:${PORT}/health`);
      logger.info(`API docs: http://localhost:${PORT}/api`);
    });

    // -----------------------------------------------------------------------------
    // Graceful Shutdown Handlers
    // -----------------------------------------------------------------------------

    /**
     * Handles graceful shutdown on SIGTERM/SIGINT.
     * Closes server connections and database before exiting.
     */
    const gracefulShutdown = async (signal) => {
      logger.info(`${signal} received. Starting graceful shutdown...`);

      // Stop accepting new connections
      server.close(async () => {
        logger.info('HTTP server closed');

        try {
          // Close MongoDB connection
          await mongoService.disconnect();
          logger.info('MongoDB connection closed');

          logger.info('Graceful shutdown completed');
          process.exit(0);
        } catch (error) {
          logger.error('Error during shutdown:', error);
          process.exit(1);
        }
      });

      // Force exit if graceful shutdown takes too long (30 seconds)
      setTimeout(() => {
        logger.error('Forced shutdown due to timeout');
        process.exit(1);
      }, 30000);
    };

    // Register shutdown handlers
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));

    // Handle uncaught errors
    process.on('uncaughtException', (error) => {
      logger.error('Uncaught Exception:', error);
      gracefulShutdown('UNCAUGHT_EXCEPTION');
    });

    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
    });

  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Start the server
startServer();

