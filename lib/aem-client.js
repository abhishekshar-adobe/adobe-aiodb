/*
 * AEM API Utility
 * Handles communication with AEM APIs for asset details and concept tree
 */

const fetch = require('node-fetch');

/**
 * Get asset details from AEM
 * @param {string} assetUrl - Asset URL or path
 * @param {string} accessToken - IMS access token
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Asset details
 */
async function getAssetDetails(assetUrl, accessToken, logger) {
  const aemBaseUrl = process.env.AEM_API_BASE_URL;

  if (!aemBaseUrl) {
    throw new Error('AEM_API_BASE_URL must be configured');
  }

  logger.info(`Fetching asset details from AEM: ${assetUrl}`);

  // Construct full API URL
  const apiUrl = assetUrl.startsWith('http') ? assetUrl : `${aemBaseUrl}${assetUrl}`;

  const response = await fetch(apiUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `AEM asset details request failed with status ${response.status}: ${errorText}`
    );
  }

  const assetData = await response.json();
  logger.info(`Asset details retrieved successfully: ${assetData.path || assetData.id}`);

  return assetData;
}

/**
 * Get concept tree from AEM
 * @param {string} assetPath - Asset path in AEM
 * @param {string} accessToken - IMS access token
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Concept tree data
 */
async function getConceptTree(assetPath, accessToken, logger) {
  const aemBaseUrl = process.env.AEM_API_BASE_URL;
  const conceptTreeEndpoint = process.env.AEM_CONCEPT_TREE_ENDPOINT || '/api/v1/concept-tree';

  if (!aemBaseUrl) {
    throw new Error('AEM_API_BASE_URL must be configured');
  }

  logger.info(`Fetching concept tree for asset: ${assetPath}`);

  const apiUrl = `${aemBaseUrl}${conceptTreeEndpoint}?path=${encodeURIComponent(assetPath)}`;

  const response = await fetch(apiUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`AEM concept tree request failed with status ${response.status}: ${errorText}`);
  }

  const conceptData = await response.json();
  logger.info('Concept tree retrieved successfully');

  return conceptData;
}

/**
 * Fetch complete asset information including details and concept tree
 * @param {string} assetUrl - Asset URL or path
 * @param {string} accessToken - IMS access token
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Combined asset information
 */
async function fetchCompleteAssetInfo(assetUrl, accessToken, logger) {
  logger.info('Fetching complete asset information from AEM');

  // Asset details must resolve first — its path is required for the concept tree call
  const assetDetails = await getAssetDetails(assetUrl, accessToken, logger);

  const conceptTree = await getConceptTree(
    assetDetails.path || assetUrl,
    accessToken,
    logger
  ).catch((error) => {
    logger.warn(`Failed to fetch concept tree: ${error.message}`);
    return null; // Concept tree is optional
  });

  return {
    details: assetDetails,
    conceptTree,
  };
}

module.exports = {
  getAssetDetails,
  getConceptTree,
  fetchCompleteAssetInfo,
};
