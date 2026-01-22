# Event-Driven Notification Service

A resilient, scalable, production-ready microservice for handling notifications asynchronously with advanced resilience patterns including **rate limiting** and **circuit breaker** protection.

## 📋 Features

- **Event-Driven Architecture**: Decoupled API and consumer services using RabbitMQ
- **Rate Limiting**: Token bucket algorithm with Redis persistence (configurable per user/type)
- **Circuit Breaker Pattern**: Graceful degradation with CLOSED, OPEN, and HALF_OPEN states
- **Idempotent Processing**: Automatic duplicate detection using correlation IDs
- **Comprehensive Logging**: Structured logging with correlation ID tracking
- **Database Persistence**: PostgreSQL with proper schema and indexing
- **Docker Compose**: One-command setup for entire stack
- **Health Checks**: All services include health check endpoints
- **Graceful Shutdown**: Proper connection closing and in-flight request handling

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         API Service                              │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  POST /api/notifications/send                            │   │
│  │  - Input Validation                                      │   │
│  │  - Rate Limiting Check                                   │   │
│  │  - Correlation ID Generation                             │   │
│  │  - Database Persistence (QUEUED)                         │   │
│  │  - Message Publishing to Queue                           │   │
│  │  - Returns 202 Accepted on Success                        │   │
│  └──────────────────────────────────────────────────────────┘   │
│                              ↓                                    │
│                     RabbitMQ (Message Queue)                      │
│                              ↓                                    │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                   Consumer Service                       │   │
│  │  ┌────────────────────────────────────────────────────┐  │   │
│  │  │ Message Processor                                  │  │   │
│  │  │ - Idempotency Check (Correlation ID)              │  │   │
│  │  │ - Circuit Breaker Protection                       │  │   │
│  │  │ - External Provider Call                           │  │   │
│  │  │ - Status Update (SENT/FAILED/CIRCUIT_OPEN)        │  │   │
│  │  └────────────────────────────────────────────────────┘  │   │
│  └──────────────────────────────────────────────────────────┘   │
│                              ↓                                    │
│                     PostgreSQL (Database)                         │
│                     Redis (Rate Limit State)                      │
└─────────────────────────────────────────────────────────────────┘
```

### Component Details

#### API Service (Port 8000)
- Validates incoming notification requests
- Enforces rate limits via Redis
- Publishes messages to RabbitMQ
- Returns appropriate HTTP status codes (202, 400, 429, 500)
- Provides `/health` endpoint for liveness/readiness checks

#### Consumer Service
- Listens to RabbitMQ for notification messages
- Implements idempotent processing (duplicate detection via correlationId)
- Calls mock external provider through circuit breaker
- Persists notification status to database
- Gracefully handles failures with proper acknowledgment

#### Supporting Services
- **PostgreSQL**: Persistence layer for notification records
- **RabbitMQ**: Event queue for decoupled processing
- **Redis**: Distributed rate limit state management

## 🚀 Quick Start

### Prerequisites
- Docker and Docker Compose
- 4GB RAM minimum
- Ports 8000, 5432, 5672, 15672, 6379 available

### Setup

1. **Clone the repository**
   ```bash
   cd event-driven-notification-service
   ```

2. **Copy environment configuration**
   ```bash
   cp .env.example .env
   ```

3. **Start all services**
   ```bash
   docker-compose up -d
   ```

4. **Verify services are healthy**
   ```bash
   docker-compose ps
   # All services should show status "healthy"
   ```

5. **Initialize database**
   ```bash
   docker-compose exec api-service npm run build
   docker-compose exec api-service node dist/db/init.js
   ```

## 📡 API Usage

### Send a Notification

**Request:**
```bash
curl -X POST http://localhost:8000/api/notifications/send \
  -H "Content-Type: application/json" \
  -H "X-Correlation-ID: custom-id-123" \
  -d '{
    "userId": "user123",
    "type": "email",
    "message": "Your order has been shipped!",
    "recipient": "user@example.com"
  }'
```

**Response (202 Accepted):**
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

### Check Notification Status

**Request:**
```bash
curl -X GET http://localhost:8000/api/notifications/status/a1b2c3d4-e5f6-7890-1234-567890abcdef
```

**Response:**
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
    "createdAt": "2024-01-21T10:30:45.123Z",
    "updatedAt": "2024-01-21T10:30:50.000Z"
  },
  "timestamp": "2024-01-21T10:30:51.000Z"
}
```

### Health Check

**Request:**
```bash
curl -X GET http://localhost:8000/health
```

**Response (200 OK):**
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

## ⚙️ Configuration

All configuration is managed via environment variables. See `.env.example` for a complete list.

### Key Configuration Variables

