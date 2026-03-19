/*
 * Validation utility module
 * Handles input validation for content-operations action
 */

/**
 * Validate required parameters
 * @param {Object} params - Input parameters
 * @returns {Object} Validation result { isValid, errors }
 */
function validateParams(params) {
  const errors = [];

  // Required fields
  if (!params.assetId) {
    errors.push('assetId is required');
  }

  if (!params.url) {
    errors.push('url is required');
  }

  if (!params.eventType) {
    errors.push('eventType is required');
  }

  // Validate eventType values
  const validEventTypes = ['publish', 'update', 'delete', 'create', 'modify', 'unpublish'];
  if (params.eventType && !validEventTypes.includes(params.eventType.toLowerCase())) {
    errors.push(
      `eventType must be one of: ${validEventTypes.join(', ')}. Received: ${params.eventType}`
    );
  }

  // Validate URL format
  if (params.url && !isValidUrl(params.url)) {
    errors.push('url must be a valid HTTP/HTTPS URL');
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
 * Sanitize input parameters
 * @param {Object} params - Raw input parameters
 * @returns {Object} Sanitized parameters
 */
function sanitizeParams(params) {
  return {
    assetId: String(params.assetId || '').trim(),
    url: String(params.url || '').trim(),
    eventType: String(params.eventType || '')
      .toLowerCase()
      .trim(),
    metadata: params.metadata || {},
  };
}

module.exports = {
  validateParams,
  sanitizeParams,
  isValidUrl,
};
