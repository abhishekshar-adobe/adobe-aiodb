/*
 * Elasticsearch utility module
 * Handles indexing, updating, and deleting documents
 */

const fetch = require('node-fetch');

/**
 * Index or update a document in Elasticsearch
 * @param {Object} document - Document to index
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Elasticsearch response
 */
async function indexDocument(document, logger) {
  const esUrl = process.env.ELASTICSEARCH_URL;
  const esIndex = process.env.ELASTICSEARCH_INDEX || 'assets';

  if (!esUrl) {
    throw new Error('ELASTICSEARCH_URL environment variable not configured');
  }

  if (!document.id) {
    throw new Error('Document must have an id field');
  }

  logger.info(`Indexing document to Elasticsearch: ${document.id}`);

  const url = `${esUrl}/${esIndex}/_doc/${document.id}`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: buildElasticsearchAuth(),
    },
    body: JSON.stringify(document),
  });

  if (!response.ok) {
    throw new Error(
      `Elasticsearch indexing failed with status ${response.status}: ${await response.text()}`
    );
  }

  const result = await response.json();
  logger.info(`Document indexed successfully: ${result._id} (version: ${result._version})`);

  return result;
}

/**
 * Update an existing document in Elasticsearch
 * @param {string} documentId - Document identifier
 * @param {Object} updates - Partial updates to apply
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Elasticsearch response
 */
async function updateDocument(documentId, updates, logger) {
  const esUrl = process.env.ELASTICSEARCH_URL;
  const esIndex = process.env.ELASTICSEARCH_INDEX || 'assets';

  if (!esUrl) {
    throw new Error('ELASTICSEARCH_URL environment variable not configured');
  }

  logger.info(`Updating document in Elasticsearch: ${documentId}`);

  const url = `${esUrl}/${esIndex}/_update/${documentId}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: buildElasticsearchAuth(),
    },
    body: JSON.stringify({
      doc: {
        ...updates,
        updatedAt: new Date().toISOString(),
      },
      doc_as_upsert: true, // Create if doesn't exist
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Elasticsearch update failed with status ${response.status}: ${await response.text()}`
    );
  }

  const result = await response.json();
  logger.info(`Document updated successfully: ${result._id} (version: ${result._version})`);

  return result;
}

/**
 * Delete a document from Elasticsearch
 * @param {string} documentId - Document identifier
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Elasticsearch response
 */
async function deleteDocument(documentId, logger) {
  const esUrl = process.env.ELASTICSEARCH_URL;
  const esIndex = process.env.ELASTICSEARCH_INDEX || 'assets';

  if (!esUrl) {
    throw new Error('ELASTICSEARCH_URL environment variable not configured');
  }

  logger.info(`Deleting document from Elasticsearch: ${documentId}`);

  const url = `${esUrl}/${esIndex}/_doc/${documentId}`;
  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: buildElasticsearchAuth(),
    },
  });

  if (!response.ok && response.status !== 404) {
    throw new Error(
      `Elasticsearch delete failed with status ${response.status}: ${await response.text()}`
    );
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
 * Process document based on event type
 * @param {string} eventType - Event type (publish/update/delete)
 * @param {Object} document - Document data
 * @param {Object} logger - Logger instance
 * @returns {Promise<Object>} Elasticsearch response
 */
async function processDocumentByEventType(eventType, document, logger) {
  const normalizedEventType = eventType.toLowerCase();

  switch (normalizedEventType) {
    case 'publish':
    case 'create':
      return indexDocument(document, logger);

    case 'update':
    case 'modify':
      return updateDocument(document.id, document, logger);

    case 'delete':
    case 'unpublish':
      return deleteDocument(document.id, logger);

    default:
      throw new Error(`Unsupported event type: ${eventType}. Supported: publish, update, delete`);
  }
}

/**
 * Build Elasticsearch authorization header
 * @private
 * @returns {string} Authorization header value
 */
function buildElasticsearchAuth() {
  const esUsername = process.env.ELASTICSEARCH_USERNAME;
  const esPassword = process.env.ELASTICSEARCH_PASSWORD;
  const esApiKey = process.env.ELASTICSEARCH_API_KEY;

  if (esApiKey) {
    return `ApiKey ${esApiKey}`;
  }

  if (esUsername && esPassword) {
    const credentials = Buffer.from(`${esUsername}:${esPassword}`).toString('base64');
    return `Basic ${credentials}`;
  }

  return '';
}

module.exports = {
  indexDocument,
  updateDocument,
  deleteDocument,
  processDocumentByEventType,
};
