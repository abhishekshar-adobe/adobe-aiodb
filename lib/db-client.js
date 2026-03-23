/*
 * Database Client Utility
 * Handles database operations for content events using @adobe/aio-lib-db.
 *
 * Connection lifecycle: call createDbConnection() once per action invocation,
 * pass the returned collection to each operation function, and call close()
 * in a finally block when done.
 */

const dbLib = require('@adobe/aio-lib-db');
const { ObjectId } = require('bson');
const { STATUS } = require('./constants');
const { getCachedImsToken } = require('./ims-auth');

/**
 * Convert an event ID to a MongoDB ObjectId when possible,
 * or fall back to the raw string for non-ObjectId identifiers.
 * @private
 */
function toId(id) {
  if (id instanceof ObjectId) {
    return id;
  }
  try {
    // ObjectId must be a 24-char hex string
    return ObjectId.createFromHexString(String(id));
  } catch {
    return String(id);
  }
}

/**
 * Initialize a database connection using an IMS access token.
 *
 * The caller is responsible for calling close() when all operations are done.
 * Typically called once at the start of an action invocation.
 *
 * @param {Object} logger - Logger instance
 * @returns {Promise<{ collection: Object, close: Function }>}
 *   collection — MongoDB-compatible collection object (find, updateOne, insertOne, …)
 *   close      — async function to release the connection
 */
async function createDbConnection(logger) {
  const region = process.env.DB_REGION || 'apac';
  const collectionName = process.env.CONTENT_EVENTS_COLLECTION || 'content_events';

  logger.info(`Initializing DB connection — region: ${region}, collection: ${collectionName}`);

  const token = await getCachedImsToken(logger);
  const db = await dbLib.init({ token, region });
  const client = await db.connect();
  const collection = client.collection(collectionName);

  return {
    collection,
    close: () => client.close(),
  };
}

/**
 * Get pending events from the collection.
 * @param {Object} collection - MongoDB-compatible collection from createDbConnection
 * @param {Object} logger - Logger instance
 * @returns {Promise<Array>} Array of pending event documents
 */
async function getPendingEvents(collection, logger) {
  const batchSize = parseInt(process.env.BATCH_SIZE || '100', 10);
  logger.info('Fetching pending events from collection');

  const events = await collection.find({ status: STATUS.PENDING }).limit(batchSize).toArray();

  logger.info(`Found ${events.length} pending events`);
  return events;
}

/**
 * Update event status in the collection.
 * @param {Object} collection - MongoDB-compatible collection from createDbConnection
 * @param {string|ObjectId} eventId - Event _id
 * @param {string} status - New status value
 * @param {Object} [data] - Additional fields to merge into the update
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} MongoDB updateOne result
 */
async function updateEventStatus(collection, eventId, status, data, logger) {
  logger.info(`Updating event ${eventId} status to: ${status}`);

  const payload = {
    status,
    processedAt: new Date().toISOString(),
    ...data,
  };

  const result = await collection.updateOne({ _id: toId(eventId) }, { $set: payload });

  if (result.matchedCount === 0) {
    throw new Error(`Event ${eventId} not found`);
  }

  logger.info(`Event ${eventId} updated successfully`);
  return result;
}

/**
 * Update multiple events in batch using Promise.allSettled.
 * @param {Object} collection - MongoDB-compatible collection from createDbConnection
 * @param {Array<{ eventId: string, status: string, data?: Object }>} updates
 * @param {Object} logger - Logger instance
 * @returns {Promise<Array>} allSettled results array
 */
async function batchUpdateEvents(collection, updates, logger) {
  logger.info(`Batch updating ${updates.length} events`);

  const results = await Promise.allSettled(
    updates.map(({ eventId, status, data }) =>
      updateEventStatus(collection, eventId, status, data, logger)
    )
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.filter((r) => r.status === 'rejected').length;
  logger.info(`Batch update completed: ${succeeded} succeeded, ${failed} failed`);

  return results;
}

/**
 * Get pending events deduplicated by URL, keeping the latest createdAt per URL.
 * Calls getPendingEvents() internally, then deduplicates in-memory.
 * @param {Object} collection - MongoDB-compatible collection from createDbConnection
 * @param {Object} logger - Logger instance
 * @returns {Promise<Array>} Deduplicated array of latest pending events per URL
 */
async function getPendingEventsGroupedByUrl(collection, logger) {
  const allPending = await getPendingEvents(collection, logger);

  if (allPending.length === 0) {
    return [];
  }

  // Group by URL, keep record with the most recent createdAt / savedAt
  const urlMap = new Map();
  for (const event of allPending) {
    const url = event.url;
    if (!url) {
      continue;
    }

    const existing = urlMap.get(url);
    if (!existing) {
      urlMap.set(url, event);
    } else {
      const existingDate = new Date(existing.createdAt || existing.savedAt || 0);
      const eventDate = new Date(event.createdAt || event.savedAt || 0);
      if (eventDate > existingDate) {
        urlMap.set(url, event);
      }
    }
  }

  const deduplicated = Array.from(urlMap.values());
  logger.info(
    `Deduplicated ${allPending.length} pending events to ${deduplicated.length} unique URLs`
  );

  return deduplicated;
}

/**
 * Mark a list of events as in-process to prevent duplicate processing.
 * Uses Promise.allSettled so one failure does not block the rest.
 * @param {Object} collection - MongoDB-compatible collection from createDbConnection
 * @param {Array<string|ObjectId>} eventIds - IDs to lock
 * @param {Object} logger - Logger instance
 * @returns {Promise<Array>} allSettled results array
 */
async function markEventsInProcess(collection, eventIds, logger) {
  logger.info(`Marking ${eventIds.length} events as in-process`);

  const results = await Promise.allSettled(
    eventIds.map((id) =>
      updateEventStatus(
        collection,
        id,
        STATUS.IN_PROCESS,
        { lockedAt: new Date().toISOString() },
        logger
      )
    )
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.filter((r) => r.status === 'rejected').length;
  if (failed > 0) {
    logger.warn(`Failed to mark ${failed} event(s) as in-process; they may be double-processed`);
  }
  logger.info(`Marked ${succeeded}/${eventIds.length} events as in-process`);

  return results;
}

module.exports = {
  createDbConnection,
  getPendingEvents,
  getPendingEventsGroupedByUrl,
  markEventsInProcess,
  updateEventStatus,
  batchUpdateEvents,
};
