/*
 * Database Client Utility
 * Handles database operations for content events
 */

const fetch = require('node-fetch');
const { STATUS } = require('./constants');

/**
 * Get pending events from database
 * @param {Object} logger - Logger instance
 * @returns {Promise<Array>} Array of pending events
 */
async function getPendingEvents(logger) {
  const dbUrl = process.env.DB_API_URL;
  const collection = process.env.CONTENT_EVENTS_COLLECTION || 'content_events';

  if (!dbUrl) {
    throw new Error('DB_API_URL must be configured');
  }

  logger.info(`Fetching pending events from collection: ${collection}`);

  const queryParams = new URLSearchParams({
    status: STATUS.PENDING,
    limit: process.env.BATCH_SIZE || '100',
  });

  const response = await fetch(`${dbUrl}/${collection}?${queryParams.toString()}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${process.env.DB_API_TOKEN || ''}`,
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Database query failed with status ${response.status}: ${errorText}`);
  }

  const result = await response.json();
  const events = result.data || result.results || result;
  logger.info(`Found ${events.length} pending events`);

  return Array.isArray(events) ? events : [];
}

/**
 * Update event status in database
 * @param {string} eventId - Event identifier
 * @param {string} status - New status (SUCCESS or FAILED)
 * @param {Object} [data] - Additional data to store
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Update result
 */
async function updateEventStatus(eventId, status, data, logger) {
  const dbUrl = process.env.DB_API_URL;
  const collection = process.env.CONTENT_EVENTS_COLLECTION || 'content_events';

  if (!dbUrl) {
    throw new Error('DB_API_URL must be configured');
  }

  logger.info(`Updating event ${eventId} status to: ${status}`);

  const payload = {
    status,
    processedAt: new Date().toISOString(),
    ...data,
  };

  const response = await fetch(`${dbUrl}/${collection}/${eventId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${process.env.DB_API_TOKEN || ''}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Database update failed with status ${response.status}: ${errorText}`);
  }

  const result = await response.json();
  logger.info(`Event ${eventId} updated successfully`);

  return result;
}

/**
 * Update multiple events in batch
 * @param {Array} updates - Array of {eventId, status, data} objects
 * @param {Object} logger - Logger instance
 * @returns {Promise<Array>} Array of results
 */
async function batchUpdateEvents(updates, logger) {
  logger.info(`Batch updating ${updates.length} events`);

  const results = await Promise.allSettled(
    updates.map((update) => updateEventStatus(update.eventId, update.status, update.data, logger))
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.filter((r) => r.status === 'rejected').length;

  logger.info(`Batch update completed: ${succeeded} succeeded, ${failed} failed`);

  return results;
}

module.exports = {
  getPendingEvents,
  updateEventStatus,
  batchUpdateEvents,
};
