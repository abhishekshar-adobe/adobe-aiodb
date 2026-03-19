/*
 * IMS Token Utility
 * Handles authentication with Adobe IMS Cloud Publisher API
 */

const fetch = require('node-fetch');

/**
 * Get IMS access token from Cloud Publisher API
 * @param {Object} logger - Logger instance
 * @returns {Promise<string>} Access token
 */
async function getImsToken(logger) {
  const clientId = process.env.IMS_CLIENT_ID;
  const clientSecret = process.env.IMS_CLIENT_SECRET;
  const imsUrl = process.env.IMS_TOKEN_URL || 'https://ims-na1.adobelogin.com/ims/token/v3';
  const scopes = process.env.IMS_SCOPES || 'openid,AdobeID,read_organizations';

  if (!clientId || !clientSecret) {
    throw new Error('IMS_CLIENT_ID and IMS_CLIENT_SECRET must be configured');
  }

  logger.info('Requesting IMS token from Cloud Publisher API');

  const params = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    scope: scopes,
  });

  const response = await fetch(`${imsUrl}?${params.toString()}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`IMS token request failed with status ${response.status}: ${errorText}`);
  }

  const data = await response.json();
  logger.info('IMS token retrieved successfully');

  return data.access_token;
}

/**
 * Get cached IMS token or fetch new one
 * @param {Object} logger - Logger instance
 * @returns {Promise<string>} Access token
 */
async function getCachedImsToken(logger) {
  // In a production environment, implement token caching with expiry
  // For now, always fetch a fresh token
  return getImsToken(logger);
}

module.exports = {
  getImsToken,
  getCachedImsToken,
};
