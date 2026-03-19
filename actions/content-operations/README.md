# Content Operations Action - Configuration Guide

## Overview

The `content-operations` action orchestrates content synchronization between AEM and Elasticsearch with database tracking.

## Architecture Flow

```
Input Parameters → Validate → Database (Save) → AEM (Fetch) → Transform → Elasticsearch (Index/Update/Delete) → Database (Update Status) → Response
```

## Configuration

### Required Environment Variables

Add these to your `.env` file:

```bash
# Database API
DB_API_URL=https://your-db-api.example.com
DB_API_TOKEN=your-secure-token

# AEM API
AEM_API_TOKEN=your-aem-token

# Elasticsearch
ELASTICSEARCH_URL=https://your-es-cluster.example.com:9200
ELASTICSEARCH_INDEX=assets
ELASTICSEARCH_API_KEY=your-es-apikey
# OR use basic auth:
# ELASTICSEARCH_USERNAME=user
# ELASTICSEARCH_PASSWORD=password
```

### GitHub Secrets (for CI/CD)

Add these to your repository secrets:

```
DB_API_URL
DB_API_TOKEN
AEM_API_TOKEN
ELASTICSEARCH_URL
ELASTICSEARCH_INDEX
ELASTICSEARCH_API_KEY (or USERNAME/PASSWORD)
```

## API Usage

### Request Parameters

| Parameter   | Type   | Required | Description                               |
| ----------- | ------ | -------- | ----------------------------------------- |
| `assetId`   | string | Yes      | Unique asset identifier                   |
| `url`       | string | Yes      | Full URL to AEM asset API endpoint        |
| `eventType` | string | Yes      | Event type: `publish`, `update`, `delete` |
| `metadata`  | object | No       | Additional metadata to store              |

### Event Types

- **publish/create** - Index new asset in Elasticsearch
- **update/modify** - Update existing asset in Elasticsearch
- **delete/unpublish** - Remove asset from Elasticsearch

### Example Request

```bash
# Local invocation
aio rt:action:invoke ey/content-operations --param assetId "asset-123" --param url "https://aem.example.com/api/assets/asset-123" --param eventType "publish"

# HTTP request (if web action)
curl -X POST https://your-namespace.adobeioruntime.net/api/v1/web/ey/content-operations \
  -H "Content-Type: application/json" \
  -d '{
    "assetId": "asset-123",
    "url": "https://aem.example.com/api/assets/asset-123",
    "eventType": "publish"
  }'
```

### Example Response

**Success (200):**

```json
{
  "statusCode": 200,
  "body": {
    "success": true,
    "operationId": "op-abc123",
    "assetId": "asset-123",
    "eventType": "publish",
    "message": "Content operation completed successfully",
    "details": {
      "aemAsset": {
        "id": "asset-123",
        "name": "Sample Image",
        "path": "/content/dam/sample.jpg"
      },
      "elasticsearch": {
        "result": "created",
        "id": "asset-123",
        "version": 1
      }
    },
    "timestamp": "2026-03-18T10:30:00.000Z"
  }
}
```

**Validation Error (400):**

```json
{
  "statusCode": 400,
  "body": {
    "error": "Validation errors: assetId is required, url is required"
  }
}
```

**AEM Error (502):**

```json
{
  "statusCode": 502,
  "body": {
    "error": "Failed to fetch asset from AEM: Connection timeout"
  }
}
```

## Utility Modules

### 1. Database Utility (`utils/db.js`)

Manages operation tracking in database.

**Functions:**

- `saveOperationToDb(data, logger)` - Save initial operation
- `updateOperationStatus(operationId, updates, logger)` - Update operation status
- `getOperationById(operationId, logger)` - Retrieve operation details

### 2. AEM Utility (`utils/aem.js`)

Handles AEM asset retrieval and transformation.

**Functions:**

- `fetchAssetDetails(assetUrl, logger)` - Fetch asset from AEM
- `transformAssetForElasticsearch(assetData)` - Transform to ES format
- `isValidAssetUrl(url)` - Validate AEM URL format

### 3. Elasticsearch Utility (`utils/elasticsearch.js`)

Manages Elasticsearch indexing operations.

**Functions:**

- `indexDocument(document, logger)` - Index new document
- `updateDocument(documentId, updates, logger)` - Update existing document
- `deleteDocument(documentId, logger)` - Delete document
- `processDocumentByEventType(eventType, document, logger)` - Process based on event type

### 4. Validation Utility (`utils/validation.js`)

Validates and sanitizes input parameters.

**Functions:**

- `validateParams(params)` - Validate required fields
- `sanitizeParams(params)` - Sanitize and normalize input
- `isValidUrl(url)` - Validate URL format

## Testing

Run tests:

```bash
npm test
```

Run specific test:

```bash
npm test -- content-operations.test.js
```

## Deployment

```bash
# Deploy to App Builder
aio app deploy

# Verify deployment
aio rt:action:list

# Test deployed action
aio rt:action:invoke ey/content-operations --param assetId "test-123" --param url "https://aem.example.com/api/assets/test-123" --param eventType "publish"
```

## Error Handling

The action implements comprehensive error handling:

1. **Validation Errors (400)** - Invalid input parameters
2. **Database Errors (500)** - Failed to save/update operation
3. **AEM Errors (502)** - Failed to fetch asset details
4. **Elasticsearch Errors (502)** - Failed to index/update/delete document

All errors are:

- Logged with detailed context
- Tracked in database (if possible)
- Returned with appropriate HTTP status codes

## Monitoring

Check action logs:

```bash
# Get recent activations
aio rt:activation:list

# Get activation details
aio rt:activation:get <activation-id>

# Get activation logs
aio rt:activation:logs <activation-id>
```

## Best Practices Applied

✅ **Separation of Concerns** - Each utility handles one responsibility  
✅ **Reusability** - Generic utilities reusable across actions  
✅ **Error Handling** - Comprehensive try/catch with clear messages  
✅ **Config Driven** - All external endpoints via environment variables  
✅ **App Builder Compliance** - Returns `{ statusCode, body }`  
✅ **Logging** - Detailed logging at each step  
✅ **Validation** - Input validation before processing  
✅ **Idempotency** - Safe to retry failed operations  
✅ **Stateless** - No local state, fully stateless execution

## Extending the Action

### Add Retry Logic

Wrap utility calls with retry logic:

```javascript
const retry = require('async-retry');

const assetData = await retry(async () => fetchAssetDetails(url, logger), {
  retries: 3,
  minTimeout: 1000,
  maxTimeout: 5000,
});
```

### Add Caching

Cache AEM responses:

```javascript
const cache = new Map();

function getCachedAsset(url) {
  return cache.get(url);
}

function setCachedAsset(url, data, ttl = 300000) {
  cache.set(url, { data, expires: Date.now() + ttl });
}
```

### Add Webhooks

Notify on completion:

```javascript
async function notifyWebhook(data) {
  await fetch(process.env.WEBHOOK_URL, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}
```

## Troubleshooting

### Action fails with "DB_API_URL not configured"

→ Add `DB_API_URL` to your `.env` file and redeploy

### AEM fetch returns 401 Unauthorized

→ Check `AEM_API_TOKEN` is valid and not expired

### Elasticsearch returns connection error

→ Verify `ELASTICSEARCH_URL` is accessible and credentials are correct

### Tests are failing

→ Run `npm install` to ensure all dependencies are installed
→ Check mocks are properly configured in test file

## Support

For issues or questions:

1. Check action logs: `aio rt:activation:logs <id>`
2. Review error messages in response
3. Verify all environment variables are set
4. Test external APIs independently
