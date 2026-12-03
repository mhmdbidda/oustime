export type Id = string;
export type Day = 0 | 1 | 2 | 3 | 4 | 5;
export type Role = "student" | "admin";
export type Locale = "ar" | "en";
export type SortOrder = "asc" | "desc";
export type ColorBy = "doctor" | "course";
export type TimetableView = "master" | "personal";
export type ExportFormat = "excel" | "pdf";

export interface Slot {
  id: number;
  start: string;
  end: string;
}

export interface Course {
  id: Id;
  code: string;
  name: string;
  credits: number;
  doctorIds: Id[];
}

export interface Doctor {
  id: Id;
  name: string;
  email: string;
  department: string;
}

export interface Room {
  id: Id;
  name: string;
  type: "hall" | "lab";
  capacity: number;
  building: string;
}

export interface Lecture {
  id: Id;
  courseId: Id;
  doctorId: Id;
  roomId: Id;
  day: Day;
  slot: number;
}

export interface Timetable {
  id: Id;
  name: string;
  lectures: Lecture[];
}

export interface Preferences {
  fewerDays: boolean;
  noGaps: boolean;
  noEarlyLectures: boolean;
}

export interface BusyTime {
  day: Day;
  slot: number;
}

export interface ClashInfo {
  allowed: boolean;
  reason: string | null;
  timetable: Timetable | null;
}

export interface GenerateRequest {
  courseIds: Id[];
  busyTimes: BusyTime[];
  preferences: Preferences;
  mode: Role;
  optimize: boolean;
}

export interface CommandResult {
  reply: string;
  changed: boolean;
}

export interface ImportResult {
  imported: number;
  warnings: string[];
}

export type Entity = Course | Doctor | Room;
export type EntityKind = "courses" | "doctors" | "rooms";
export type EntityPayload = Omit<Course, "id"> | Omit<Doctor, "id"> | Omit<Room, "id">;

export interface MoveTarget {
  day: Day;
  slot: number;
}

export interface AuthUser {
  id: Id;
  fullName: string;
  email: string;
  role: Role;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  fullName: string;
  email: string;
  password: string;
  role: Role;
}