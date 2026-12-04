# Timetable Generator API contract

The frontend calls a backend service; it does not implement or seed the backend. The API base URL is configured with `NEXT_PUBLIC_API_URL` (default `http://localhost:8000`). Use HTTPS in production. `localhost` refers to the visitor's computer, not the hosted app. The backend in this repository is scaffolding; implement these endpoints to enable live scheduling.

## Common response and transport

```json
{ "data": [], "error": null }
```

Errors use the appropriate HTTP status, with:

```json
{ "data": null, "error": { "message": "Validation failed" } }
```

`error` may also be a string. Handle 400, 401/403, 404, 422, 500, connection failures and a 20-second request timeout. Export responses are binary, not JSON. Delete may return 204. IDs are opaque strings. Dates are not needed: this is a repeating academic week. JSON field names use camelCase. Every collection returns an array, including empty collections. `GET /timetable` returns an object with an empty `lectures` array if not yet generated, never null.

Day indices: **0 Saturday, 1 Sunday, 2 Monday, 3 Tuesday, 4 Wednesday, 5 Thursday**. Slot indices: **0 08:30–10:00, 1 10:00–11:30, 2 11:30–13:00, 3 13:00–14:30, 4 14:30–16:00, 5 16:00–17:30**.

Requests use `Content-Type: application/json` except multipart uploads. The client has an in-memory `setAuthToken(token)` integration slot that supplies `Authorization: Bearer <token>`. The frontend auth screens use `/auth/login` and `/auth/register`; successful responses use the common envelope and return a token and user. New registrations must be assigned the student role by the backend, regardless of client input. The student/admin switch is only a presentation control for signed-out visitors. **The backend must authenticate and authorize every administrator endpoint**, validate moves and imports, and limit AI requests. Never trust a submitted role as authorization.

CORS must allow the actual frontend origins, methods GET/POST/PUT/DELETE/OPTIONS and headers Content-Type/Authorization. Bearer-token requests do not use cookies. Expose Content-Disposition if needed. Provide translated backend-authored names, command replies, warnings and clash reasons according to your deployment language; UI labels are localized by the frontend.

Examples below document shapes only; none are application seed data.

## Courses

### GET /courses

```json
{
  "data": [
    {
      "id": "course-id",
      "code": "CS201",
      "name": "Algorithms",
      "credits": 3,
      "doctorIds": ["doctor-id"]
    }
  ],
  "error": null
}
```

### POST /courses

Request:

```json
{ "code": "CS201", "name": "Algorithms", "credits": 3, "doctorIds": [] }
```

Response 201:

```json
{
  "data": {
    "id": "course-id",
    "code": "CS201",
    "name": "Algorithms",
    "credits": 3,
    "doctorIds": []
  },
  "error": null
}
```

### PUT /courses/{id}

Request:

```json
{ "code": "CS201", "name": "Algorithms II", "credits": 3, "doctorIds": ["doctor-id"] }
```

Response:

```json
{
  "data": {
    "id": "course-id",
    "code": "CS201",
    "name": "Algorithms II",
    "credits": 3,
    "doctorIds": ["doctor-id"]
  },
  "error": null
}
```

### DELETE /courses/{id}

No request body. Return 204, or:

```json
{ "data": null, "error": null }
```

Reject deletion with 422 if referenced by lectures unless the backend explicitly supports cascade deletion.

## Doctors

### GET /doctors

```json
{
  "data": [
    {
      "id": "doctor-id",
      "name": "Dr. Name",
      "email": "name@example.edu",
      "department": "Computer Science"
    }
  ],
  "error": null
}
```

### POST /doctors

```json
{ "name": "Dr. Name", "email": "name@example.edu", "department": "Computer Science" }
```

Response 201:

```json
{
  "data": {
    "id": "doctor-id",
    "name": "Dr. Name",
    "email": "name@example.edu",
    "department": "Computer Science"
  },
  "error": null
}
```

### PUT /doctors/{id}

```json
{ "name": "Dr. Updated Name", "email": "name@example.edu", "department": "Computer Science" }
```

Response:

```json
{
  "data": {
    "id": "doctor-id",
    "name": "Dr. Updated Name",
    "email": "name@example.edu",
    "department": "Computer Science"
  },
  "error": null
}
```

### DELETE /doctors/{id}

No body. 204 or:

```json
{ "data": null, "error": null }
```

## Halls and labs

### GET /rooms

```json
{
  "data": [
    { "id": "room-id", "name": "Hall 101", "type": "hall", "capacity": 60, "building": "A" }
  ],
  "error": null
}
```

### POST /rooms

```json
{ "name": "Networks Lab", "type": "lab", "capacity": 30, "building": "B" }
```

Response 201:

