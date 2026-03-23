/*
 * Content Events Process Action
 *
 * Processes pending content events from the database:
 * 1. Fetches pending events (status=pending) from content_events collection
 * 2. Gets IMS token for AEM authentication
 * 3. For each event: fetches AEM asset + concept tree, maps via mapAemToEs, calls ES
 * 4. Updates event status (SUCCESS / FAILED + which step failed) in database
 */

const { Core } = require('@adobe/aio-sdk');
const { errorResponse, stringParameters } = require('../utils');
const { ACTION, STATUS } = require('../../lib/constants');
const { getCachedImsToken } = require('../../lib/ims-auth');
const { createDbConnection, getPendingEvents, updateEventStatus } = require('../../lib/db-client');
const { fetchCompleteAssetInfo } = require('../../lib/aem-client');
const { indexDocument, updateDocument, deleteDocument } = require('../../lib/es-client');
const { mapAemToEs } = require('../../lib/aem-to-es');

/**
 * Route a mapped ES document to the correct Elasticsearch operation.
 * @param {string} action     - ACTION.PUBLISH | ACTION.UPDATE | ACTION.DELETE
 * @param {Object} esDoc      - Document produced by mapAemToEs
 * @param {Object} aemDetails - Raw AEM asset details (used for delete ID only)
 * @param {Object} logger
 * @returns {Promise<Object>} ES operation result
 */
async function routeToEs(action, esDoc, aemDetails, logger) {
  const normalizedAction = action.toLowerCase();

  if (normalizedAction === ACTION.PUBLISH) {
    return indexDocument(esDoc, logger);
  }

  if (normalizedAction === ACTION.UPDATE) {
    return updateDocument(esDoc, logger);
  }

  if (normalizedAction === ACTION.DELETE) {
    const docId = aemDetails?.id || aemDetails?.path;
    if (!docId) {
      throw new Error('Cannot delete: document ID not found in AEM asset details');
    }
    return deleteDocument(docId, logger);
  }

  throw new Error(`Unsupported action type: "${action}". Supported: publish, update, delete`);
}

/**
 * Best-effort status update — swallows errors so a DB write failure never
 * hides the original processing error.
 */
async function safeUpdateStatus(collection, eventId, status, data, logger) {
  try {
    await updateEventStatus(collection, eventId, status, data, logger);
  } catch (err) {
    logger.warn(`Event ${eventId}: could not persist status "${status}" — ${err.message}`);
  }
}

/**
 * Process a single event through the full AEM → Mapper → ES → DB pipeline.
 * Each step has its own try/catch so the DB record always captures which step failed.
 *
 * @param {Object} event       - Event document from the database
 * @param {Object} collection  - MongoDB collection from createDbConnection
 * @param {string} accessToken - IMS access token
 * @param {Object} logger
 * @returns {Promise<Object>} { eventId, status, action, failedStep?, error? }
 */
async function processSingleEvent(event, collection, accessToken, logger) {
  const eventId = event.id || event._id;
  const action = event.type || event.action || ACTION.PUBLISH;

  logger.info(`Processing event ${eventId}: action=${action} url=${event.url}`);

  // Step 1: Fetch AEM asset details + concept tree
  let assetInfo;
  try {
    assetInfo = await fetchCompleteAssetInfo(event.url, accessToken, logger);
    logger.info(`Event ${eventId}: AEM fetch succeeded`);
  } catch (error) {
    logger.error(`Event ${eventId}: AEM fetch failed — ${error.message}`);
    await safeUpdateStatus(
      collection,
      eventId,
      STATUS.FAILED,
      { failedStep: 'AEM', error: error.message },
      logger
    );
    return { eventId, status: STATUS.FAILED, action, failedStep: 'AEM', error: error.message };
  }

  // Step 2: Map AEM data to Elasticsearch document shape
  let esDoc;
  try {
    esDoc = mapAemToEs(assetInfo.details, assetInfo.conceptTree);
    logger.info(`Event ${eventId}: mapper transform succeeded`);
  } catch (error) {
    logger.error(`Event ${eventId}: mapper failed — ${error.message}`);
    await safeUpdateStatus(
      collection,
      eventId,
      STATUS.FAILED,
      { failedStep: 'MAPPER', error: error.message },
      logger
    );
    return { eventId, status: STATUS.FAILED, action, failedStep: 'MAPPER', error: error.message };
  }

  // Step 3: Call Elasticsearch (index / update / delete) based on action type
  let esResult;
  try {
    esResult = await routeToEs(action, esDoc, assetInfo.details, logger);
    logger.info(`Event ${eventId}: ES operation succeeded — ${esResult.result}`);
  } catch (error) {
    logger.error(`Event ${eventId}: ES operation failed — ${error.message}`);
    await safeUpdateStatus(
      collection,
      eventId,
      STATUS.FAILED,
      { failedStep: 'ES', error: error.message },
      logger
    );
    return { eventId, status: STATUS.FAILED, action, failedStep: 'ES', error: error.message };
  }

  // Step 4: Persist SUCCESS status to database
  try {
    await updateEventStatus(
      collection,
      eventId,
      STATUS.SUCCESS,
      {
        elasticsearchResult: esResult.result,
        elasticsearchId: esResult._id,
        elasticsearchVersion: esResult._version,
      },
      logger
    );
    logger.info(`Event ${eventId}: status updated to SUCCESS`);
  } catch (error) {
    logger.error(`Event ${eventId}: DB status update failed — ${error.message}`);
    await safeUpdateStatus(
      collection,
      eventId,
      STATUS.FAILED,
      { failedStep: 'DB', error: error.message },
      logger
    );
    return { eventId, status: STATUS.FAILED, action, failedStep: 'DB', error: error.message };
  }

  return { eventId, status: STATUS.SUCCESS, action, elasticsearchResult: esResult.result };
}