```env
# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=notification_db
DB_USER=notification_user
DB_PASSWORD=notification_password

# RabbitMQ
RABBITMQ_HOST=localhost
RABBITMQ_PORT=5672
RABBITMQ_USER=guest
RABBITMQ_PASSWORD=guest

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379

# Rate Limiter: 5 requests per 60 seconds per user/type
RATE_LIMIT_REQUESTS=5
RATE_LIMIT_WINDOW_MS=60000

# Circuit Breaker: Open after 5 failures, reset after 60 seconds
CIRCUIT_BREAKER_FAILURE_THRESHOLD=5
CIRCUIT_BREAKER_RESET_TIMEOUT_MS=60000
CIRCUIT_BREAKER_HALF_OPEN_MAX_RETRIES=3

# Mock Provider: Fail 50% of the time (for testing)
MOCK_PROVIDER_FAILURE_RATE=0.5

# Logging
LOG_LEVEL=info
NODE_ENV=production
```

## 🧪 Testing

### Run Unit Tests
```bash
npm run test:unit
```

### Run Integration Tests
```bash
npm run test:integration
```

### Run All Tests
```bash
npm run test
```

### Generate Coverage Report
```bash
npm run test:coverage
```

## 📊 Monitoring and Logs

### View API Logs
```bash
docker-compose logs -f api-service
```

### View Consumer Logs
```bash
docker-compose logs -f consumer-service
```

### View RabbitMQ Management
- URL: http://localhost:15672
- Username: guest
- Password: guest

### View Database
```bash
docker-compose exec db psql -U notification_user -d notification_db
```

## 🔄 Resilience Patterns

### Rate Limiting
- **Algorithm**: Token Bucket
- **Storage**: Redis (distributed)
- **Per**: User + Notification Type
- **Default**: 5 requests per 60 seconds

**Example:**
- User receives rate limiting error after exceeding threshold
- Request returns `429 Too Many Requests`
- Notification marked as `RATE_LIMITED` in database

### Circuit Breaker
- **States**: CLOSED → OPEN → HALF_OPEN → CLOSED
- **Failure Threshold**: 5 consecutive failures
- **Reset Timeout**: 60 seconds
- **Probe Attempts**: 3 successful calls to close

**State Transitions:**
1. **CLOSED**: Normal operation, all requests pass through
2. **OPEN**: After failure threshold reached, fast-fail new requests
3. **HALF_OPEN**: After reset timeout, allow probe requests
4. **CLOSED**: On successful probes, return to normal

**Example:**
- External provider starts failing
- After 5 failures, circuit breaker opens
- New requests fail fast (no timeout wait)
- After 60 seconds, probe request is allowed
- If probe succeeds, circuit closes and normal operation resumes

## 📈 Performance

### Default Capacity
- **Throughput**: ~1000 requests/sec per API instance
- **Queue Depth**: Unlimited (persistent RabbitMQ)
- **Response Time**: <50ms (API), <500ms (Consumer)

### Scaling
- Scale API instances: `docker-compose up -d --scale api-service=3`
- Scale consumers: `docker-compose up -d --scale consumer-service=3`
- All instances share the same database and queue

## 🛑 Stopping Services

### Graceful Shutdown
```bash
docker-compose down
```

Services will:
1. Stop accepting new requests
2. Drain in-flight requests (30 second timeout)
3. Acknowledge processed messages
4. Close database connections
5. Gracefully exit

## 📝 Database Schema

### Notifications Table
```sql
CREATE TABLE notifications (
  id VARCHAR(255) PRIMARY KEY,
  correlation_id VARCHAR(255) UNIQUE NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  type VARCHAR(50) NOT NULL,
  message TEXT NOT NULL,
  recipient VARCHAR(255) NOT NULL,
  status VARCHAR(50) NOT NULL,
  sent_at TIMESTAMP WITH TIME ZONE,
  error_details TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

### Status Values
- `QUEUED`: Message published to queue
- `SENT`: Successfully sent to external provider
- `FAILED`: Provider call failed
- `CIRCUIT_OPEN`: Circuit breaker open, couldn't attempt
- `RATE_LIMITED`: Rate limit exceeded

## 🔐 Security Considerations

- Correlation IDs prevent duplicate processing
- Input validation on all endpoints
- Environment variable isolation for secrets
- Proper error handling (no stack trace leakage)
- Connection pooling prevents resource exhaustion

## 📚 Additional Documentation

- [API_DOCS.md](./API_DOCS.md) - Detailed API documentation
- [ARCHITECTURE.md](./ARCHITECTURE.md) - Deep dive into system design

## 🐛 Troubleshooting

### Services not starting
```bash
# Check logs
docker-compose logs

# Verify all services are healthy
docker-compose ps
```

### Database connection errors
```bash
# Ensure database is ready
docker-compose logs db

# Manually check connection
docker-compose exec db psql -U notification_user -c "SELECT 1"
```

### RabbitMQ issues
```bash
# Check RabbitMQ management UI
# http://localhost:15672 (guest/guest)

# Or via command line
docker-compose exec rabbitmq rabbitmq-diagnostics -q ping
```

### Rate limit not working
```bash
# Check Redis connection
docker-compose exec redis redis-cli ping

# Flush Redis (careful!)
docker-compose exec redis redis-cli FLUSHALL
```

## 📄 License

MIT

## 👥 Contributing

Contributions welcome! Please follow the code style and ensure tests pass before submitting.

## 📞 Support

For issues and questions, please open a GitHub issue or contact the development team.