```json
{
  "data": {
    "id": "room-id",
    "name": "Networks Lab",
    "type": "lab",
    "capacity": 30,
    "building": "B"
  },
  "error": null
}
```

### PUT /rooms/{id}

```json
{ "name": "Networks Lab", "type": "lab", "capacity": 40, "building": "B" }
```

Response:

```json
{
  "data": {
    "id": "room-id",
    "name": "Networks Lab",
    "type": "lab",
    "capacity": 40,
    "building": "B"
  },
  "error": null
}
```

### DELETE /rooms/{id}

No body. 204 or:

```json
{ "data": null, "error": null }
```

## Timetables

### GET /timetable

```json
{
  "data": {
    "id": "master-id",
    "name": "Master timetable",
    "lectures": [
      {
        "id": "lecture-id",
        "courseId": "course-id",
        "doctorId": "doctor-id",
        "roomId": "room-id",
        "day": 0,
        "slot": 0
      }
    ]
  },
  "error": null
}
```

Related IDs must resolve in course, doctor and room collections. Each lecture occupies exactly one 90-minute slot. Several lectures may share a slot if resources do not conflict.

### POST /timetable/generate

```json
{
  "courseIds": ["course-id"],
  "busyTimes": [{ "day": 0, "slot": 0 }],
  "preferences": { "fewerDays": true, "noGaps": true, "noEarlyLectures": false },
  "mode": "student",
  "optimize": false
}
```

Response:

```json
{
  "data": [
    {
      "id": "option-1",
      "name": "Option 1",
      "lectures": [
        {
          "id": "lecture-id",
          "courseId": "course-id",
          "doctorId": "doctor-id",
          "roomId": "room-id",
          "day": 1,
          "slot": 2
        }
      ]
    }
  ],
  "error": null
}
```

Return several viable options; empty array when no solutions exist. Respect unavailable times as hard constraints; preferences are optimization goals. Admin sends `mode: "admin"` and may send `optimize: true`. Authenticate administrator operations independently. Student selection of an option is session-only; no save-personal-timetable endpoint was specified. If administrator generation updates the master schedule, the backend must persist the change and the next GET must read it back.

### POST /timetable/move

```json
{ "lectureId": "lecture-id", "day": 1, "slot": 2 }
```

Success:

```json
{
  "data": {
    "allowed": true,
    "reason": null,
    "timetable": {
      "id": "master-id",
      "name": "Master timetable",
      "lectures": [
        {
          "id": "lecture-id",
          "courseId": "course-id",
          "doctorId": "doctor-id",
          "roomId": "room-id",
          "day": 1,
          "slot": 2
        }
      ]
    }
  },
  "error": null
}
```

Clash (HTTP 200):

```json
{
  "data": { "allowed": false, "reason": "The hall is occupied at this time.", "timetable": null },
  "error": null
}
```

Validate doctor, room, course and all backend-specific constraints atomically. Return the complete authoritative timetable on success, not only the moved lecture. The UI optimistically moves the lecture and rolls back on clash/network failure. Frontend green/red previews check known resource conflicts; the backend is authoritative.

### GET /rooms/free?day=0&slot=0

```json
{
  "data": [
    { "id": "room-id", "name": "Hall 101", "type": "hall", "capacity": 60, "building": "A" }
  ],
  "error": null
}
```

Return only truly unoccupied rooms for the selected day/slot. Empty array when none available.

## Import and export

### POST /import

`multipart/form-data` with a single `file` field; PDF, PNG or JPEG, maximum 20 MiB. Validate content type and bytes on backend; frontend file checks are not security. Response:

```json
{ "data": { "imported": 12, "warnings": [] }, "error": null }
```

Commit extracted records before returning success. Warnings are human-readable strings. UI refreshes related collections and timetable.

### GET /export/excel

Binary XLSX body, `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` and `Content-Disposition: attachment; filename="timetable.xlsx"`.

### GET /export/pdf

Binary PDF body, `Content-Type: application/pdf` and `Content-Disposition: attachment; filename="timetable.pdf"`.

The UI requests each export once and presents a ready Download button to preserve mobile user activation. Personal schedule printing uses a print stylesheet; the browser dialog offers Save as PDF. No unnecessary XLSX/PDF generation libraries are bundled because files come from the specified backend endpoints.

## AI commands

### POST /ai/command

```json
{ "command": "Find a free hall on Saturday morning" }
```

Response:

```json
{ "data": { "reply": "There is an available hall at 10:00.", "changed": false }, "error": null }
```

`reply` is markdown. `changed: true` means the backend has committed changes; invalidate/refetch records and master timetable. This endpoint is a single command/reply contract, not a streaming conversational agent. No model calls, inference keys or conversation store are added to this frontend. Enforce user/admin permissions for every operation executed by AI. Failed commands preserve input for user-triggered retry.
