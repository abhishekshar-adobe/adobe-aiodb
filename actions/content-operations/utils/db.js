/*
 * Database utility module
 * Handles all database operations for content-operations action
 */

const fetch = require('node-fetch');

/**
 * Save initial operation data to database
 * @param {Object} data - Operation data to save
 * @param {string} data.assetId - Asset identifier
 * @param {string} data.eventType - Event type (publish/update/delete)
 * @param {string} data.url - AEM asset URL
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Database response with operation ID
 */
async function saveOperationToDb(data, logger) {
  const dbUrl = process.env.DB_API_URL;

  if (!dbUrl) {
    throw new Error('DB_API_URL environment variable not configured');
  }

  const payload = {
    assetId: data.assetId,
    eventType: data.eventType,
    url: data.url,
    status: 'in_progress',
    createdAt: new Date().toISOString(),
  };

  logger.info(`Saving operation to database: ${JSON.stringify(payload)}`);

  const response = await fetch(`${dbUrl}/operations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.DB_API_TOKEN || ''}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      `Database save failed with status ${response.status}: ${await response.text()}`
    );
  }

  const result = await response.json();
  logger.info(`Operation saved with ID: ${result.operationId}`);

  return result;
}

/**
 * Update operation status in database
 * @param {string} operationId - Operation identifier
 * @param {Object} updates - Fields to update
 * @param {string} updates.status - Operation status (completed/failed)
 * @param {Object} [updates.metadata] - Additional metadata
 * @param {string} [updates.error] - Error message if failed
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Updated operation data
 */
async function updateOperationStatus(operationId, updates, logger) {
  const dbUrl = process.env.DB_API_URL;

  if (!dbUrl) {
    throw new Error('DB_API_URL environment variable not configured');
  }

  const payload = {
    ...updates,
    updatedAt: new Date().toISOString(),
  };

  logger.info(`Updating operation ${operationId}: ${JSON.stringify(payload)}`);

  const response = await fetch(`${dbUrl}/operations/${operationId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.DB_API_TOKEN || ''}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      `Database update failed with status ${response.status}: ${await response.text()}`
    );
  }

  const result = await response.json();
  logger.info(`Operation ${operationId} updated successfully`);

  return result;
}

/**
 * Get operation by ID from database
 * @param {string} operationId - Operation identifier
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Operation data
 */
async function getOperationById(operationId, logger) {
  const dbUrl = process.env.DB_API_URL;

  if (!dbUrl) {
    throw new Error('DB_API_URL environment variable not configured');
  }

  logger.info(`Fetching operation ${operationId} from database`);

  const response = await fetch(`${dbUrl}/operations/${operationId}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${process.env.DB_API_TOKEN || ''}`,
    },
  });

  if (!response.ok) {
    throw new Error(
      `Database fetch failed with status ${response.status}: ${await response.text()}`
    );
  }

  return response.json();
}

module.exports = {
  saveOperationToDb,
  updateOperationStatus,
  getOperationById,
};
