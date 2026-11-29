# Divide

Splitwise-like expense splitting application with a **Java Spring Boot** + **MongoDB** backend (`backend/`) and ready for a **React** frontend (`frontend/`).

## Backend (`backend/`)

### Prerequisites
- Java 21+
- Maven 3.9+
- MongoDB (or use `mvn test`, which runs against embedded MongoDB via Flapdoodle)

### Run Locally
```bash
cd backend
export MONGODB_URI=mongodb://127.0.0.1:27017/divide
export JWT_SECRET=your-long-random-secret-key-at-least-32-chars
mvn spring-boot:run
```

Swagger UI is available at `http://localhost:8080/swagger-ui.html`.

### Run Tests
```bash
cd backend
mvn test
```

### API Endpoints
- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- **Users**: `GET /api/users/search?q=...`, `GET /api/users/{userId}`
- **Groups & Subgroups**:
  - `POST /api/groups` — Create group
  - `GET /api/groups?userId=...&q=...` — Search groups for a `userId`
  - `GET /api/groups/{groupId}` — Get group & subgroups
  - `GET /api/groups/{groupId}/members`, `POST /api/groups/{groupId}/members`, `DELETE /api/groups/{groupId}/members/{userId}`
  - `POST /api/groups/{groupId}/subgroups`, `GET /api/groups/{groupId}/subgroups`
  - `GET /api/groups/{groupId}/activity`
- **Expenses, Balances & Settlements**:
  - `POST /api/groups/{groupId}/expenses` (`EQUAL`, `EXACT`, `PERCENTAGE`, `SHARES`)
  - `GET /api/groups/{groupId}/expenses` (`?page=&limit=&category=&includeSubgroups=true`)
  - `GET /api/groups/{groupId}/expenses/{expenseId}`, `PATCH`, `DELETE`
  - `GET /api/groups/{groupId}/balances` (`?includeSubgroups=true`)
  - `POST /api/groups/{groupId}/settlements`, `GET /api/groups/{groupId}/settlements`
