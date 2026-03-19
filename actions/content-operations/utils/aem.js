/*
 * AEM (Adobe Experience Manager) utility module
 * Handles asset retrieval and metadata operations
 */

const fetch = require('node-fetch');

/**
 * Fetch asset details from AEM
 * @param {string} assetUrl - Full URL to the AEM asset
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Asset metadata and details
 */
async function fetchAssetDetails(assetUrl, logger) {
  if (!assetUrl) {
    throw new Error('Asset URL is required');
  }

  logger.info(`Fetching asset details from AEM: ${assetUrl}`);

  const aemApiToken = process.env.AEM_API_TOKEN;
  const headers = {
    'Content-Type': 'application/json',
  };

  if (aemApiToken) {
    headers.Authorization = `Bearer ${aemApiToken}`;
  }

  const response = await fetch(assetUrl, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    throw new Error(
      `AEM API request failed with status ${response.status}: ${await response.text()}`
    );
  }

  const assetData = await response.json();
  logger.info(`Successfully fetched asset details: ${assetData.path || assetData.id || 'unknown'}`);

  return assetData;
}

/**
 * Transform AEM asset data to Elasticsearch format
 * @param {Object} assetData - Raw asset data from AEM
 * @returns {Object} Transformed data ready for Elasticsearch
 */
function transformAssetForElasticsearch(assetData) {
  return {
    id: assetData.id || assetData.path,
    name: assetData.name || assetData['dc:title'],
    path: assetData.path,
    type: assetData['dc:format'] || assetData.type,
    title: assetData['dc:title'] || assetData.name,
    description: assetData['dc:description'] || '',
    tags: assetData['cq:tags'] || [],
    metadata: {
      created: assetData['jcr:created'] || assetData.created,
      modified: assetData['jcr:lastModified'] || assetData.modified,
      createdBy: assetData['jcr:createdBy'] || assetData.createdBy,
      modifiedBy: assetData['cq:lastModifiedBy'] || assetData.modifiedBy,
    },
    properties: {
      mimeType: assetData['dam:MIMEtype'] || assetData.mimeType,
      size: assetData['dam:size'] || assetData.size,
      width: assetData['tiff:ImageWidth'] || assetData.width,
      height: assetData['tiff:ImageLength'] || assetData.height,
    },
    indexedAt: new Date().toISOString(),
  };
}

/**
 * Validate AEM asset URL format
 * @param {string} url - Asset URL to validate
 * @returns {boolean} True if valid
 */
function isValidAssetUrl(url) {
  if (!url || typeof url !== 'string') {
    return false;
  }

  // Check for common AEM asset URL patterns
  const aemPatterns = [
    /^https?:\/\/.+\/content\/dam\/.+/,
    /^https?:\/\/.+\/api\/assets\/.+/,
    /\.aem(cloud)?\.com/,
  ];

  return aemPatterns.some((pattern) => pattern.test(url));
}

module.exports = {
  fetchAssetDetails,
  transformAssetForElasticsearch,
  isValidAssetUrl,
};
