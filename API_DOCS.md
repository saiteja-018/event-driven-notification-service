# API Documentation

## Overview

The Event-Driven Notification Service provides a RESTful API for queueing notifications asynchronously. The service is designed to be scalable, reliable, and resilient with built-in rate limiting and circuit breaker protection.

## Base URL

```
http://localhost:8000/api
```

## Authentication

Currently, no authentication is required. In production, add OAuth2 or API key authentication.

---

## Endpoints

### 1. Send Notification

Send a notification request. The request is validated, rate-limited, and published to the message queue. Returns `202 Accepted` if successful.

**Endpoint:**
```
POST /api/notifications/send
```

**Headers:**
```
Content-Type: application/json
X-Correlation-ID: [optional] Custom correlation ID for tracking
```

**Request Body:**
```json
{
  "userId": "user123",
  "type": "email|sms|push|webhook",
  "message": "Notification message content",
  "recipient": "user@example.com or +1234567890 or webhook_url"
}
```

**Field Definitions:**
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| userId | string | Yes | Unique user identifier (used for rate limiting) |
| type | string | Yes | Notification type: `email`, `sms`, `push`, or `webhook` |
| message | string | Yes | Notification content (max 5000 chars) |
| recipient | string | Yes | Target: email address, phone number, or webhook URL |

**Success Response (202 Accepted):**
```json
{
  "success": true,
  "data": {
    "correlationId": "a1b2c3d4-e5f6-7890-1234-567890abcdef",
    "status": "ACCEPTED",
    "message": "Notification queued successfully"
  },
  "timestamp": "2024-01-21T10:30:45.123Z"
}
```

**Error Responses:**

#### 400 Bad Request - Invalid Input
```json
{
  "success": false,
  "error": {
    "code": "INVALID_REQUEST",
    "message": "userId is required and must be a string",
    "correlationId": "request-correlation-id",
    "timestamp": "2024-01-21T10:30:45.123Z"
  }
}
```

**Common validation errors:**
- `userId is required and must be a string`
- `type is required and must be a string`
- `message is required and must be a string`
- `recipient is required and must be a string`
- `type must be one of: email, sms, push, webhook`

#### 429 Too Many Requests - Rate Limited
```json
{
  "success": false,
  "error": {
    "code": "RATE_LIMITED",
    "message": "Too many requests. Rate limit exceeded.",
    "correlationId": "request-correlation-id",
    "timestamp": "2024-01-21T10:30:45.123Z"
  }
}
```

**Rate Limit Details:**
- Default: 5 requests per 60 seconds per user + type combination
- Example: user123 can send 5 emails per 60s, and 5 SMS per 60s
- Rate limit state is stored in Redis and distributed
- Use `X-Correlation-ID` header to track requests

#### 503 Service Unavailable - Queue Error
```json
{
  "success": false,
  "error": {
    "code": "QUEUE_ERROR",
    "message": "Queue temporarily unavailable",
    "correlationId": "request-correlation-id",
    "timestamp": "2024-01-21T10:30:45.123Z"
  }
}
```

#### 500 Internal Server Error
```json
{
  "success": false,
  "error": {
    "code": "INTERNAL_ERROR",
    "message": "Internal server error",
    "correlationId": "request-correlation-id",
    "timestamp": "2024-01-21T10:30:45.123Z"
  }
}
```

**Example cURL:**
```bash
curl -X POST http://localhost:8000/api/notifications/send \
  -H "Content-Type: application/json" \
  -H "X-Correlation-ID: my-tracking-id-123" \
  -d '{
    "userId": "customer456",
    "type": "email",
    "message": "Welcome to our service!",
    "recipient": "customer@example.com"
  }'
```

---

### 2. Get Notification Status

Get the current status of a notification by its correlation ID.

**Endpoint:**
```
GET /api/notifications/status/:correlationId
```

**Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| correlationId | string | Yes | Correlation ID returned from send endpoint |

