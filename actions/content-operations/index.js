/*
 * Content Operations Action
 *
 * Orchestrates the flow:
 * 1. Validate and save operation to database
 * 2. Fetch asset details from AEM
 * 3. Process document in Elasticsearch (index/update/delete)
 * 4. Update operation status in database
 */

const { Core } = require('@adobe/aio-sdk');
const { errorResponse, stringParameters } = require('../utils');
const { validateParams, sanitizeParams } = require('./utils/validation');
const { saveOperationToDb, updateOperationStatus } = require('./utils/db');
const { fetchAssetDetails, transformAssetForElasticsearch } = require('./utils/aem');
const { processDocumentByEventType } = require('./utils/elasticsearch');

/**
 * Main action handler
 * @param {Object} params - Action parameters
 * @param {string} params.assetId - Asset identifier
 * @param {string} params.url - AEM asset URL
 * @param {string} params.eventType - Event type (publish/update/delete)
 * @param {Object} [params.metadata] - Additional metadata
 * @returns {Promise<Object>} Response with statusCode and body
 */
async function main(params) {
  const logger = Core.Logger('content-operations', { level: params.LOG_LEVEL || 'info' });

  try {
    logger.info(`Content-Operations action invoked with params: ${stringParameters(params)}`);

    // Step 1: Validate input parameters
    const sanitized = sanitizeParams(params);
    const validation = validateParams(sanitized);

    if (!validation.isValid) {
      logger.error(`Validation failed: ${validation.errors.join(', ')}`);
      return errorResponse(400, `Validation errors: ${validation.errors.join(', ')}`, logger);
    }

    logger.info('Input validation passed');

    // Step 2: Save initial operation to database
    let operationId;
    try {
      const dbResult = await saveOperationToDb(sanitized, logger);
      operationId = dbResult.operationId;
      logger.info(`Operation saved with ID: ${operationId}`);
    } catch (error) {
      logger.error(`Database save failed: ${error.message}`);
      return errorResponse(500, `Failed to save operation: ${error.message}`, logger);
    }

    // Step 3: Fetch asset details from AEM
    let assetData;
    try {
      assetData = await fetchAssetDetails(sanitized.url, logger);
      logger.info('Asset details fetched successfully from AEM');
    } catch (error) {
      logger.error(`AEM fetch failed: ${error.message}`);
      await updateOperationStatus(
        operationId,
        {
          status: 'failed',
          error: `AEM fetch error: ${error.message}`,
        },
        logger
      );
      return errorResponse(502, `Failed to fetch asset from AEM: ${error.message}`, logger);
    }

    // Step 4: Transform asset data for Elasticsearch
    const transformedData = transformAssetForElasticsearch(assetData);
    logger.info(`Asset transformed for indexing: ${transformedData.id}`);

    // Step 5: Process document in Elasticsearch based on event type
    let esResult;
    try {
      esResult = await processDocumentByEventType(sanitized.eventType, transformedData, logger);
      logger.info(`Elasticsearch operation completed: ${esResult.result || 'success'}`);
    } catch (error) {
      logger.error(`Elasticsearch operation failed: ${error.message}`);
      await updateOperationStatus(
        operationId,
        {
          status: 'failed',
          error: `Elasticsearch error: ${error.message}`,
        },
        logger
      );
      return errorResponse(502, `Elasticsearch operation failed: ${error.message}`, logger);
    }

    // Step 6: Update operation status to completed
    try {
      await updateOperationStatus(
        operationId,
        {
          status: 'completed',
          metadata: {
            assetId: transformedData.id,
            assetName: transformedData.name,
            elasticsearchResult: esResult.result,
            elasticsearchVersion: esResult._version,
          },
        },
        logger
      );
      logger.info('Operation status updated to completed');
    } catch (error) {
      logger.warn(`Failed to update operation status: ${error.message}`);
      // Don't fail the entire operation if status update fails
    }

    // Step 7: Return success response
    const response = {
      statusCode: 200,
      body: {
        success: true,
        operationId,
        assetId: transformedData.id,
        eventType: sanitized.eventType,
        message: `Content operation completed successfully`,
        details: {
          aemAsset: {
            id: transformedData.id,
            name: transformedData.name,
            path: transformedData.path,
          },
          elasticsearch: {
            result: esResult.result,
            id: esResult._id,
            version: esResult._version,
          },
        },
        timestamp: new Date().toISOString(),
      },
    };

    logger.info('Content-Operations action completed successfully');
    return response;
  } catch (error) {
    // Catch any unexpected errors
    logger.error(`Unexpected error in content-operations: ${error.message}`, error);
    return errorResponse(500, 'Internal server error', logger);
  }
}

exports.main = main;
