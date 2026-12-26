# 🏏 Krikbuzz Live
### Every Ball. Every Moment. Every Fan.

Krikbuzz Live is a real-time cricket match centre designed to bring cricket fans closer to the action. It provides live scores, ball-by-ball commentary, detailed scorecards, match predictions, leaderboards and interactive fan chat in one platform.

Powered by Lucky, Krikbuzz Live offers intelligent match commentary, an **Ask the Match** assistant, AI-generated innings summaries and voice-based cricket questions. With offline PWA support and wicket notifications, fans can stay connected to the match experience even when connectivity is limited.

---

## ✨ Features

### 🏆 Live Match Centre
- Real-time cricket score updates.
- Live match status and innings information.
- Ball-by-ball commentary.
- Detailed batting and bowling scorecards.
- Run rate and projected score.
- Automatic match simulation.

### 🔄 Real-Time Communication
- WebSocket-based live score updates.
- Automatic reconnection.
- Missed-ball replay using sequence numbers.
- Multi-instance event communication with Redis and PostgreSQL notifications.

### 🎯 Predictions & Leaderboard
- Predict runs scored in the next over.
- Three prediction categories: 0–5, 6–10 and 11+.
- Automatic prediction locking.
- Points-based prediction scoring.
- Live leaderboard.

### 💬 Interactive Fan Chat
- Real-time fan conversations.
- Persistent chat history.
- Rate-limited messages.
- AI-powered content moderation.
- Fallback moderation when the AI provider is unavailable.

### 🤖 AI-Powered Features
- AI-generated ball commentary.
- Ask the Match for match-related questions.
- Data-grounded answers.
- AI-generated innings summaries with key highlights.
- Safe fallback responses when the AI service is unavailable.

### 🎙️ Voice Ask the Match
- Ask cricket questions using your voice.
- Convert speech into editable text.
- Hear AI answers aloud.
- Replay and stop audio controls.

### 📲 Progressive Web App
- Installable application experience.
- Offline scorecard access.
- Cached match information.
- Online/offline status indicator.
- Wicket push notification support.

### 🔐 Authentication & Administration
- User registration and login.
- Secure password hashing.
- Token-based authentication.
- Fan and admin roles.
- Admin-only match simulation controls.
- AI provider and server monitoring.

---

## 🛠️ Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Backend | Node.js, TypeScript |
| Database | PostgreSQL |
| Real-time communication | WebSockets (`ws`) |
| Pub/Sub | Redis, PostgreSQL notifications |
| AI Integration | Groq API |
| Authentication | JWT, password hashing |
| PWA | Web App Manifest, Service Worker |
| Testing | Node.js Test Runner, Frontend Tests |

---

## 🏗️ Project Architecture

```text
Krikbuzz-Live/
│
├── server.ts
├── auth.ts
├── match.ts
├── engine.ts
├── chat.ts
├── moderation.ts
├── ai.ts
├── bus.ts
├── notify.ts
├── admin.ts
│
├── web/
│   ├── app/
│   ├── components/
│   ├── lib/
│   └── test/
│
├── README.md
├── GROQ.md
├── DEPLOY.md
├── PWA_AND_PUSH.md
└── package.json
```

*The structure above represents the main application modules; additional files and tests are present in the project.*

---

## ⚙️ Installation & Setup

### Prerequisites

Install the following:

- Node.js with TypeScript support.
- npm.
- PostgreSQL.
- Redis (for Redis pub/sub functionality).
- Groq API key (for live AI provider functionality).

### 1. Clone the repository

```bash
git clone <your-repository-url>
cd Krikbuzz-Live
```

### 2. Install backend dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file using `.env.example` as a reference.

Configure the required values:

```env
DATABASE_URL=postgresql://username:password@localhost:5432/krikbuzz

JWT_SECRET=your_secure_random_secret_at_least_32_characters

GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=your_supported_groq_model

REDIS_URL=redis://localhost:6379
```

Configure VAPID keys if required by your push notification deployment.

**Security:** Never commit `.env` files, API keys, passwords or private credentials to GitHub.

### 4. Start the backend

```bash
npm start
```

The backend runs on the configured server port.

### 5. Install frontend dependencies

Open another terminal:

```bash
cd web
npm install
```

### 6. Start the frontend

```bash
npm run dev
```

Open the application:

```text
http://localhost:3000
```

Make sure the frontend API and WebSocket configuration point to the running backend.

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Server health |
| POST | `/api/auth/signup` | Register a user |
| POST | `/api/auth/login` | User login |
| GET | `/api/matches` | Get available matches |
| GET | `/api/matches/:id/balls` | Get ball-by-ball data |
| WS | `/ws?matchId=demo&since=seq` | Live match updates |
| POST | `/api/matches/:id/predictions` | Submit a prediction |
| GET | `/api/matches/:id/leaderboard` | Get leaderboard |
| POST | `/api/matches/:id/chat` | Send a chat message |
| POST | `/api/matches/:id/ask` | Ask the match assistant |
| POST | `/api/matches/:id/simulate` | Admin match simulation |

Protected endpoints require the appropriate Bearer token and role.

---

## 🧪 Testing

Run backend tests:

```bash
npm test
```

Run backend type checking:

```bash
npm run typecheck
```

Run frontend tests and type checking:

```bash
cd web
npm test
npm run typecheck
```

Build the frontend:

```bash
npm run build
```

Run the Groq verification script:

```bash
npm run groq:verify
```

Actual test availability depends on the configured database, Redis service, environment variables and external provider connectivity.

---

## 🔒 Security

Krikbuzz Live includes:
- Password hashing.
- JWT-based authentication.
- Server-side role validation.
- Admin-only operations.
- Chat rate limiting.
- AI moderation and fallback handling.
- Environment-based secret management.

Never expose backend credentials or private API keys in frontend code.

---

## 🚀 Future Improvements

- Production HTTPS deployment.
- Real-world performance testing at large concurrent user counts.
- Enhanced cricket statistics.
- Expanded cricket simulation rules.
- Improved AI moderation and commentary.
- More advanced fan engagement features.
- Expanded accessibility and browser compatibility.

---

## 🎯 Project Goal

The goal of Krikbuzz Live is to create an interactive cricket ecosystem where fans can follow every delivery, analyse match performance, predict match events and connect with other cricket enthusiasts.

**Krikbuzz Live — Every Ball. Every Moment. Every Fan.**

---

## 👨‍💻 Contributing

Contributions, suggestions and bug reports are welcome.

1. Fork the repository.
2. Create a feature branch.
3. Make your changes.
4. Run the relevant tests.
5. Submit a pull request.

---

## 📄 License

Choose and add an appropriate open-source license before distributing this project.

