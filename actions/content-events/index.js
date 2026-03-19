/*
 * Content Events Action
 *
 * Receives AEM events and saves them to the content_events collection.
 * This action serves as the entry point for AEM webhook events.
 */

const { Core } = require('@adobe/aio-sdk');
const { errorResponse, stringParameters } = require('../utils');
const fetch = require('node-fetch');

/**
 * Validate event data
 * @param {Object} event - Event data
 * @returns {Object} Validation result { isValid, errors }
 */
function validateEvent(event) {
  const errors = [];

  if (!event.type) {
    errors.push('event.type is required');
  }

  if (!event.url) {
    errors.push('event.url is required');
  }

  if (event.url && !isValidUrl(event.url)) {
    errors.push('event.url must be a valid HTTP/HTTPS URL');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Validate URL format
 * @param {string} url - URL to validate
 * @returns {boolean} True if valid
 */
function isValidUrl(url) {
  try {
    const urlObj = new URL(url);
    return urlObj.protocol === 'http:' || urlObj.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Save event to database collection
 * @param {Object} eventData - Event data to save
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Database response
 */
async function saveEventToDb(eventData, logger) {
  const dbUrl = process.env.DB_API_URL;
  const collection = process.env.CONTENT_EVENTS_COLLECTION || 'content_events';

  if (!dbUrl) {
    throw new Error('DB_API_URL environment variable not configured');
  }

  const payload = {
    ...eventData,
    savedAt: new Date().toISOString(),
    status: 'received',
  };

  logger.info(`Saving event to collection ${collection}: ${JSON.stringify(payload)}`);

  const response = await fetch(`${dbUrl}/${collection}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.DB_API_TOKEN || ''}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Database save failed with status ${response.status}: ${errorText}`);
  }

  const result = await response.json();
  logger.info(`Event saved with ID: ${result.id || result._id}`);

  return result;
}

/**
 * Main action handler
 * @param {Object} params - Action parameters
 * @param {string} params.type - Event type
 * @param {string} params.url - Content URL
 * @param {Object} [params.payload] - Event payload
 * @param {Object} [params.metadata] - Additional metadata
 * @returns {Promise<Object>} Response with statusCode and body
 */
async function main(params) {
  const logger = Core.Logger('content-events', { level: params.LOG_LEVEL || 'info' });

  try {
    logger.info(`Content-Events action invoked with params: ${stringParameters(params)}`);

    // Extract event data from params
    const eventData = {
      type: params.type || params.eventType,
      url: params.url,
      payload: params.payload || {},
      metadata: params.metadata || {},
      source: params.source || 'aem',
      timestamp: params.timestamp || new Date().toISOString(),
    };

    // Validate event data
    const validation = validateEvent(eventData);
    if (!validation.isValid) {
      logger.error(`Validation failed: ${validation.errors.join(', ')}`);
      return errorResponse(400, `Validation errors: ${validation.errors.join(', ')}`, logger);
    }

    logger.info('Event validation passed');

    // Save event to database
    let dbResult;
    try {
      dbResult = await saveEventToDb(eventData, logger);
      logger.info('Event successfully saved to database');
    } catch (error) {
      logger.error(`Database save failed: ${error.message}`);
      return errorResponse(500, `Failed to save event: ${error.message}`, logger);
    }

    // Return success response
    const response = {
      statusCode: 200,
      body: {
        success: true,
        eventId: dbResult.id || dbResult._id,
        message: 'Event saved successfully',
        event: {
          type: eventData.type,
          url: eventData.url,
          timestamp: eventData.timestamp,
        },
      },
    };

    logger.info('Content-Events action completed successfully');
    return response;
  } catch (error) {
    logger.error(`Unexpected error in content-events: ${error.message}`, error);
    return errorResponse(500, 'Internal server error', logger);
  }
}

exports.main = main;
