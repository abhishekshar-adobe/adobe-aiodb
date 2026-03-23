/*
 * Content Sync Action (Cron)
 *
 * Designed to be triggered on a schedule (cron). Processes pending content events
 * from the database with deduplication and optimistic locking to prevent duplicate work.
 *
 * Processing flow per run:
 * 1. Fetch pending events grouped/deduplicated by URL  (latest createdAt per URL wins)
 * 2. Mark selected events as "in-process" so concurrent runs skip them
 * 3. Obtain IMS access token
 * 4. For each event:
 *    a. Fetch complete asset data from AEM
 *    b. Transform data via mapper (placeholder)
 *    c. Call Elasticsearch (add / update / delete) based on action type
 *    d. Update DB record: SUCCESS or FAILED + which step failed (AEM/MAPPER/ES/DB)
 * 5. Return aggregated summary
 */

const { Core } = require('@adobe/aio-sdk');
const { errorResponse, stringParameters } = require('../utils');
const { ACTION, STATUS } = require('../../lib/constants');
const { getCachedImsToken } = require('../../lib/ims-auth');
const {
  createDbConnection,
  getPendingEventsGroupedByUrl,
  markEventsInProcess,
  updateEventStatus,
} = require('../../lib/db-client');
const { fetchCompleteAssetInfo } = require('../../lib/aem-client');
const { processDocumentByAction } = require('../../lib/es-client');
const { transformAemData } = require('../../lib/mapper');

/**
 * Process a single event through the full AEM → Mapper → ES → DB pipeline.
 *
 * Each step failure is caught individually so the DB record always gets updated
 * with the exact step that broke.
 *
 * @param {Object} event        - Event record from the database
 * @param {Object} collection   - MongoDB collection from createDbConnection
 * @param {string} accessToken  - IMS bearer token
 * @param {Object} logger       - Logger instance
 * @returns {Promise<{eventId: string, status: string, action: string, error?: string}>}
 */
async function processSingleEvent(event, collection, accessToken, logger) {
  const eventId = event.id || event._id;
  const action = event.type || event.actionType || event.action || ACTION.PUBLISH;

  logger.info(`Processing event ${eventId}: action=${action} url=${event.url}`);

  // ── Step A: Fetch from AEM ────────────────────────────────────────────────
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
      {
        failedStep: 'AEM',
        errorMessage: error.message,
      },
      logger
    );
    return { eventId, status: STATUS.FAILED, action, failedStep: 'AEM', error: error.message };
  }

  // ── Step B: Transform via mapper ─────────────────────────────────────────
  let mappedData;
  try {
    mappedData = transformAemData(assetInfo, action);
    logger.info(`Event ${eventId}: mapper transform succeeded`);
  } catch (error) {
    logger.error(`Event ${eventId}: mapper transform failed — ${error.message}`);
    await safeUpdateStatus(
      collection,
      eventId,
      STATUS.FAILED,
      {
        failedStep: 'MAPPER',
        errorMessage: error.message,
      },
      logger
    );
    return { eventId, status: STATUS.FAILED, action, failedStep: 'MAPPER', error: error.message };
  }

  // ── Step C: Elasticsearch operation ──────────────────────────────────────
  let esResult;
  try {
    esResult = await processDocumentByAction(action, mappedData, logger);
    logger.info(`Event ${eventId}: ES operation succeeded — ${esResult.result}`);
  } catch (error) {
    logger.error(`Event ${eventId}: ES operation failed — ${error.message}`);
    await safeUpdateStatus(
      collection,
      eventId,
      STATUS.FAILED,
      {
        failedStep: 'ES',
        errorMessage: error.message,
      },
      logger
    );
    return { eventId, status: STATUS.FAILED, action, failedStep: 'ES', error: error.message };
  }

  // ── Step D: Update DB to SUCCESS ──────────────────────────────────────────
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
    // DB update failure is a DB step error; ES work already completed
    logger.error(`Event ${eventId}: DB status update failed — ${error.message}`);
    await safeUpdateStatus(
      collection,
      eventId,
      STATUS.FAILED,
      {
        failedStep: 'DB',
        errorMessage: error.message,
      },
      logger
    );
    return { eventId, status: STATUS.FAILED, action, failedStep: 'DB', error: error.message };
  }

  return { eventId, status: STATUS.SUCCESS, action };
}

