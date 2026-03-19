# Content Events Process Action

Processes pending content events by fetching asset details from AEM and indexing them in Elasticsearch.

## Overview

This action is the **event processor** in the content synchronization pipeline:

```
AEM Event → content-events (save) → content-events-process (process) → Elasticsearch
```

## Processing Flow

1. **Fetch Pending Events** - Query `content_events` collection for STATUS=PENDING
2. **Authenticate** - Get IMS access token from Cloud Publisher API
3. **Fetch AEM Data** - Call AEM APIs to get asset details and concept tree
4. **Index in Elasticsearch** - Insert/update/delete based on action type
5. **Update Status** - Mark event as SUCCESS or FAILED in database

## Constants

### ACTION Types

- `publish` - Create new document in Elasticsearch
- `update` - Update existing document
- `delete` - Remove document from Elasticsearch

### STATUS Types

- `pending` - Event waiting to be processed
- `success` - Event processed successfully
- `failed` - Event processing failed

## Environment Variables

Required configuration (add to `.env`):

```bash
# Database
DB_API_URL=https://your-db-api.com
DB_API_TOKEN=your-token
CONTENT_EVENTS_COLLECTION=content_events

# IMS Authentication
IMS_CLIENT_ID=your-client-id
IMS_CLIENT_SECRET=your-client-secret
IMS_TOKEN_URL=https://ims-na1.adobelogin.com/ims/token/v3
IMS_SCOPES=openid,AdobeID,read_organizations

# AEM API
AEM_API_BASE_URL=https://your-aem.adobeaemcloud.com
AEM_CONCEPT_TREE_ENDPOINT=/api/v1/concept-tree

# Elasticsearch
ELASTICSEARCH_URL=https://your-es-cluster.com:9200
ELASTICSEARCH_INDEX=assets
ELASTICSEARCH_API_KEY=your-api-key

# Processing
BATCH_SIZE=100
```

## Invocation

### Manual Trigger

```bash
aio rt:action:invoke ey/content-events-process
```

### Scheduled (Cron)

Configure in app.config.yaml:

```yaml
content-events-process:
  function: actions/content-events-process/index.js
  web: false
  runtime: nodejs:22
  annotations:
    cron: '*/5 * * * *' # Run every 5 minutes
```

### Via Alarm Trigger

```bash
aio rt:trigger:create processEventsTrigger \
  --feed /whisk.system/alarms/alarm \
  --param cron "*/5 * * * *"

aio rt:rule:create processEventsRule \
  processEventsTrigger \
  ey/content-events-process
```

## Response Format

**Success:**

```json
{
  "statusCode": 200,
  "body": {
    "success": true,
    "message": "Event processing completed",
    "summary": {
      "total": 25,
      "processed": 25,
      "succeeded": 23,
      "failed": 2
    },
    "results": [
      {
        "eventId": "evt_123",
        "status": "success",
        "action": "publish",
        "elasticsearchResult": "created"
      }
    ],
    "timestamp": "2026-03-19T10:30:00.000Z"
  }
}
```

**No Events:**

```json
{
  "statusCode": 200,
  "body": {
    "success": true,
    "message": "No pending events to process",
    "processed": 0,
    "succeeded": 0,
    "failed": 0
  }
}
```

## Reusable Utilities

All utilities are in `/lib` folder for cross-action reuse:

### lib/constants.js

- `ACTION` - Action type constants
- `STATUS` - Status type constants

### lib/ims-auth.js

- `getImsToken(logger)` - Get IMS access token
- `getCachedImsToken(logger)` - Get cached token or fetch new

### lib/aem-client.js

- `getAssetDetails(url, token, logger)` - Fetch asset details
- `getConceptTree(path, token, logger)` - Fetch concept tree
- `fetchCompleteAssetInfo(url, token, logger)` - Fetch both in parallel

### lib/db-client.js

