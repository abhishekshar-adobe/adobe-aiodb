/*
 * Elasticsearch Client Utility
 * Handles Elasticsearch operations for content indexing
 */

const fetch = require('node-fetch');
const { ACTION } = require('./constants');

/**
 * Build Elasticsearch authorization header
 * @private
 * @returns {string} Authorization header value
 */
function buildEsAuth() {
  const esApiKey = process.env.ELASTICSEARCH_API_KEY;
  const esUsername = process.env.ELASTICSEARCH_USERNAME;
  const esPassword = process.env.ELASTICSEARCH_PASSWORD;

  if (esApiKey) {
    return `ApiKey ${esApiKey}`;
  }

  if (esUsername && esPassword) {
    const credentials = Buffer.from(`${esUsername}:${esPassword}`).toString('base64');
    return `Basic ${credentials}`;
  }

  return '';
}

/**
 * Transform AEM asset data for Elasticsearch
 * @param {Object} assetInfo - Asset information from AEM
 * @returns {Object} Transformed document for Elasticsearch
 */
function transformAssetForEs(assetInfo) {
  const { details, conceptTree } = assetInfo;

  return {
    id: details.id || details.path,
    path: details.path,
    name: details.name || details['dc:title'],
    title: details['dc:title'] || details.name,
    description: details['dc:description'] || '',
    type: details['dc:format'] || details.type,
    mimeType: details['dam:MIMEtype'] || details.mimeType,
    size: details['dam:size'] || details.size,
    tags: details['cq:tags'] || [],
    conceptTree: conceptTree || {},
    metadata: {
      created: details['jcr:created'] || details.created,
      modified: details['jcr:lastModified'] || details.modified,
      createdBy: details['jcr:createdBy'] || details.createdBy,
      modifiedBy: details['cq:lastModifiedBy'] || details.modifiedBy,
    },
    indexedAt: new Date().toISOString(),
  };
}

/**
 * Index document in Elasticsearch
 * @param {Object} document - Document to index
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Elasticsearch response
 */
async function indexDocument(document, logger) {
  const esUrl = process.env.ELASTICSEARCH_URL;
  const esIndex = process.env.ELASTICSEARCH_INDEX || 'assets';

  if (!esUrl) {
    throw new Error('ELASTICSEARCH_URL must be configured');
  }

  if (!document.id) {
    throw new Error('Document must have an id field');
  }

  logger.info(`Indexing document in Elasticsearch: ${document.id}`);

  const url = `${esUrl}/${esIndex}/_doc/${document.id}`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: buildEsAuth(),
    },
    body: JSON.stringify(document),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Elasticsearch indexing failed with status ${response.status}: ${errorText}`);
  }

  const result = await response.json();
  logger.info(`Document indexed successfully: ${result._id}`);

  return result;
}

/**
 * Update document in Elasticsearch
 * @param {Object} document - Document to update
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Elasticsearch response
 */
async function updateDocument(document, logger) {
  const esUrl = process.env.ELASTICSEARCH_URL;
  const esIndex = process.env.ELASTICSEARCH_INDEX || 'assets';

  if (!esUrl) {
    throw new Error('ELASTICSEARCH_URL must be configured');
  }

  if (!document.id) {
    throw new Error('Document must have an id field');
  }

  logger.info(`Updating document in Elasticsearch: ${document.id}`);

  const url = `${esUrl}/${esIndex}/_update/${document.id}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: buildEsAuth(),
    },
    body: JSON.stringify({
      doc: {
        ...document,
        updatedAt: new Date().toISOString(),
      },
      doc_as_upsert: true,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Elasticsearch update failed with status ${response.status}: ${errorText}`);
  }

  const result = await response.json();
  logger.info(`Document updated successfully: ${result._id}`);

  return result;
}

/**
 * Delete document from Elasticsearch
 * @param {string} documentId - Document identifier
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Elasticsearch response
 */
async function deleteDocument(documentId, logger) {
  const esUrl = process.env.ELASTICSEARCH_URL;
  const esIndex = process.env.ELASTICSEARCH_INDEX || 'assets';

  if (!esUrl) {
    throw new Error('ELASTICSEARCH_URL must be configured');
  }

  logger.info(`Deleting document from Elasticsearch: ${documentId}`);

  const url = `${esUrl}/${esIndex}/_doc/${documentId}`;
  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: buildEsAuth(),
    },
  });

  if (!response.ok && response.status !== 404) {
    const errorText = await response.text();
    throw new Error(`Elasticsearch delete failed with status ${response.status}: ${errorText}`);
  }

  if (response.status === 404) {
    logger.warn(`Document not found in Elasticsearch: ${documentId}`);
    return { result: 'not_found' };
  }

  const result = await response.json();
  logger.info(`Document deleted successfully: ${result._id}`);

  return result;
}

/**
 * Process document based on action type
 * @param {string} action - Action type (publish/update/delete)
 * @param {Object} assetInfo - Asset information
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Elasticsearch response
 */
async function processDocumentByAction(action, assetInfo, logger) {
  const normalizedAction = action.toLowerCase();

  switch (normalizedAction) {
    case ACTION.PUBLISH:
      const publishDoc = transformAssetForEs(assetInfo);
      return indexDocument(publishDoc, logger);

    case ACTION.UPDATE:
      const updateDoc = transformAssetForEs(assetInfo);
      return updateDocument(updateDoc, logger);

    case ACTION.DELETE:
      const docId = assetInfo.details?.id || assetInfo.details?.path;
      if (!docId) {
        throw new Error('Cannot delete: document ID not found');
      }
      return deleteDocument(docId, logger);

    default:
      throw new Error(`Unsupported action type: ${action}. Supported: publish, update, delete`);
  }
}

module.exports = {
  indexDocument,
  updateDocument,
  deleteDocument,
  transformAssetForEs,
  processDocumentByAction,
};
