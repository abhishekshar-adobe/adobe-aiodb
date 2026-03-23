/*
 * Content Mapper
 * Transforms raw AEM asset data into the shape expected by Elasticsearch.
 *
 * TODO: Implement domain-specific field mapping, enrichment, and normalization.
 *       Current implementation is a pass-through placeholder.
 */

/**
 * Transform AEM asset information for downstream processing.
 *
 * The input shape mirrors the output of fetchCompleteAssetInfo:
 *   { details: Object, conceptTree: Object|null }
 *
 * The return value is passed directly to processDocumentByAction in es-client.js,
 * so the returned object must preserve the { details, conceptTree } envelope until
 * the real mapping logic is introduced.
 *
 * @param {{ details: Object, conceptTree: Object|null }} assetInfo - Raw AEM data
 * @param {string} actionType - Action type: 'publish' | 'update' | 'delete'
 * @returns {{ details: Object, conceptTree: Object|null }} Mapped asset data
 */
function transformAemData(assetInfo, actionType) {
  // TODO: implement field-level mapping, normalization, and enrichment here.
  // Example future steps:
  //   - Remap AEM-specific property names to canonical schema fields
  //   - Derive computed fields (e.g. fullPath, displayTitle)
  //   - Filter or redact fields based on actionType
  //   - Enrich with data from additional sources
  return assetInfo;
}

module.exports = {
  transformAemData,
};