- `getPendingEvents(logger)` - Query pending events
- `updateEventStatus(eventId, status, data, logger)` - Update event
- `batchUpdateEvents(updates, logger)` - Batch update multiple events

### lib/es-client.js

- `indexDocument(doc, logger)` - Index new document
- `updateDocument(doc, logger)` - Update existing document
- `deleteDocument(id, logger)` - Delete document
- `transformAssetForEs(assetInfo)` - Transform AEM data for ES
- `processDocumentByAction(action, assetInfo, logger)` - Process based on action type

## Error Handling

- **IMS Authentication Failure** → Returns 500, stops processing
- **Database Query Failure** → Returns 500, stops processing
- **Individual Event Failure** → Marks event as FAILED, continues with others
- **Elasticsearch Failure** → Marks event as FAILED, continues with others

Each failed event is tracked with:

- Error message
- Error stack trace
- Processing timestamp

## Monitoring

### Check Processing Results

```bash
# Get latest activation
aio rt:activation:list --limit 1

# Get detailed logs
aio rt:activation:logs <activation-id>

# Get result
aio rt:activation:result <activation-id>
```

### Query Event Status

Query your database for event statuses:

```sql
SELECT status, COUNT(*) FROM content_events GROUP BY status;
```

## Performance Optimization

### Batch Size

Adjust `BATCH_SIZE` env variable:

- Smaller batches (10-50): Faster execution, more frequent runs
- Larger batches (100-500): Fewer executions, more efficient

### Parallel Processing

Events are processed in parallel using `Promise.allSettled()`, ensuring:

- One failed event doesn't stop others
- Maximum throughput
- Proper error isolation

### Token Caching

IMS tokens are cached to reduce API calls (implement expiry logic in production).

## Best Practices Applied

✅ **Separation of Concerns** - Each utility handles one system  
✅ **Reusability** - All utilities in `/lib` folder for cross-action use  
✅ **Error Handling** - Comprehensive try/catch with detailed logging  
✅ **Config Driven** - All endpoints via environment variables  
✅ **App Builder Compliance** - Returns `{ statusCode, body }`  
✅ **Batch Processing** - Processes multiple events efficiently  
✅ **Resilience** - Failures don't stop other events  
✅ **Observability** - Detailed logging and result tracking

## Integration Example

Complete pipeline:

```bash
# 1. AEM webhook triggers content-events action
POST /api/v1/web/ey/content-events
{
  "type": "content.published",
  "url": "https://aem.example.com/content/dam/asset.jpg"
}
→ Saves to DB with STATUS=pending

# 2. Scheduled trigger runs content-events-process
Every 5 minutes:
  → Fetches pending events
  → Gets IMS token
  → Calls AEM APIs
  → Indexes in Elasticsearch
  → Updates STATUS=success or failed

# 3. Query results
GET /db/content_events?status=success
→ Shows successfully processed events
```

## Troubleshooting

### No events being processed

- Check `content_events` collection has events with STATUS=pending
- Verify BATCH_SIZE env variable
- Check action logs for errors

### IMS authentication fails

- Verify IMS_CLIENT_ID and IMS_CLIENT_SECRET
- Check IMS_TOKEN_URL is correct
- Ensure IMS_SCOPES matches your application

### AEM API calls fail

- Verify AEM_API_BASE_URL is accessible
- Check IMS token has correct permissions
- Validate asset URLs in events

### Elasticsearch indexing fails

- Verify ELASTICSEARCH_URL and credentials
- Check index name matches ELASTICSEARCH_INDEX
- Ensure ES cluster is healthy

## Production Deployment

```bash
# Deploy action
aio app deploy

# Create scheduled trigger (every 5 minutes)
aio rt:trigger:create processEventsTrigger \
  --feed /whisk.system/alarms/alarm \
  --param cron "*/5 * * * *"

# Create rule to connect trigger to action
aio rt:rule:create processEventsRule \
  processEventsTrigger \
  ey/content-events-process

# Verify deployment
aio rt:trigger:list
aio rt:rule:list
```
