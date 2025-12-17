# AI-Powered Task Management System

A self-hosted, containerized task management system with intelligent delegation, time-blocking, and automated workflow orchestration. This system uses Claude AI for task categorization, delegation recommendations, and risk analysis.

## Features

- **AI Task Categorization**: Automatically categorizes tasks as simple, complex, or automated
- **Intelligent Delegation**: AI-powered matching of tasks to team members based on skills and availability
- **Time-Blocking**: CalDAV integration with Nextcloud for calendar-based scheduling
- **Risk Analysis**: Daily risk reports identifying at-risk tasks and suggesting actions
- **Workflow Automation**: n8n integration for automated task processing pipelines
- **REST API**: Comprehensive API for all task management operations

## Tech Stack

| Component | Technology |
|-----------|------------|
| Database | MongoDB 7.0 |
| Calendar | Nextcloud (CalDAV) |
| Workflow Automation | n8n |
| AI Integration | Claude API (Anthropic) |
| API Gateway | Node.js / Express |
| Containerization | Docker Compose |

## Quick Start

### Prerequisites

- Docker and Docker Compose
- Claude API key from [Anthropic Console](https://console.anthropic.com/)

### 1. Clone and Configure

```bash
# Clone the repository
cd AutomatedWorkflowOrchestration

# Copy environment template
cp env.example .env

# Edit .env with your settings
# IMPORTANT: Set your CLAUDE_API_KEY and other passwords
```

### 2. Start the Services

```bash
# Start all services
docker-compose up -d

# View logs
docker-compose logs -f

# Check status
docker-compose ps
```

### 3. Access the Services

| Service | URL | Credentials |
|---------|-----|-------------|
| API Gateway | http://localhost:3000 | API key from .env |
| n8n | http://localhost:5678 | N8N_USER/N8N_PASSWORD from .env |
| Nextcloud | http://localhost:8080 | NEXTCLOUD_ADMIN_USER/PASSWORD |
| MongoDB | localhost:27017 | MONGO_ROOT_USER/PASSWORD |

### 4. Import n8n Workflows

1. Open n8n at http://localhost:5678
2. Go to Settings → Import Workflow
3. Import the JSON files from `n8n-workflows/` directory:
   - `01-task-triage-workflow.json` - Processes unprocessed tasks every 5 minutes
   - `02-intelligent-delegation-workflow.json` - Auto-delegates tasks every 15 minutes
   - `03-daily-risk-report-workflow.json` - Generates daily risk reports at 5 PM
   - `04-new-task-webhook-workflow.json` - Handles new task webhooks

## API Usage

### Authentication

All API endpoints require an API key. Include it in the `X-API-Key` header:

```bash
curl -H "X-API-Key: your_api_key" http://localhost:3000/api/tasks
```

### Create a Task

```bash
curl -X POST http://localhost:3000/api/tasks \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your_api_key" \
  -d '{
    "title": "Review quarterly report",
    "description": "Review and provide feedback on Q4 financial report",
    "dueDate": "2024-01-20T17:00:00Z",
    "priority": "high"
  }'
```

### Process Task with AI

```bash
curl -X POST http://localhost:3000/api/tasks/{taskId}/process \
  -H "X-API-Key: your_api_key" \
  -d '{"attemptCompletion": false}'
```

### Delegate Task

```bash
curl -X POST http://localhost:3000/api/schedule/delegate \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your_api_key" \
  -d '{
    "taskId": "task_id_here",
    "autoAssign": true,
    "useAI": true
  }'
```

### Generate Risk Report

```bash
curl -X POST http://localhost:3000/api/reports/daily-risk/generate \
  -H "X-API-Key: your_api_key" \
  -d '{"daysAhead": 3}'
```

### Get Dashboard

```bash
curl http://localhost:3000/api/reports/dashboard \
  -H "X-API-Key: your_api_key"
```

## API Endpoints

### Tasks
- `GET /api/tasks` - List tasks with filtering
- `POST /api/tasks` - Create a task
- `GET /api/tasks/:id` - Get a task
- `PUT /api/tasks/:id` - Update a task
- `DELETE /api/tasks/:id` - Delete a task
- `POST /api/tasks/:id/process` - AI process a task
- `POST /api/tasks/process-batch` - Batch AI processing

### Team
- `GET /api/team` - List team members
- `POST /api/team` - Add team member
- `GET /api/team/:id` - Get team member
- `PUT /api/team/:id` - Update team member
- `DELETE /api/team/:id` - Deactivate member
- `GET /api/team/workload` - Workload analysis
- `GET /api/team/search/skills` - Search by skills

### Schedule
- `GET /api/schedule/availability` - Get availability
- `POST /api/schedule/time-blocks` - Create time block
- `POST /api/schedule/assign` - Assign task
- `POST /api/schedule/delegate` - AI delegation
- `POST /api/schedule/delegate-batch` - Bulk delegation

### Reports
- `GET /api/reports/dashboard` - Dashboard summary
- `GET /api/reports/daily-risk` - Latest risk report
- `POST /api/reports/daily-risk/generate` - Generate report
- `GET /api/reports/stats/tasks` - Task statistics
- `GET /api/reports/stats/team` - Team statistics

### Webhooks
- `POST /api/webhooks/task-created` - New task webhook
- `POST /api/webhooks/n8n` - n8n generic webhook
- `POST /api/webhooks/scheduled` - Scheduled triggers

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Docker Network                          │
├─────────────┬─────────────┬─────────────┬─────────────────────┤
│   MongoDB   │  Nextcloud  │     n8n     │    API Gateway      │
│   (Data)    │ (Calendar)  │ (Workflows) │   (REST API)        │
│  :27017     │   :8080     │   :5678     │     :3000           │
└─────────────┴─────────────┴─────────────┴─────────────────────┘
                                                    │
                                                    ▼
                                            ┌───────────────┐
                                            │  Claude API   │
                                            │  (External)   │
                                            └───────────────┘
```

## Workflows

### 1. Task Triage (Automated)
1. New task created → MongoDB
2. n8n webhook triggers (or scheduled)
3. Claude API analyzes task
4. Extracts labels, hashtags, estimates time/cost
5. Categorizes as simple/complex/automated
6. Simple tasks → AI attempts completion
7. Updates task with categorization

### 2. Intelligent Delegation
1. Categorized task needs assignment
2. System queries team skills and availability
3. Claude AI recommends best match
4. Auto-assign or flag for review

### 3. Daily Risk Report
1. Scheduled at end of day (5 PM)
2. Queries tasks with upcoming due dates
3. Checks against team availability
4. Claude AI generates risk analysis
5. Stores report and sends alerts

## Database Schema

### Tasks Collection
```javascript
{
  _id: ObjectId,
  title: String,
  description: String,
  status: String, // "uncategorized", "categorized", "assigned", "in_progress", "completed", "at_risk"
  labels: [String],
  hashtags: [String],
  category: String, // "simple", "complex", "automated"
  assignedTo: ObjectId,
  estimatedTime: Number, // minutes
  financialCost: Number,
  dueDate: Date,
  priority: String, // "low", "medium", "high", "urgent"
  aiProcessed: Boolean,
  aiAnalysis: Object,
  riskFlag: Boolean,
  riskReason: String,
  requiredSkills: [String],
  createdAt: Date,
  updatedAt: Date
}
```

### Team Members Collection
```javascript
{
  _id: ObjectId,
  name: String,
  type: String, // "human", "ai"
  email: String,
  department: String,
  skills: [String],
  calendarId: String,
  workingHours: Object,
  maxTasksPerDay: Number,
  active: Boolean
}
```

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `MONGO_ROOT_USER` | MongoDB admin username | admin |
| `MONGO_ROOT_PASSWORD` | MongoDB admin password | - |
| `CLAUDE_API_KEY` | Anthropic API key | - |
| `CLAUDE_MODEL` | Claude model to use | claude-sonnet-4-20250514 |
| `API_KEY` | API Gateway authentication key | - |
| `N8N_USER` | n8n web UI username | admin |
| `N8N_PASSWORD` | n8n web UI password | - |
| `NEXTCLOUD_ADMIN_USER` | Nextcloud admin username | admin |
| `NEXTCLOUD_ADMIN_PASSWORD` | Nextcloud admin password | - |
| `TIMEZONE` | System timezone | America/New_York |

## Development

### Running Locally (Without Docker)

```bash
# Install dependencies
cd api
npm install

# Set environment variables
export MONGODB_URI="mongodb://localhost:27017/task_manager"
export CLAUDE_API_KEY="your_key"
export API_KEY="dev_key"

# Start development server
npm run dev
```

### Testing

```bash
cd api
npm test
```

## Production Deployment

### Minimum VPS Requirements
- CPU: 4 cores
- RAM: 8GB
- Storage: 50GB SSD
- Bandwidth: 2TB+

### Security Checklist
- [ ] Set strong passwords in .env
- [ ] Configure reverse proxy (nginx)
- [ ] Enable SSL/TLS (Let's Encrypt)
- [ ] Set up automated backups
- [ ] Configure rate limiting
- [ ] Enable MongoDB authentication
- [ ] Set up monitoring/alerting

### Backup Script

```bash
#!/bin/bash
# backup.sh - Run daily via cron
DATE=$(date +%Y%m%d)
docker exec task_manager_mongodb mongodump --out /backup/$DATE
```

## Troubleshooting

### Common Issues

**MongoDB Connection Failed**
```bash
# Check if MongoDB is running
docker-compose ps mongodb

# View MongoDB logs
docker-compose logs mongodb
```

**n8n Workflows Not Triggering**
- Verify API_KEY environment variable in n8n
- Check webhook URLs are correct
- Ensure API Gateway is accessible from n8n container

**Claude API Errors**
- Verify CLAUDE_API_KEY is set correctly
- Check API rate limits
- Review claude service logs

**Calendar Sync Issues**
- Ensure Nextcloud calendar app is installed
- Verify CalDAV credentials
- Check calendar exists in Nextcloud

## License

MIT License - See LICENSE file for details.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## Support

For issues and questions, please open a GitHub issue.

