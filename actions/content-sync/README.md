# Content Sync Action (Cron)

Deduplicates and processes pending content events, syncing AEM asset data into Elasticsearch.

## Processing Flow

```
DB (pending, grouped by URL)
  └─► Mark in-process  (lock)
        └─► IMS token
              └─► for each event:
                    ├─ AEM: fetchCompleteAssetInfo()
                    ├─ MAPPER: transformAemData()      ← placeholder
                    ├─ ES: processDocumentByAction()   (add / update / delete)
                    └─ DB: updateEventStatus()         (success / failed + failedStep)
```

### Deduplication

When multiple pending events share the same URL, only the one with the **latest `createdAt`** is processed. Older duplicates remain in the collection with their original status and are not touched.

### Optimistic Locking

Before processing starts each selected event is patched to `status: in-process`. A subsequent cron run will skip these records (they are no longer `pending`).

### Error Tracking

On failure, the DB record is updated with:
- `status: failed`
- `failedStep`: `AEM` | `MAPPER` | `ES` | `DB`
- `errorMessage`: the exception message

## Environment Variables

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

# AEM
AEM_API_BASE_URL=https://your-aem.adobeaemcloud.com
AEM_CONCEPT_TREE_ENDPOINT=/api/v1/concept-tree

# Elasticsearch
ELASTICSEARCH_URL=https://your-es-cluster.com:9200
ELASTICSEARCH_INDEX=assets
ELASTICSEARCH_API_KEY=your-api-key   # or USERNAME + PASSWORD

# Tuning
BATCH_SIZE=100
```

## Invocation

### Manual

```bash
aio rt:action:invoke ey/content-sync
```

### Scheduled (Cron)

Create an alarm trigger and rule in Adobe I/O Runtime:

```bash
# Fire every 5 minutes
aio rt:trigger:create content-sync-trigger \
  --feed /whisk.system/alarms/alarm \
  --param cron "*/5 * * * *"

aio rt:rule:create content-sync-rule content-sync-trigger ey/content-sync
```