**Success Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "correlationId": "a1b2c3d4-e5f6-7890-1234-567890abcdef",
    "userId": "user123",
    "type": "email",
    "message": "Your order has been shipped!",
    "recipient": "user@example.com",
    "status": "SENT",
    "sentAt": "2024-01-21T10:30:50.000Z",
    "errorDetails": null,
    "createdAt": "2024-01-21T10:30:45.123Z",
    "updatedAt": "2024-01-21T10:30:50.000Z"
  },
  "timestamp": "2024-01-21T10:30:51.000Z"
}
```

**Status Values:**
| Status | Description | Retryable |
|--------|-------------|-----------|
| QUEUED | Waiting to be processed by consumer | Yes |
| SENT | Successfully sent to external provider | No |
| FAILED | Provider call failed | Yes |
| CIRCUIT_OPEN | Circuit breaker open, unable to attempt | Yes |
| RATE_LIMITED | User rate limit exceeded | Yes |

**Error Response (404 Not Found):**
```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Notification not found",
    "correlationId": "request-correlation-id",
    "timestamp": "2024-01-21T10:30:51.000Z"
  }
}
```

**Example cURL:**
```bash
curl -X GET http://localhost:8000/api/notifications/status/a1b2c3d4-e5f6-7890-1234-567890abcdef
```

---

### 3. Health Check

Check the health of the API service and its dependencies.

**Endpoint:**
```
GET /health
```

**Success Response (200 OK):**
```json
{
  "status": "healthy",
  "timestamp": "2024-01-21T10:30:45.123Z",
  "uptime": 1234.56,
  "database": {
    "connected": true
  },
  "queue": {
    "connected": true
  }
}
```

**Degraded Response (503 Service Unavailable):**
```json
{
  "status": "unhealthy",
  "timestamp": "2024-01-21T10:30:45.123Z",
  "database": {
    "connected": false
  },
  "queue": {
    "connected": true
  }
}
```

**Example cURL:**
```bash
curl -X GET http://localhost:8000/health
```

---

## Response Format

All API responses follow a consistent JSON structure:

**Success Response:**
```json
{
  "success": true,
  "data": { /* endpoint-specific data */ },
  "timestamp": "ISO-8601 timestamp"
}
```

**Error Response:**
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error message",
    "correlationId": "correlation-id",
    "timestamp": "ISO-8601 timestamp"
  }
}
```

---

## HTTP Status Codes

| Code | Meaning | Use Cases |
|------|---------|-----------|
| 200 OK | Request succeeded | Health checks, status checks |
| 202 Accepted | Request accepted for processing | Send notification successful |
| 400 Bad Request | Invalid request payload | Missing/invalid fields |
| 404 Not Found | Resource not found | Notification not found |
| 429 Too Many Requests | Rate limit exceeded | User quota exceeded |
| 500 Internal Server Error | Server error | Unexpected errors |
| 503 Service Unavailable | Service unavailable | Queue/DB connection issues |

---

## Correlation IDs

Every request and notification is tracked using a correlation ID:

1. **Client-provided**: Set via `X-Correlation-ID` header in request
2. **Server-generated**: Automatically generated if not provided
3. **Returned**: Included in all responses via `x-correlation-id` header and response body
4. **Used for**: Request tracing, duplicate detection, error tracking

**Example:**
```bash
# Request with custom correlation ID
curl -X POST http://localhost:8000/api/notifications/send \
  -H "X-Correlation-ID: my-custom-id-123" \
  -H "Content-Type: application/json" \
  -d '{"userId": "user1", "type": "email", "message": "test", "recipient": "test@example.com"}'

# Response includes correlation ID
# Header: x-correlation-id: my-custom-id-123
# Body: "correlationId": "my-custom-id-123"
```

---

## Rate Limiting

Rate limiting is enforced per user and notification type.

**Configuration:**
- Default: 5 requests per 60 seconds
- Per: `userId` + `type` combination
- Storage: Redis (distributed, survives service restarts)
- Algorithm: Token Bucket

**Behavior:**
```
User123 sends 5 emails → OK (202)
User123 sends 6th email → RATE_LIMITED (429)
Wait 60 seconds...
User123 sends 6th email → OK (202)

Note: User123 can send 5 SMS in parallel to 5 emails
```

**Response Headers:**
```
X-RateLimit-Limit: 5
X-RateLimit-Remaining: 3
X-RateLimit-Reset: 1234567890
```

(Note: These headers are not currently implemented but recommended for future versions)

---

## Circuit Breaker

The external notification provider is protected by a circuit breaker.

**States:**
1. **CLOSED**: Normal operation, requests pass through
2. **OPEN**: Provider failing, requests return `503` immediately
3. **HALF_OPEN**: Testing recovery, allowing probe requests