/**
 * Best-effort DB status update used when a processing step fails.
 * Swallows errors so a DB write failure never hides the original error.
 *
 * @param {Object} collection
 * @param {string} eventId
 * @param {string} status
 * @param {Object} data
 * @param {Object} logger
 */
async function safeUpdateStatus(collection, eventId, status, data, logger) {
  try {
    await updateEventStatus(collection, eventId, status, data, logger);
  } catch (err) {
    logger.warn(`Event ${eventId}: could not persist status ${status} — ${err.message}`);
  }
}

/**
 * Main action handler — entry point for Adobe I/O Runtime.
 *
 * @param {Object} params - Runtime parameters (env vars injected here in App Builder)
 * @returns {Promise<{statusCode: number, body: Object}>}
 */
async function main(params) {
  const logger = Core.Logger('content-sync', { level: params.LOG_LEVEL || 'info' });

  try {
    logger.info(`Content-Sync action invoked — ${stringParameters(params)}`);

    // ── 1. Open DB connection (shared for entire action run) ──────────────────
    let dbConn;
    try {
      dbConn = await createDbConnection(logger);
    } catch (error) {
      logger.error(`Failed to open DB connection: ${error.message}`);
      return errorResponse(500, `Failed to open DB connection: ${error.message}`, logger);
    }

    try {
      // ── 2. Fetch deduplicated pending events ───────────────────────────────
      let pendingEvents;
      try {
        pendingEvents = await getPendingEventsGroupedByUrl(dbConn.collection, logger);
        logger.info(`${pendingEvents.length} unique URL(s) pending for processing`);
      } catch (error) {
        logger.error(`Failed to fetch pending events: ${error.message}`);
        return errorResponse(500, `Failed to fetch pending events: ${error.message}`, logger);
      }

      if (pendingEvents.length === 0) {
        logger.info('No pending events — exiting early');
        return {
          statusCode: 200,
          body: {
            success: true,
            message: 'No pending events to process',
            summary: { total: 0, processed: 0, succeeded: 0, failed: 0 },
          },
        };
      }

      // ── 3. Obtain IMS token (before locking so we don't hold a lock on auth fail) ──
      let accessToken;
      try {
        accessToken = await getCachedImsToken(logger);
        logger.info('IMS access token obtained');
      } catch (error) {
        logger.error(`Failed to obtain IMS token: ${error.message}`);
        return errorResponse(500, `IMS authentication failed: ${error.message}`, logger);
      }

      // ── 4. Mark selected events as in-process (optimistic lock) ─────────────
      const eventIds = pendingEvents.map((e) => e.id || e._id);
      try {
        await markEventsInProcess(dbConn.collection, eventIds, logger);
      } catch (error) {
        // Non-fatal: log and continue; worst case is a duplicate run
        logger.warn(`Could not mark events in-process: ${error.message}`);
      }

      // ── 5. Process each event (errors handled per-event, never abort batch) ──
      logger.info(`Starting processing of ${pendingEvents.length} event(s)`);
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

      logger.info(
        `Content-Sync completed — total: ${pendingEvents.length}, succeeded: ${succeeded}, failed: ${failed}`
      );

      // ── 6. Return summary ──────────────────────────────────────────────────
      return {
        statusCode: 200,
        body: {
          success: true,
          message: 'Content sync completed',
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
    logger.error(`Unexpected error in content-sync: ${error.message}`, error);
    return errorResponse(500, 'Internal server error', logger);
  }
}

exports.main = main;
