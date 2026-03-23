// aem-to-es.js
'use strict';

const { buildEsDocument } = require('./mapper/index');
const defaultRules = require('./mapper/rules.json');

// Split once at load time — avoids re-parsing on every call
const { __postProcessing: _defaultPost, ...defaultFieldMapping } = defaultRules;

/**
 * Map a single AEM hit to an Elasticsearch document.
 *
 * @param {object} rawHit             - One item from aemApiResponse.hits
 * @param {object} conceptApiResponse - Concept-tree API response ({ Data: {...} })
 * @param {object} [rulesJson]        - Optional: custom rules.json object (defaults to mapper/rules.json)
 * @returns {object}                  - Ready-to-index ES document
 */
function mapAemToEs(rawHit, conceptApiResponse, rulesJson) {
  // Flatten: merge jcr:content into hit, preserve page-level jcr:created
  const content = rawHit['jcr:content'] || {};
  const aemDoc = { ...rawHit, ...content };
  if (rawHit['jcr:created'] !== undefined) {
    aemDoc['jcr:page-created'] = rawHit['jcr:created'];
  }

  // Accept either the full API response { Data: {...} } or the Data object directly
  const conceptTree = conceptApiResponse?.Data ?? conceptApiResponse;

  // Use provided rules or fall back to the bundled defaults
  let fieldMapping, postProcessing;
  if (rulesJson) {
    const { __postProcessing: pp, ...fm } = rulesJson;
    fieldMapping = fm;
    postProcessing = pp;
  } else {
    fieldMapping = defaultFieldMapping;
    postProcessing = _defaultPost;
  }

  const { document } = buildEsDocument({
    aemDoc,
    conceptTree,
    mapping: fieldMapping,
    postProcessing,
  });
  return document;
}

module.exports = { mapAemToEs };
