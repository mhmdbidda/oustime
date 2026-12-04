# OusTime — University Timetable Generator

## 1. Project overview

OusTime is a web application for planning and managing university timetables. It aims to make course scheduling easier for students and provide administrators with tools to manage the academic data used by those schedules. The interface supports Arabic and English, including right-to-left layout for Arabic.

This repository contains the frontend application and scaffolding for the backend API and AI service. The frontend is runnable on its own, but complete end-to-end operation depends on implementing and configuring the backend and AI services.

## 2. Problem and objectives

Creating a workable university schedule involves coordinating courses, instructors, rooms, and time conflicts. OusTime aims to:

- Help students find schedules that fit their course selections and availability.
- Help administrators maintain timetable-related data and the master schedule.
- Make room availability and schedule conflicts easier to inspect.
- Provide a bilingual interface for users who prefer Arabic or English.

## 3. Users and scope

### Student

- Select courses for a personal schedule.
- Set unavailable time slots and scheduling preferences.
- Generate and compare possible schedules.
- View the master timetable and find available rooms.

### Administrator

- Manage courses, instructors, rooms, and the master timetable.
- Import timetable documents and export timetable data.
- Use timetable tools intended for administrative workflows.

Administrator access must be assigned by a trusted service. The frontend signup flow creates student accounts, and frontend role controls are not a security boundary.

### Current scope

The frontend provides the user interface for these workflows. The backend and AI agent directories are project scaffolds; their services must be completed and connected for workflows that depend on them to operate end-to-end.

## 4. Functional requirements

The application is intended to:

1. Authenticate users and distinguish student and administrator experiences.
2. Display and manage course, instructor, and room data.
3. Let students select courses, mark busy times, set preferences, and request timetable options.
4. Display timetable information and identify room, course, and instructor conflicts.
5. Let users search for rooms available at a selected day and time.
6. Provide administrator tools for timetable data management, import, and export.
7. Support natural-language timetable commands through the AI service.
8. Present the interface in Arabic and English and support right-to-left layout.

The detailed frontend/backend request and response shapes are described in [API_CONTRACT.md](API_CONTRACT.md).

## 5. Non-functional requirements

- **Security:** The backend must authenticate requests and authorize every administrator operation. Never trust a role sent by the browser as proof of permission.
- **Usability:** Provide clear feedback for loading, validation, empty, and error states.
- **Accessibility:** Use semantic controls and labels so key workflows can be operated with assistive technologies.
- **Localization:** Keep user-facing text available in Arabic and English; render Arabic in right-to-left layout.
- **Reliability:** Treat the backend as authoritative for saved data and conflict validation.
- **Responsive UI:** Support desktop and mobile layouts.

## 6. Architecture

The project is organized into three components:

| Component | Technology | Responsibility |
| --- | --- | --- |
| Frontend | Next.js 15, React, TypeScript | User interface, client-side state, and API requests |
| Backend | .NET Web API | Timetable, course, instructor, room, authentication, and authorization APIs |
| AI agent | Python | Natural-language timetable commands and timetable-document extraction |

The frontend calls the backend over HTTP using the API contract. The AI agent is intended to support command and import workflows. Authentication, role assignment, persistence, and final authorization decisions belong to trusted backend services.

### Repository structure

```text
frontend/    Next.js application
backend/     .NET API scaffold
ai-agent/    Python AI service scaffold
API_CONTRACT.md
```

## 7. Technology and prerequisites

- Node.js and npm for the frontend.
- .NET SDK for backend development.
- Python for AI-agent development.

The backend and AI agent have their own scaffold-level documentation in [backend/README.md](backend/README.md) and [ai-agent/README.md](ai-agent/README.md).

## 8. Run the frontend locally

From the repository root, run:

```powershell
cd frontend
npm install
npm run dev
```

Open [http://localhost:8080](http://localhost:8080).

The frontend uses `http://localhost:8000` as its default API URL. To use another backend, create `frontend/.env.local` and set:

```text
NEXT_PUBLIC_API_URL=https://your-backend.example
```

Restart the development server after changing the environment file. The backend must be running and configured to allow requests from the frontend origin.

## 9. Testing and production build

Run these commands from `frontend/`:

```powershell
npm test
npx tsc --noEmit
npm run build
```

To serve a production build locally:

```powershell
npm start
```

## 10. Deployment

The frontend can be deployed to Vercel by setting the project root directory to `frontend` and configuring `NEXT_PUBLIC_API_URL` to the deployed backend URL. The backend must be deployed separately and configured for the production frontend origin.

Use HTTPS for production API traffic. Configure backend CORS for the deployed frontend origin, and keep credentials and service secrets out of frontend environment variables and source control.

## 11. Security and known limitations

- Hiding or showing administrative controls in the frontend does not secure an API. Enforce permissions on every protected backend endpoint.
- Public registration must not grant administrator permissions based on a client-supplied role.
- Validate imported files, timetable changes, and AI-triggered operations on the backend.
- The backend and AI agent are scaffolds in this repository; their implementation, deployment, and integration are required for a complete production system.

## 12. Project documentation

- [API contract](API_CONTRACT.md) — frontend/backend integration shapes and scheduling rules.
- [Frontend README](frontend/README.md) — frontend setup and structure.
- [Backend README](backend/README.md) — backend scaffold.
- [AI agent README](ai-agent/README.md) — AI service scaffold.