**Configuration:**
- Failure threshold: 5 consecutive failures
- Reset timeout: 60 seconds
- Half-open probes: 3 successful calls to close

**Behavior:**
```
Provider fails 5 times → Circuit opens
New requests return 503 immediately (no timeout wait)
Wait 60 seconds...
Allow 1 probe request
If successful → Circuit closes, normal operation resumes
If fails → Circuit reopens, wait another 60 seconds
```

**Notification Status During Circuit State:**
- OPEN: Marked as `CIRCUIT_OPEN` with error details
- Can be retried after circuit closes

---

## Error Codes

| Code | HTTP Status | Description | Retryable |
|------|-------------|-------------|-----------|
| INVALID_REQUEST | 400 | Invalid request payload | No |
| NOT_FOUND | 404 | Notification not found | No |
| RATE_LIMITED | 429 | User rate limit exceeded | Yes (after timeout) |
| QUEUE_ERROR | 503 | Message queue unavailable | Yes |
| INTERNAL_ERROR | 500 | Unexpected server error | Yes |
| DB_ERROR | 500 | Database error | Yes |

---

## Pagination (Future)

Currently not implemented. Future versions may add:
```
GET /api/notifications?userId=user123&type=email&status=SENT&limit=20&offset=0
```

---

## Webhooks (Future)

Future versions will support webhook notifications:
```json
{
  "userId": "user123",
  "type": "webhook",
  "message": "Order update",
  "recipient": "https://example.com/webhooks/notifications"
}
```

---

## Examples

### Example 1: Send Email Notification

**Request:**
```bash
curl -X POST http://localhost:8000/api/notifications/send \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "customer123",
    "type": "email",
    "message": "Thank you for your purchase! Order #12345 has been confirmed.",
    "recipient": "customer123@example.com"
  }'
```

**Response:**
```json
{
  "success": true,
  "data": {
    "correlationId": "550e8400-e29b-41d4-a716-446655440000",
    "status": "ACCEPTED",
    "message": "Notification queued successfully"
  },
  "timestamp": "2024-01-21T10:30:45.123Z"
}
```

---

### Example 2: Handle Rate Limiting

**First 5 requests:**
```bash
for i in {1..5}; do
  curl -X POST http://localhost:8000/api/notifications/send \
    -H "Content-Type: application/json" \
    -d '{"userId": "user1", "type": "email", "message": "msg", "recipient": "user@example.com"}'
done
# All return 202 Accepted
```

**6th request (rate limited):**
```bash
curl -X POST http://localhost:8000/api/notifications/send \
  -H "Content-Type: application/json" \
  -d '{"userId": "user1", "type": "email", "message": "msg", "recipient": "user@example.com"}'
```

**Response:**
```json
{
  "success": false,
  "error": {
    "code": "RATE_LIMITED",
    "message": "Too many requests. Rate limit exceeded.",
    "correlationId": "request-id",
    "timestamp": "2024-01-21T10:30:46.000Z"
  }
}
```

---

### Example 3: Check Multiple Statuses

```bash
# Send notification
RESPONSE=$(curl -s -X POST http://localhost:8000/api/notifications/send \
  -H "Content-Type: application/json" \
  -d '{"userId": "user1", "type": "sms", "message": "test", "recipient": "+1234567890"}')

CORRELATION_ID=$(echo $RESPONSE | jq -r '.data.correlationId')

# Poll status until sent
while true; do
  STATUS=$(curl -s http://localhost:8000/api/notifications/status/$CORRELATION_ID | jq -r '.data.status')
  echo "Status: $STATUS"
  
  if [ "$STATUS" = "SENT" ] || [ "$STATUS" = "FAILED" ]; then
    break
  fi
  
  sleep 1
done
```

---

## Rate Limits

- **Default**: 5 notifications per 60 seconds per user + type
- **Customizable**: Set via environment variable `RATE_LIMIT_REQUESTS` and `RATE_LIMIT_WINDOW_MS`

---

## Timeouts

- **API request timeout**: 30 seconds
- **Provider call timeout**: 10 seconds (circuit breaker)
- **Queue processing timeout**: 5 minutes

---

## Versioning

Currently on v1. Future versions will maintain backwards compatibility where possible.

---

## Support

For issues and questions, please contact: support@notification-service.com
