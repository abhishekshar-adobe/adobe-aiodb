/*
 * Content Events Process Action
 *
 * Processes pending content events from the database:
 * 1. Fetches pending events from content_events collection
 * 2. Gets IMS token for authentication
 * 3. Fetches asset details and concept tree from AEM
 * 4. Indexes/updates/deletes in Elasticsearch based on action type
 * 5. Updates event status in database
 */

const { Core } = require('@adobe/aio-sdk');
const { errorResponse, stringParameters } = require('../utils');
const { ACTION, STATUS } = require('../../lib/constants');
const { getCachedImsToken } = require('../../lib/ims-auth');
const { getPendingEvents, updateEventStatus } = require('../../lib/db-client');
const { fetchCompleteAssetInfo } = require('../../lib/aem-client');
const { processDocumentByAction } = require('../../lib/es-client');

/**
 * Process a single event
 * @param {Object} event - Event to process
 * @param {string} accessToken - IMS access token
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Processing result
 */
async function processSingleEvent(event, accessToken, logger) {
  const eventId = event.id || event._id;
  logger.info(`Processing event ${eventId}: ${event.type} - ${event.url}`);

  try {
    // Step 1: Fetch complete asset information from AEM
    const assetInfo = await fetchCompleteAssetInfo(event.url, accessToken, logger);

    // Step 2: Process in Elasticsearch based on action type
    const action = event.type || event.action || ACTION.PUBLISH;
    const esResult = await processDocumentByAction(action, assetInfo, logger);

    // Step 3: Update event status to SUCCESS
    await updateEventStatus(
      eventId,
      STATUS.SUCCESS,
      {
        elasticsearchResult: esResult.result,
        elasticsearchId: esResult._id,
        elasticsearchVersion: esResult._version,
      },
      logger
    );

    logger.info(`Event ${eventId} processed successfully`);

    return {
      eventId,
      status: STATUS.SUCCESS,
      action,
      elasticsearchResult: esResult.result,
    };
  } catch (error) {
    logger.error(`Failed to process event ${eventId}: ${error.message}`);

    // Update event status to FAILED with error details
    try {
      await updateEventStatus(
        eventId,
        STATUS.FAILED,
        {
          error: error.message,
          errorStack: error.stack,
        },
        logger
      );
    } catch (updateError) {
      logger.error(`Failed to update error status for event ${eventId}: ${updateError.message}`);
    }

    return {
      eventId,
      status: STATUS.FAILED,
      error: error.message,
    };
  }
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

    // Step 1: Get IMS access token
    let accessToken;
    try {
      accessToken = await getCachedImsToken(logger);
      logger.info('IMS access token obtained successfully');
    } catch (error) {
      logger.error(`Failed to get IMS token: ${error.message}`);
      return errorResponse(500, `Failed to authenticate with IMS: ${error.message}`, logger);
    }

    // Step 2: Fetch pending events from database
    let pendingEvents;
    try {
      pendingEvents = await getPendingEvents(logger);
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

    // Step 3: Process each event
    logger.info(`Starting to process ${pendingEvents.length} events`);
    const results = await Promise.allSettled(
      pendingEvents.map((event) => processSingleEvent(event, accessToken, logger))
    );

    // Step 4: Aggregate results
    const processed = results.map((r) => (r.status === 'fulfilled' ? r.value : r.reason));
    const succeeded = processed.filter((r) => r.status === STATUS.SUCCESS).length;
    const failed = processed.filter((r) => r.status === STATUS.FAILED).length;

    logger.info(`Processing completed: ${succeeded} succeeded, ${failed} failed`);

    // Return summary response
    const response = {
      statusCode: 200,
      body: {
        success: true,
        message: 'Event processing completed',
        summary: {
          total: pendingEvents.length,
          processed: processed.length,
          succeeded,
          failed,
        },
        results: processed,
        timestamp: new Date().toISOString(),
      },
    };

    logger.info('Content-Events-Process action completed successfully');
    return response;
  } catch (error) {
    logger.error(`Unexpected error in content-events-process: ${error.message}`, error);
    return errorResponse(500, 'Internal server error', logger);
  }
}

exports.main = main;