/**
 * Main action handler
 * @param {Object} params - Action parameters
 * @returns {Promise<Object>} Response with statusCode and body
 */
async function main(params) {
  const logger = Core.Logger('content-events-process', { level: params.LOG_LEVEL || 'info' });

  try {
    logger.info(`Content-Events-Process action invoked with params: ${stringParameters(params)}`);

    // Step 1: Open DB connection (shared for entire action run)
    let dbConn;
    try {
      dbConn = await createDbConnection(logger);
    } catch (error) {
      logger.error(`Failed to open DB connection: ${error.message}`);
      return errorResponse(500, `Failed to open DB connection: ${error.message}`, logger);
    }

    try {
      // Step 2: Get IMS access token
      let accessToken;
      try {
        accessToken = await getCachedImsToken(logger);
        logger.info('IMS access token obtained successfully');
      } catch (error) {
        logger.error(`Failed to get IMS token: ${error.message}`);
        return errorResponse(500, `Failed to authenticate with IMS: ${error.message}`, logger);
      }

      // Step 3: Fetch pending events from database
      let pendingEvents;
      try {
        pendingEvents = await getPendingEvents(dbConn.collection, logger);
        logger.info(`Found ${pendingEvents.length} pending events to process`);

        if (pendingEvents.length === 0) {
          return {
            statusCode: 200,
            body: {
              success: true,
              message: 'No pending events to process',
              processed: 0,
              succeeded: 0,
              failed: 0,
            },
          };
        }
      } catch (error) {
        logger.error(`Failed to fetch pending events: ${error.message}`);
        return errorResponse(500, `Failed to fetch pending events: ${error.message}`, logger);
      }

      // Process each event — errors are caught per-event, never abort the batch
      logger.info(`Starting to process ${pendingEvents.length} events`);
      const settled = await Promise.allSettled(
        pendingEvents.map((event) =>
          processSingleEvent(event, dbConn.collection, accessToken, logger)
        )
      );

      const results = settled.map((r) =>
        r.status === 'fulfilled' ? r.value : { status: STATUS.FAILED, error: r.reason?.message }
      );
      const succeeded = results.filter((r) => r.status === STATUS.SUCCESS).length;
      const failed = results.filter((r) => r.status === STATUS.FAILED).length;

      logger.info(`Processing completed: ${succeeded} succeeded, ${failed} failed`);

      return {
        statusCode: 200,
        body: {
          success: true,
          message: 'Event processing completed',
          summary: {
            total: pendingEvents.length,
            processed: results.length,
            succeeded,
            failed,
          },
          results,
          timestamp: new Date().toISOString(),
        },
      };
    } finally {
      await dbConn.close();
      logger.info('DB connection closed');
    }
  } catch (error) {
    logger.error(`Unexpected error in content-events-process: ${error.message}`, error);
    return errorResponse(500, 'Internal server error', logger);
  }
}

exports.main = main;
